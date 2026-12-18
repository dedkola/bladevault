#!/usr/bin/env node
// PreToolUse hook: enforces the AGENTS.md hard rules that show up in a command
// line or an MCP call. It denies or asks before Bash and BladeVault MCP calls;
// everything else passes. CLAUDE.md lists what it covers.
//
// It reads command text, so it stops mistakes, not a determined workaround.
// If the hook itself fails, it lets the call through and prints the error.
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const HOME = os.homedir()
const PROTECTED_BRANCHES = new Set(['main', 'master'])

const AI_IDENTITY =
  /\b(claude|anthropic|openai|chatgpt|copilot|codex|devin|gemini)\b|cursor\.com/i
const AI_CREDIT = [
  /co-authored-by:[^\n]*\b(claude|anthropic|openai|chatgpt|copilot|codex|devin|gemini)\b/i,
  /generated (with|by) \[?(claude|chatgpt|copilot|codex|gemini)/i,
  /claude\.ai\/code\/session/i,
  /^claude-session:/im,
]
const SQL_WRITE =
  /\b(insert|update|delete|drop|alter|create|replace|vacuum|reindex|attach|truncate)\b|\.(import|restore|read|load|clone|recover)\b|\bpragma\s+\w+\s*=/i

const REASON = {
  stageAll:
    'Stage the reviewed paths by name instead of everything (AGENTS.md: stage only reviewed paths).',
  forceAdd:
    "Don't force-add ignored files: .env*, data/, *.sqlite, design-proposals/ and build output are ignored on purpose.",
  commitOnMain:
    'Commit on a dev/ branch, not main: create one with `git switch -c dev/<short-name>`.',
  pushMain: "Don't push to main: push the dev/ branch and open a pull request.",
  aiIdentity:
    "Commit as the maintainer, not an AI identity: set a repository-local user.name and user.email matching the maintainer's commits in `git log`.",
  aiCredit:
    'Remove the AI credit (Co-Authored-By, "Generated with", session link): AGENTS.md forbids AI attribution in commits and PRs.',
  discard:
    "This discards uncommitted changes, which may include work that isn't yours (AGENTS.md: preserve unrelated changes).",
  realVaultHttp:
    'Port 3000 serves a real vault, which is read-only for agents. Use /qa-vault (a disposable vault on another port) for anything that writes.',
  realVaultSqlite:
    'That database is a real vault: agents may read it with `sqlite3 -readonly` but not change it. Copy it into the scratchpad or use /qa-vault.',
  realVaultFiles:
    "That path holds a real vault (database and images). Don't delete or move it; QA vaults live in temporary folders.",
}

const MCP_READ_ONLY = new Set([
  'find_duplicates',
  'find_missing_fields',
  'get_achievements',
  'get_collection_stats',
  'get_knife',
  'get_knife_maintenance',
  'get_price_attention',
  'get_price_history',
  'get_price_watch',
  'list_price_changes',
  'list_price_watches',
  'propose_changes',
  'search_knives',
])
// These only write when called with apply: true; the default call is a preview.
const MCP_PREVIEW_FIRST = new Set([
  'add_knife',
  'add_knife_images',
  'bulk_update_knives',
  'refill_knife_images',
  'update_price_watch',
])

function main() {
  let input
  try {
    input = JSON.parse(readFileSync(0, 'utf8'))
  } catch {
    process.exit(0)
  }

  let result = null
  try {
    result = decide(input)
  } catch (error) {
    process.stderr.write(
      `guard.mjs failed, call allowed: ${error?.stack || error}\n`,
    )
    process.exit(1)
  }

  if (result) {
    process.stdout.write(
      JSON.stringify({
        hookSpecificOutput: {
          hookEventName: 'PreToolUse',
          permissionDecision: result.decision,
          permissionDecisionReason: result.reason,
        },
      }),
    )
  }
  process.exit(0)
}

function decide(input) {
  const toolName = String(input.tool_name || '')
  const toolInput = input.tool_input || {}
  const cwd = input.cwd || process.env.CLAUDE_PROJECT_DIR || process.cwd()

  if (toolName === 'Bash') {
    return checkBash(
      String(toolInput.command || ''),
      cwd,
      input.transcript_path,
    )
  }
  if (/^mcp__bladevault(-docker)?__/.test(toolName)) {
    return checkVaultMcp(toolName, toolInput)
  }
  return null
}

const deny = (reason) => ({ decision: 'deny', reason })
const ask = (reason) => ({ decision: 'ask', reason })

// A deny wins over asks; several asks are shown together.
function strongest(results) {
  const found = results.filter(Boolean)
  const denied = found.find((result) => result.decision === 'deny')
  if (denied) return denied
  if (!found.length) return null
  return ask([...new Set(found.map((result) => result.reason))].join(' '))
}

// ---------------------------------------------------------------------------
// Bash

function checkBash(command, cwd, transcriptPath, depth = 0) {
  const results = []
  let dir = cwd

  for (const words of parseShell(command)) {
    const { env, argv } = unwrapCommand(words)
    if (!argv.length) continue
    const name = path.basename(argv[0])
    const args = argv.slice(1)
    const context = { command, dir, env, transcriptPath }

    if (name === 'cd') {
      dir = resolvePath(args.find((arg) => arg !== '--') ?? '~', dir)
    } else if (['sh', 'bash', 'zsh', 'dash'].includes(name)) {
      const flag = args.findIndex((arg) => /^-[a-z]*c$/.test(arg))
      if (flag !== -1 && args[flag + 1] && depth < 3) {
        results.push(checkBash(args[flag + 1], dir, transcriptPath, depth + 1))
      }
    } else if (name === 'eval' && depth < 3) {
      results.push(checkBash(args.join(' '), dir, transcriptPath, depth + 1))
    } else if (name === 'git') {
      results.push(checkGit(args, context))
    } else if (name === 'gh') {
      results.push(checkGh(args, context))
    } else if (name === 'curl' || name === 'wget') {
      results.push(checkHttpWrite(name, args))
    } else if (name === 'sqlite3') {
      results.push(checkSqlite(args, context))
    } else if (['rm', 'rmdir', 'unlink', 'trash', 'mv'].includes(name)) {
      results.push(checkRemove(name, args, dir))
    }
  }

  return strongest(results)
}

// Leading VAR=value assignments and wrappers such as `env` or `sudo` are not
// the command itself.
function unwrapCommand(words) {
  const wrappers = new Set([
    'sudo',
    'command',
    'builtin',
    'exec',
    'nohup',
    'time',
    'env',
  ])
  const env = {}
  let i = 0
  while (i < words.length) {
    const word = words[i]
    const assignment = word.match(/^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/s)
    if (assignment) {
      env[assignment[1]] = assignment[2]
      i++
    } else if (wrappers.has(word)) {
      i++
      while (i < words.length && words[i].startsWith('-')) i++
    } else {
      break
    }
  }
  return { env, argv: words.slice(i) }
}

// ---------------------------------------------------------------------------
// git

function checkGit(args, context) {
  let dir = context.dir
  const configOverrides = {}
  let i = 0
  while (i < args.length && args[i].startsWith('-')) {
    if (args[i] === '-C') {
      dir = resolvePath(args[i + 1] ?? '.', dir)
      i += 2
    } else if (args[i] === '-c') {
      const [key, ...value] = (args[i + 1] ?? '').split('=')
      configOverrides[key.toLowerCase()] = value.join('=')
      i += 2
    } else {
      i++
    }
  }

  const subcommand = args[i]
  const rest = args.slice(i + 1)
  const git = { ...context, dir, configOverrides }

  switch (subcommand) {
    case 'add':
      return checkGitAdd(rest)
    case 'commit':
      return checkGitCommit(rest, git)
    case 'push':
      return checkGitPush(rest, git)
    case 'config':
      return checkGitConfig(rest)
    case 'reset':
    case 'clean':
    case 'checkout':
    case 'restore':
      return checkGitDiscard(subcommand, rest, dir)
    default:
      return null
  }
}

function checkGitAdd(args) {
  const letters = shortOptionLetters(args)
  if (args.includes('--force') || letters.has('f')) return deny(REASON.forceAdd)

  const everything = [
    '-A',
    '--all',
    '-u',
    '--update',
    '--no-ignore-removal',
    ':/',
    ':(top)',
    '*',
  ]
  if (
    args.some((arg) => everything.includes(arg) || /^\.\/?$/.test(arg)) ||
    letters.has('A') ||
    letters.has('u')
  ) {
    return deny(REASON.stageAll)
  }
  return null
}

const COMMIT_VALUE_OPTIONS = [
  '-m',
  '-F',
  '-C',
  '-c',
  '-t',
  '--message',
  '--file',
  '--author',
  '--date',
  '--template',
  '--reuse-message',
  '--reedit-message',
  '--fixup',
  '--squash',
  '--trailer',
  '--cleanup',
]

function checkGitCommit(args, git) {
  const letters = shortOptionLetters(args, {
    valueLetters: 'mFCct',
    valueOptions: COMMIT_VALUE_OPTIONS,
  })
  if (letters.has('a') || args.includes('--all')) return deny(REASON.stageAll)

  if (PROTECTED_BRANCHES.has(currentBranch(git.dir)))
    return deny(REASON.commitOnMain)

  if (commitIdentity(args, git).some((value) => AI_IDENTITY.test(value))) {
    return deny(REASON.aiIdentity)
  }

  const messageFiles = readOptionFiles(args, ['-F', '--file'], git.dir)
  if (hasAiCredit([git.command, ...messageFiles].join('\n')))
    return deny(REASON.aiCredit)

  return null
}

function commitIdentity(args, git) {
  const values = [optionValue(args, '--author')]
  for (const key of [
    'GIT_AUTHOR_NAME',
    'GIT_AUTHOR_EMAIL',
    'GIT_COMMITTER_NAME',
    'GIT_COMMITTER_EMAIL',
  ]) {
    values.push(git.env[key] ?? process.env[key])
  }
  for (const key of ['user.name', 'user.email']) {
    values.push(git.configOverrides[key] ?? gitOutput(git.dir, ['config', key]))
  }
  return values.filter(Boolean)
}

function checkGitPush(args, git) {
  const positional = []
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]
    if (['--all', '--mirror', '--branches'].includes(arg))
      return deny(REASON.pushMain)
    if (
      ['-o', '--push-option', '--repo', '--receive-pack', '--exec'].includes(
        arg,
      )
    ) {
      i++
    } else if (!arg.startsWith('-')) {
      positional.push(arg)
    }
  }

  const branch = currentBranch(git.dir)
  const refspecs = positional.slice(1)
  if (!refspecs.length)
    return PROTECTED_BRANCHES.has(branch) ? deny(REASON.pushMain) : null

  for (const refspec of refspecs) {
    const target = refspec
      .replace(/^\+/, '')
      .split(':')
      .pop()
      .replace(/^refs\/heads\//, '')
    const resolved = target === 'HEAD' || target === '@' ? branch : target
    if (PROTECTED_BRANCHES.has(resolved)) return deny(REASON.pushMain)
  }
  return null
}

function checkGitConfig(args) {
  const positional = args.filter((arg) => !arg.startsWith('-'))
  if (positional[0] === 'set') positional.shift()
  const [key, value] = positional
  if (
    /^user\.(name|email)$/i.test(key ?? '') &&
    value &&
    AI_IDENTITY.test(value)
  ) {
    return deny(REASON.aiIdentity)
  }
  return null
}

function checkGitDiscard(subcommand, args, dir) {
  const letters = shortOptionLetters(args)

  if (subcommand === 'reset') {
    return args.includes('--hard') ? ask(REASON.discard) : null
  }

  if (subcommand === 'clean') {
    return args.includes('--dry-run') || letters.has('n')
      ? null
      : ask(REASON.discard)
  }

  if (subcommand === 'restore') {
    const staged = args.includes('--staged') || letters.has('S')
    const worktree = args.includes('--worktree') || letters.has('W')
    return staged && !worktree ? null : ask(REASON.discard)
  }

  // checkout: switching branches is fine; restoring paths or forcing is not.
  const separator = args.indexOf('--')
  if (separator !== -1 && separator < args.length - 1)
    return ask(REASON.discard)
  if (args.includes('--force') || letters.has('f')) return ask(REASON.discard)
  const restoresPath = args.some(
    (arg) => !arg.startsWith('-') && existsSync(resolvePath(arg, dir)),
  )
  return restoresPath ? ask(REASON.discard) : null
}

function currentBranch(dir) {
  return gitOutput(dir, ['rev-parse', '--abbrev-ref', 'HEAD'])
}

function gitOutput(dir, args) {
  if (!existsSync(dir)) return ''
  const result = spawnSync('git', ['-C', dir, ...args], {
    encoding: 'utf8',
    timeout: 5000,
  })
  return result.status === 0 ? result.stdout.trim() : ''
}

// ---------------------------------------------------------------------------
// gh

function checkGh(args, context) {
  let i = 0
  while (i < args.length && args[i].startsWith('-')) {
    i += ['-R', '--repo'].includes(args[i]) ? 2 : 1
  }
  const [group, action] = args.slice(i)
  const rest = args.slice(i + 2)

  const postsText =
    group === 'api' ||
    group === 'release' ||
    (group === 'pr' &&
      ['create', 'edit', 'comment', 'review', 'merge'].includes(action)) ||
    (group === 'issue' && ['create', 'edit', 'comment'].includes(action))
  if (postsText) {
    const bodyFiles = readOptionFiles(rest, ['--body-file', '-F'], context.dir)
    if (hasAiCredit([context.command, ...bodyFiles].join('\n')))
      return deny(REASON.aiCredit)
  }

  if (group === 'pr' && action === 'create')
    return checkReviewers(rest, context)
  return null
}

// CLAUDE.md: run theme-reviewer / vault-safety-reviewer before opening a PR
// when the diff touches their paths. A logic-only .tsx change also counts, so
// this asks instead of blocking.
function checkReviewers(args, context) {
  const base = optionValue(args, '--base') || optionValue(args, '-B') || 'main'
  const files = changedFiles(context.dir, base)

  const needed = []
  if (files.some(isThemeFile)) needed.push('theme-reviewer')
  if (files.some(isVaultFile)) needed.push('vault-safety-reviewer')
  if (!needed.length) return null

  const ran = subagentsRun(context.transcriptPath)
  const missing = needed.filter((name) => !ran.has(name))
  if (!missing.length) return null

  return ask(
    `${missing.join(' and ')} has not run in this session, and the diff touches the paths it covers (CLAUDE.md: run it before opening a PR). Approve to open the PR anyway.`,
  )
}

function isThemeFile(file) {
  return /^(app|components|static-app)\/.*\.(tsx|jsx|css)$/.test(file)
}

function isVaultFile(file) {
  return (
    /^(lib\/storage\/|lib\/local-db\.ts$|lib\/services\/|lib\/mcp\/|cli\/|app\/api\/)/.test(
      file,
    ) ||
    (/(backup|restore)/i.test(file) && !/^(tests|docs)\//.test(file))
  )
}

function changedFiles(dir, base) {
  const remoteBase = `origin/${base}`
  const ref = gitOutput(dir, ['rev-parse', '--verify', '--quiet', remoteBase])
    ? remoteBase
    : base
  const committed = gitOutput(dir, ['diff', '--name-only', `${ref}...HEAD`])
  const uncommitted = gitOutput(dir, ['diff', '--name-only', 'HEAD'])
  return [
    ...new Set(`${committed}\n${uncommitted}`.split('\n').filter(Boolean)),
  ]
}

function subagentsRun(transcriptPath) {
  const ran = new Set()
  if (!transcriptPath || !existsSync(transcriptPath)) return ran

  for (const line of readFileSync(transcriptPath, 'utf8').split('\n')) {
    if (!line.includes('subagent_type')) continue
    let entry
    try {
      entry = JSON.parse(line)
    } catch {
      continue
    }
    const content = entry?.message?.content
    if (!Array.isArray(content)) continue
    for (const item of content) {
      if (
        item?.type === 'tool_use' &&
        ['Agent', 'Task'].includes(item.name) &&
        item.input?.subagent_type
      ) {
        ran.add(item.input.subagent_type)
      }
    }
  }
  return ran
}

function hasAiCredit(text) {
  return AI_CREDIT.some((pattern) => pattern.test(text))
}

// ---------------------------------------------------------------------------
// Real vault: HTTP writes to port 3000, sqlite3 writes, deleting vault folders

const REAL_VAULT_URL = /^(?:https?:\/\/)?[^/\s?#]+:3000(?:[/?#]|$)/i
const CURL_VALUE_LETTERS = 'HouAebcKmwxrEyYzCDQtPU'

function checkHttpWrite(name, args) {
  if (!args.some((arg) => REAL_VAULT_URL.test(arg))) return null
  return isHttpWrite(name, args) ? deny(REASON.realVaultHttp) : null
}

function isHttpWrite(name, args) {
  const readMethod = (method) => /^(GET|HEAD|OPTIONS)$/i.test(method ?? '')

  if (name === 'wget') {
    const method = optionValue(args, '--method')
    return (
      args.some((arg) =>
        /^--(post-data|post-file|body-data|body-file)/.test(arg),
      ) ||
      (method !== undefined && !readMethod(method))
    )
  }

  for (let i = 0; i < args.length; i++) {
    const arg = args[i]
    if (
      /^--(data|data-[a-z]+|json|form|form-string|upload-file)(=|$)/.test(arg)
    )
      return true
    if (arg === '--request' || arg.startsWith('--request=')) {
      const method = arg.includes('=') ? arg.split('=')[1] : args[i + 1]
      if (!readMethod(method)) return true
    }
    if (/^-[A-Za-z]/.test(arg) && !arg.startsWith('--')) {
      const letters = arg.slice(1)
      for (let n = 0; n < letters.length; n++) {
        const letter = letters[n]
        if ('dFT'.includes(letter)) return true
        if (letter === 'X') {
          if (!readMethod(letters.slice(n + 1) || args[i + 1])) return true
          break
        }
        if (CURL_VALUE_LETTERS.includes(letter)) break
      }
    }
  }
  return false
}

const SQLITE_VALUE_OPTIONS = [
  '-cmd',
  '-separator',
  '-newline',
  '-nullvalue',
  '-init',
  '-mmap',
  '-vfs',
  '-maxsize',
]

function checkSqlite(args, context) {
  if (args.includes('-readonly') || args.includes('--readonly')) return null

  let database = null
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]
    if (SQLITE_VALUE_OPTIONS.includes(arg.replace(/^--/, '-'))) {
      i++
    } else if (!arg.startsWith('-')) {
      database = arg
      break
    }
  }
  if (!database) return null

  const databasePath = resolvePath(database, context.dir)
  // A vault folder is protected wherever it is. Outside one, a
  // bladevault.sqlite in a temp folder is a disposable QA copy.
  const inVaultFolder = protectedRoots(context.dir).some((root) =>
    isInside(databasePath, root),
  )
  const strayVaultFile =
    !isTempPath(databasePath) &&
    /^bladevault\.sqlite/.test(path.basename(databasePath))
  if (!inVaultFolder && !strayVaultFile) return null

  // SQL can come from the arguments, a heredoc or a `<` redirect.
  const redirected = args.some((arg) => arg.startsWith('<'))
  return redirected || SQL_WRITE.test(context.command)
    ? deny(REASON.realVaultSqlite)
    : null
}

function checkRemove(name, args, dir) {
  const separator = args.indexOf('--')
  let targets =
    separator === -1
      ? args.filter((arg) => !arg.startsWith('-'))
      : [
          ...args.slice(0, separator).filter((arg) => !arg.startsWith('-')),
          ...args.slice(separator + 1),
        ]
  if (name === 'mv') targets = targets.slice(0, -1)

  const roots = protectedRoots(dir)
  for (const target of targets) {
    const resolved = resolvePath(target, dir)

    // Deleting a vault folder, anything in it, or a folder that contains it.
    // A glob is compared by the part before its first wildcard.
    const glob = resolved.search(/[*?[]/)
    const prefix = glob === -1 ? null : resolved.slice(0, glob)
    const hitsVaultFolder = roots.some((root) =>
      prefix === null
        ? isInside(resolved, root) || isInside(root, resolved)
        : root.startsWith(prefix) || prefix.startsWith(`${root}/`),
    )
    if (hitsVaultFolder) return deny(REASON.realVaultFiles)

    // Outside vault folders, temp folders hold disposable QA vaults.
    if (
      !isTempPath(resolved) &&
      /^bladevault\.sqlite/.test(path.basename(resolved))
    ) {
      return deny(REASON.realVaultFiles)
    }
  }
  return null
}

// Folders that may hold a real vault, from lib/local-db.ts and
// lib/local-data-config.ts, plus a legacy data/ folder that has a database.
function protectedRoots(dir) {
  const roots = [
    path.join(HOME, 'BladeVault'),
    path.join(HOME, 'Library', 'Application Support', 'BladeVault'),
    path.join(HOME, 'Library', 'Application Support', 'bladevault'),
  ]

  try {
    const config = JSON.parse(
      readFileSync(path.join(HOME, 'BladeVault', 'config.json'), 'utf8'),
    )
    if (typeof config.localDataDir === 'string' && config.localDataDir.trim()) {
      roots.push(path.resolve(resolvePath(config.localDataDir.trim(), HOME)))
    }
  } catch {
    // No config file: the defaults above apply.
  }

  const commonDir = gitOutput(dir, [
    'rev-parse',
    '--path-format=absolute',
    '--git-common-dir',
  ])
  const repos = [
    gitOutput(dir, ['rev-parse', '--show-toplevel']),
    commonDir && path.dirname(commonDir),
  ]
  for (const repo of repos) {
    if (repo && existsSync(path.join(repo, 'data', 'bladevault.sqlite'))) {
      roots.push(path.join(repo, 'data'))
    }
  }
  return [...new Set(roots)]
}

function isTempPath(target) {
  const tempRoots = [
    os.tmpdir(),
    '/tmp',
    '/private/tmp',
    '/var/folders',
    '/private/var/folders',
  ]
  return tempRoots.some((root) => isInside(target, root))
}

// True when `target` is `folder` or inside it.
function isInside(target, folder) {
  const prefix = folder.endsWith('/') ? folder : `${folder}/`
  return target === folder || target.startsWith(prefix)
}

// ---------------------------------------------------------------------------
// BladeVault MCP

function checkVaultMcp(toolName, input) {
  const [, server, tool] = toolName.match(
    /^mcp__(bladevault(?:-docker)?)__(.+)$/,
  )
  if (MCP_READ_ONLY.has(tool)) return null
  if (MCP_PREVIEW_FIRST.has(tool) && input.apply !== true) return null

  // Anything not known to be read-only (including new tools) asks.
  const vault =
    server === 'bladevault-docker' ? 'the Docker vault' : 'the local vault'
  return ask(
    `${tool} writes to ${vault}. Reading records doesn't authorize changing them (AGENTS.md), so confirm this write.`,
  )
}

// ---------------------------------------------------------------------------
// Helpers

function resolvePath(target, dir) {
  const expanded = target
    .replace(/^~(?=$|\/)/, HOME)
    .replace(/^\$\{?HOME\}?(?=$|\/)/, HOME)
  return path.resolve(dir, expanded)
}

// Value of `--name value` or `--name=value`; undefined when absent.
function optionValue(args, name) {
  for (let i = 0; i < args.length; i++) {
    if (args[i] === name) return args[i + 1]
    if (args[i].startsWith(`${name}=`)) return args[i].slice(name.length + 1)
  }
  return undefined
}

function readOptionFiles(args, names, dir) {
  const texts = []
  for (const name of names) {
    const file = optionValue(args, name)
    if (!file || file === '-') continue
    const filePath = resolvePath(file, dir)
    try {
      texts.push(readFileSync(filePath, 'utf8'))
    } catch {
      // Not a readable file (for example `gh api -F key=value`).
    }
  }
  return texts
}

// Letters set by short-option clusters such as `-am`. A letter in
// `valueLetters` takes a value, so the rest of that cluster (or the next
// argument) is the value, not more options.
function shortOptionLetters(
  args,
  { valueLetters = '', valueOptions = [] } = {},
) {
  const letters = new Set()
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]
    if (arg === '--') break
    if (valueOptions.includes(arg)) {
      i++
      continue
    }
    if (!/^-[A-Za-z]+$/.test(arg)) continue
    const cluster = arg.slice(1)
    for (let n = 0; n < cluster.length; n++) {
      letters.add(cluster[n])
      if (valueLetters.includes(cluster[n])) {
        if (n === cluster.length - 1) i++
        break
      }
    }
  }
  return letters
}

// ---------------------------------------------------------------------------
// Shell parsing: splits a command line into simple commands (lists of words
// with quotes removed). Operators (; && || | & and parentheses) and newlines
// end a command. Heredoc bodies are skipped, so a commit message is never read
// as a command; `$(...)` and backticks stay inside the word they belong to.

function parseShell(command) {
  const commands = []
  let words = []
  let word = ''
  let inWord = false
  const pendingHeredocs = []
  let i = 0

  const endWord = () => {
    if (inWord) words.push(word)
    word = ''
    inWord = false
  }
  const endCommand = () => {
    endWord()
    if (words.length) commands.push(words)
    words = []
  }

  while (i < command.length) {
    const ch = command[i]

    if (ch === '\\') {
      if (command[i + 1] !== '\n') {
        word += command[i + 1] ?? ''
        inWord = true
      }
      i += 2
    } else if (ch === "'") {
      const end = command.indexOf("'", i + 1)
      const stop = end === -1 ? command.length : end
      word += command.slice(i + 1, stop)
      inWord = true
      i = stop + 1
    } else if (ch === '"') {
      const { text, end } = readDoubleQuoted(command, i)
      word += text
      inWord = true
      i = end + 1
    } else if (ch === '$' && command[i + 1] === '(') {
      const end = matchParen(command, i + 1)
      word += command.slice(i, end + 1)
      inWord = true
      i = end + 1
    } else if (ch === '`') {
      const end = command.indexOf('`', i + 1)
      const stop = end === -1 ? command.length : end
      word += command.slice(i, stop + 1)
      inWord = true
      i = stop + 1
    } else if (ch === '\n') {
      endCommand()
      i = skipHeredocBodies(command, i + 1, pendingHeredocs)
    } else if (ch === ' ' || ch === '\t') {
      endWord()
      i++
    } else if (ch === '<' && command[i + 1] === '<' && command[i + 2] !== '<') {
      endWord()
      const heredoc = readHeredocStart(command, i)
      pendingHeredocs.push(heredoc)
      i = heredoc.end
    } else if (';&|()'.includes(ch)) {
      endCommand()
      i++
    } else if (ch === '#' && !inWord) {
      const lineEnd = command.indexOf('\n', i)
      i = lineEnd === -1 ? command.length : lineEnd
    } else {
      word += ch
      inWord = true
      i++
    }
  }
  endCommand()
  return commands
}

// Reads "..." starting at `start`; returns its text and the closing quote index.
function readDoubleQuoted(text, start) {
  let value = ''
  let j = start + 1
  while (j < text.length && text[j] !== '"') {
    if (text[j] === '\\' && '"\\$`\n'.includes(text[j + 1] ?? '')) {
      if (text[j + 1] !== '\n') value += text[j + 1]
      j += 2
    } else if (text[j] === '$' && text[j + 1] === '(') {
      const end = matchParen(text, j + 1)
      value += text.slice(j, end + 1)
      j = end + 1
    } else {
      value += text[j]
      j++
    }
  }
  return { text: value, end: j }
}

// Index of the ')' closing the '(' at `open`, skipping quotes and heredoc
// bodies (a commit message may hold an unmatched parenthesis or apostrophe).
function matchParen(text, open) {
  let depth = 0
  const pending = []
  let i = open
  while (i < text.length) {
    const ch = text[i]
    if (ch === '\\') {
      i += 2
    } else if (ch === "'") {
      const end = text.indexOf("'", i + 1)
      if (end === -1) return text.length - 1
      i = end + 1
    } else if (ch === '"') {
      i = readDoubleQuoted(text, i).end + 1
    } else if (ch === '<' && text[i + 1] === '<' && text[i + 2] !== '<') {
      const heredoc = readHeredocStart(text, i)
      pending.push(heredoc)
      i = heredoc.end
    } else if (ch === '\n') {
      i = skipHeredocBodies(text, i + 1, pending)
    } else {
      if (ch === '(') depth++
      if (ch === ')' && --depth === 0) return i
      i++
    }
  }
  return text.length - 1
}

// Reads `<<DELIM`, `<<-DELIM` or `<<'DELIM'` at `start`.
function readHeredocStart(text, start) {
  let j = start + 2
  let stripTabs = false
  if (text[j] === '-') {
    stripTabs = true
    j++
  }
  while (text[j] === ' ' || text[j] === '\t') j++
  let delimiter = ''
  while (j < text.length && !/[\s;&|()<>]/.test(text[j])) {
    if (text[j] === "'" || text[j] === '"') {
      const end = text.indexOf(text[j], j + 1)
      const stop = end === -1 ? text.length : end
      delimiter += text.slice(j + 1, stop)
      j = stop + 1
    } else if (text[j] === '\\') {
      delimiter += text[j + 1] ?? ''
      j += 2
    } else {
      delimiter += text[j]
      j++
    }
  }
  return { delimiter, stripTabs, end: j }
}

// Skips the bodies of heredocs opened on the line that just ended; returns the
// index of the first character after the last delimiter line.
function skipHeredocBodies(text, start, pending) {
  let i = start
  while (pending.length) {
    const { delimiter, stripTabs } = pending.shift()
    if (!delimiter) continue
    while (i < text.length) {
      const lineEnd = text.indexOf('\n', i)
      const stop = lineEnd === -1 ? text.length : lineEnd
      const line = text.slice(i, stop)
      i = stop + 1
      if ((stripTabs ? line.replace(/^\t+/, '') : line) === delimiter) break
    }
  }
  return Math.min(i, text.length)
}

// Runs last, so every constant above is initialized.
main()
