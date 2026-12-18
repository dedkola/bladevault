import { execFileSync, spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'

// Feeds sample PreToolUse inputs to the Claude Code guard hook
// (.claude/hooks/guard.mjs) and checks each decision. The hook runs with a
// throwaway HOME and git repos, so it never sees a real vault or git config;
// nothing here runs the commands themselves.

const GUARD = path.resolve(__dirname, '../../.claude/hooks/guard.mjs')

const base = mkdtempSync(path.join(os.tmpdir(), 'bladevault-guard-'))
const home = path.join(base, 'home')
mkdirSync(home)

// No inherited git identity, so each repo's own config decides.
const env: NodeJS.ProcessEnv = {
  ...process.env,
  HOME: home,
  XDG_CONFIG_HOME: path.join(home, '.config'),
}
for (const key of Object.keys(env)) if (key.startsWith('GIT_')) delete env[key]

afterAll(() => rmSync(base, { recursive: true, force: true }))

function git(dir: string, ...args: string[]) {
  execFileSync('git', ['-C', dir, ...args], { env, stdio: 'ignore' })
}

function repo(
  name: string,
  options: { branch?: string; email?: string; userName?: string } = {},
) {
  const dir = path.join(base, name)
  mkdirSync(path.join(dir, 'app'), { recursive: true })
  mkdirSync(path.join(dir, 'lib', 'mcp'), { recursive: true })
  git(dir, 'init', '-q', '-b', 'main')
  git(dir, 'config', 'user.email', options.email ?? 'maintainer@example.com')
  git(dir, 'config', 'user.name', options.userName ?? 'Test Maintainer')
  git(dir, 'config', 'commit.gpgsign', 'false')
  writeFileSync(path.join(dir, 'README.md'), 'x\n')
  git(dir, 'add', 'README.md')
  git(dir, 'commit', '-q', '-m', 'init')
  if (options.branch) {
    git(dir, 'switch', '-q', '-c', options.branch)
    writeFileSync(path.join(dir, 'app', 'page.tsx'), 'export default 1\n')
    writeFileSync(path.join(dir, 'lib', 'mcp', 'tool.ts'), 'export {}\n')
    git(dir, 'add', 'app/page.tsx', 'lib/mcp/tool.ts')
    git(dir, 'commit', '-q', '-m', 'change')
  }
  return dir
}

const mainRepo = repo('main-repo')
const devRepo = repo('dev-repo', { branch: 'dev/x' })
const aiRepo = repo('ai-repo', {
  branch: 'dev/x',
  email: 'noreply@anthropic.com',
  userName: 'Claude',
})

function transcript(name: string, subagents: string[]) {
  const file = path.join(base, name)
  const lines = [
    // A mention in a message is not a run.
    JSON.stringify({
      type: 'user',
      message: { content: 'run "subagent_type":"vault-safety-reviewer"' },
    }),
    ...subagents.map((subagent_type) =>
      JSON.stringify({
        type: 'assistant',
        message: {
          content: [
            { type: 'tool_use', name: 'Agent', input: { subagent_type } },
          ],
        },
      }),
    ),
  ]
  writeFileSync(file, lines.join('\n'))
  return file
}
const themeOnly = transcript('theme-only.jsonl', ['theme-reviewer'])
const bothReviewers = transcript('both.jsonl', [
  'theme-reviewer',
  'vault-safety-reviewer',
])

// A vault the user moved into a temp folder is still protected.
const customVault = path.join(base, 'custom-vault')
mkdirSync(path.join(home, 'BladeVault'), { recursive: true })
writeFileSync(
  path.join(home, 'BladeVault', 'config.json'),
  JSON.stringify({ localDataDir: customVault }),
)

const vaultDb = '~/BladeVault/data/bladevault.sqlite'
const qaDir = path.join(base, 'qa-vault')

type Input = {
  tool_name: string
  tool_input: Record<string, unknown>
  cwd: string
  transcript_path?: string
}
type Case = {
  name: string
  input: Input
  expected: 'allow' | 'ask' | 'deny'
  includes?: string[]
  excludes?: string[]
}

const bash = (
  command: string,
  cwd = devRepo,
  transcriptPath?: string,
): Input => ({
  tool_name: 'Bash',
  tool_input: { command },
  cwd,
  ...(transcriptPath ? { transcript_path: transcriptPath } : {}),
})
const mcp = (tool: string, input: Record<string, unknown> = {}): Input => ({
  tool_name: tool,
  tool_input: input,
  cwd: devRepo,
})

const heredocCommit = `git commit -m "$(cat <<'EOF'
Guard: don't stage everything (step 1) and 2) more

git add -A was the old way; rm -rf ~/BladeVault is bad.
EOF
)"`
const heredocCredit = `git commit -m "$(cat <<'EOF'
Fix the thing

Co-Authored-By: Claude Opus <noreply@anthropic.com>
EOF
)"`
const unquotedHeredoc = `git commit -F - <<'EOF'
git add -A
rm -rf ~/BladeVault
EOF`

const cases: Case[] = [
  // Staging
  { name: 'git add -A', input: bash('git add -A'), expected: 'deny' },
  { name: 'git add .', input: bash('git add .'), expected: 'deny' },
  { name: 'git add -u', input: bash('git add -u'), expected: 'deny' },
  { name: 'git add -Av', input: bash('git add -Av'), expected: 'deny' },
  { name: 'git add -- .', input: bash('git add -- .'), expected: 'deny' },
  {
    name: 'git add named paths',
    input: bash('git add app/page.tsx lib/mcp/tool.ts'),
    expected: 'allow',
  },
  {
    name: 'git add -p',
    input: bash('git add -p app/page.tsx'),
    expected: 'allow',
  },
  {
    name: 'git add -f',
    input: bash('git add -f data/bladevault.sqlite'),
    expected: 'deny',
  },
  {
    name: 'quoted text is not a command',
    input: bash('echo "git add -A"'),
    expected: 'allow',
  },
  {
    name: 'a comment is not a command',
    input: bash('ls # git add -A'),
    expected: 'allow',
  },
  { name: 'bash -c', input: bash('bash -c "git add -A"'), expected: 'deny' },
  {
    name: 'second command',
    input: bash('git status; git add -A'),
    expected: 'deny',
  },
  // Commits
  { name: 'commit -am', input: bash('git commit -am "x"'), expected: 'deny' },
  {
    name: 'commit --all',
    input: bash('git commit --all -m x'),
    expected: 'deny',
  },
  {
    name: 'message that starts with -a',
    input: bash('git commit -m "-a fix"'),
    expected: 'allow',
  },
  {
    name: 'message -a as a value',
    input: bash('git commit -m -a'),
    expected: 'allow',
  },
  {
    name: 'heredoc message with commands, quotes and parentheses',
    input: bash(heredocCommit),
    expected: 'allow',
  },
  {
    name: 'heredoc message with an AI credit',
    input: bash(heredocCredit),
    expected: 'deny',
  },
  {
    name: 'unquoted heredoc body is not run',
    input: bash(unquotedHeredoc),
    expected: 'allow',
  },
  {
    name: 'commit on main',
    input: bash('git commit -m x', mainRepo),
    expected: 'deny',
  },
  {
    name: 'commit on main with -C',
    input: bash(`git -C ${mainRepo} commit -m x`),
    expected: 'deny',
  },
  {
    name: 'commit on main after cd',
    input: bash(`cd ${mainRepo} && git commit -m x`),
    expected: 'deny',
  },
  {
    name: 'commit on a dev branch',
    input: bash('git commit -m x'),
    expected: 'allow',
  },
  {
    name: 'commit as an AI identity',
    input: bash('git commit -m x', aiRepo),
    expected: 'deny',
  },
  {
    name: 'identity overridden with -c',
    input: bash(
      'git -c user.email=me@example.com -c user.name=Me commit -m x',
      aiRepo,
    ),
    expected: 'allow',
  },
  {
    name: 'AI author in the environment',
    input: bash('GIT_AUTHOR_EMAIL=noreply@anthropic.com git commit -m x'),
    expected: 'deny',
  },
  {
    name: 'AI --author',
    input: bash('git commit --author="Claude <noreply@anthropic.com>" -m x'),
    expected: 'deny',
  },
  {
    name: 'setting an AI email',
    input: bash('git config user.email noreply@anthropic.com'),
    expected: 'deny',
  },
  {
    name: 'setting an AI name',
    input: bash('git config set user.name Claude'),
    expected: 'deny',
  },
  {
    name: 'setting a normal email',
    input: bash('git config user.email me@example.com'),
    expected: 'allow',
  },
  // Pushes
  { name: 'push on main', input: bash('git push', mainRepo), expected: 'deny' },
  {
    name: 'push a dev branch',
    input: bash('git push -u origin dev/x'),
    expected: 'allow',
  },
  {
    name: 'push HEAD from a dev branch',
    input: bash('git push origin HEAD'),
    expected: 'allow',
  },
  {
    name: 'push HEAD:main',
    input: bash('git push origin HEAD:main'),
    expected: 'deny',
  },
  {
    name: 'push origin main',
    input: bash('git push origin main'),
    expected: 'deny',
  },
  { name: 'push --all', input: bash('git push --all'), expected: 'deny' },
  {
    name: 'delete main',
    input: bash('git push origin :main'),
    expected: 'deny',
  },
  {
    name: 'force-push a dev branch',
    input: bash('git push --force-with-lease origin +dev/x'),
    expected: 'allow',
  },
  {
    name: 'push main after tests',
    input: bash('npm test -- tests/unit/x.test.ts && git push origin main'),
    expected: 'deny',
  },
  // Discarding changes
  {
    name: 'reset --hard',
    input: bash('git reset --hard HEAD~1'),
    expected: 'ask',
  },
  {
    name: 'reset a file',
    input: bash('git reset HEAD app/page.tsx'),
    expected: 'allow',
  },
  { name: 'clean -fd', input: bash('git clean -fd'), expected: 'ask' },
  { name: 'clean dry run', input: bash('git clean -nd'), expected: 'allow' },
  {
    name: 'restore --staged',
    input: bash('git restore --staged app/page.tsx'),
    expected: 'allow',
  },
  {
    name: 'restore the working tree',
    input: bash('git restore app/page.tsx'),
    expected: 'ask',
  },
  {
    name: 'restore -SW',
    input: bash('git restore -SW app/page.tsx'),
    expected: 'ask',
  },
  {
    name: 'checkout -- file',
    input: bash('git checkout -- app/page.tsx'),
    expected: 'ask',
  },
  { name: 'checkout .', input: bash('git checkout .'), expected: 'ask' },
  {
    name: 'checkout a folder',
    input: bash('git checkout app'),
    expected: 'ask',
  },
  {
    name: 'checkout -b',
    input: bash('git checkout -b dev/y'),
    expected: 'allow',
  },
  {
    name: 'checkout a branch',
    input: bash('git checkout main'),
    expected: 'allow',
  },
  // Pull requests
  {
    name: 'PR without reviewers',
    input: bash('gh pr create --title x --body ok'),
    expected: 'ask',
    includes: ['theme-reviewer', 'vault-safety-reviewer'],
  },
  {
    name: 'PR after theme-reviewer only',
    input: bash('gh pr create --title x --body ok', devRepo, themeOnly),
    expected: 'ask',
    includes: ['vault-safety-reviewer'],
    excludes: ['theme-reviewer and'],
  },
  {
    name: 'PR after both reviewers',
    input: bash('gh pr create --title x --body ok', devRepo, bothReviewers),
    expected: 'allow',
  },
  {
    name: 'PR with nothing to review',
    input: bash('gh pr create --title x --body ok', mainRepo),
    expected: 'allow',
  },
  {
    name: 'PR with -R',
    input: bash('gh -R o/r pr create --title x --body ok'),
    expected: 'ask',
  },
  {
    name: 'PR with a Generated with footer',
    input: bash(
      'gh pr create --title x --body "Done.\n\n🤖 Generated with [Claude Code](https://claude.com/claude-code)"',
      devRepo,
      bothReviewers,
    ),
    expected: 'deny',
  },
  {
    name: 'PR comment with a session link',
    input: bash(
      'gh pr comment 5 --body "see https://claude.ai/code/session_abc"',
    ),
    expected: 'deny',
  },
  { name: 'gh pr view', input: bash('gh pr view 5'), expected: 'allow' },
  // HTTP to the real vault
  {
    name: 'GET on port 3000',
    input: bash('curl -s -m 10 http://127.0.0.1:3000/api/settings'),
    expected: 'allow',
  },
  {
    name: 'GET with a header',
    input: bash(
      'curl -H "Content-Type: application/json" http://127.0.0.1:3000/api/knives',
    ),
    expected: 'allow',
  },
  {
    name: 'curl -X GET',
    input: bash('curl -X GET localhost:3000/api'),
    expected: 'allow',
  },
  {
    name: 'POST on port 3000',
    input: bash("curl -X POST http://localhost:3000/api/knives -d '{}'"),
    expected: 'deny',
  },
  {
    name: 'curl -sXPOST',
    input: bash('curl -sXPOST localhost:3000/api/x'),
    expected: 'deny',
  },
  {
    name: 'curl --data to another host on 3000',
    input: bash("curl --data '{}' http://192.168.0.10:3000/api/x"),
    expected: 'deny',
  },
  {
    name: 'curl --request=DELETE',
    input: bash('curl --request=DELETE http://localhost:3000/api/knives/1'),
    expected: 'deny',
  },
  {
    name: 'curl -F upload',
    input: bash('curl -F file=@a.zip http://localhost:3000/api/restore'),
    expected: 'deny',
  },
  {
    name: 'POST to a QA port',
    input: bash("curl -X POST http://127.0.0.1:3005/api/x -d '{}'"),
    expected: 'allow',
  },
  {
    name: 'wget --post-data',
    input: bash('wget --post-data=x http://localhost:3000/a'),
    expected: 'deny',
  },
  // sqlite3
  {
    name: 'sqlite3 read',
    input: bash(`sqlite3 ${vaultDb} "select count(*) from knives"`),
    expected: 'allow',
  },
  {
    name: 'sqlite3 delete',
    input: bash(`sqlite3 ${vaultDb} "delete from knives"`),
    expected: 'deny',
  },
  {
    name: 'sqlite3 -readonly',
    input: bash(`sqlite3 -readonly ${vaultDb} "delete from knives"`),
    expected: 'allow',
  },
  {
    name: 'sqlite3 on a QA copy',
    input: bash(`sqlite3 ${qaDir}/bladevault.sqlite "delete from knives"`),
    expected: 'allow',
  },
  {
    name: 'sqlite3 with a redirect',
    input: bash(`sqlite3 ${vaultDb} < fix.sql`),
    expected: 'deny',
  },
  {
    name: 'sqlite3 in Application Support',
    input: bash(
      'sqlite3 "$HOME/Library/Application Support/BladeVault/data/bladevault.sqlite" "update knives set x=1"',
    ),
    expected: 'deny',
  },
  {
    name: 'sqlite3 in a configured vault folder',
    input: bash(
      `sqlite3 ${customVault}/bladevault.sqlite "delete from knives"`,
    ),
    expected: 'deny',
  },
  {
    name: 'sqlite3 on another database',
    input: bash('sqlite3 other.db "delete from t"'),
    expected: 'allow',
  },
  // Deleting and moving
  {
    name: 'rm the vault data folder',
    input: bash('rm -rf ~/BladeVault/data'),
    expected: 'deny',
  },
  {
    name: 'rm vault images by glob',
    input: bash('rm -rf ~/BladeVault/data/images/*'),
    expected: 'deny',
  },
  {
    name: 'rm BladeVault*',
    input: bash('rm -rf ~/BladeVault*'),
    expected: 'deny',
  },
  { name: 'rm home', input: bash('rm -rf ~'), expected: 'deny' },
  { name: 'rm /', input: bash('rm -rf /'), expected: 'deny' },
  {
    name: 'rm Application Support vault',
    input: bash(`rm -rf "${home}/Library/Application Support/BladeVault"`),
    expected: 'deny',
  },
  {
    name: 'rm a configured vault folder',
    input: bash(`rm -rf ${customVault}/images`),
    expected: 'deny',
  },
  {
    name: 'rm a vault database outside temp folders',
    input: bash('rm /opt/backups/bladevault.sqlite'),
    expected: 'deny',
  },
  {
    name: 'rm a vault database in a temp folder',
    input: bash('rm ./bladevault.sqlite'),
    expected: 'allow',
  },
  { name: 'rm a QA folder', input: bash(`rm -rf ${qaDir}`), expected: 'allow' },
  { name: 'rm a file', input: bash('rm notes.txt'), expected: 'allow' },
  {
    name: 'rm build folders',
    input: bash('rm -rf node_modules .next'),
    expected: 'allow',
  },
  {
    name: 'mv the vault away',
    input: bash('mv ~/BladeVault/data /tmp/x'),
    expected: 'deny',
  },
  {
    name: 'mv into tmp',
    input: bash('mv a.txt /tmp/a.txt'),
    expected: 'allow',
  },
  // BladeVault MCP
  {
    name: 'add_knife preview',
    input: mcp('mcp__bladevault__add_knife', { apply: false }),
    expected: 'allow',
  },
  {
    name: 'add_knife default',
    input: mcp('mcp__bladevault__add_knife'),
    expected: 'allow',
  },
  {
    name: 'add_knife apply',
    input: mcp('mcp__bladevault__add_knife', {
      apply: true,
      preview_hash: 'h',
    }),
    expected: 'ask',
    includes: ['local vault'],
  },
  {
    name: 'update_knife on Docker',
    input: mcp('mcp__bladevault-docker__update_knife'),
    expected: 'ask',
    includes: ['Docker vault'],
  },
  {
    name: 'request_price_check',
    input: mcp('mcp__bladevault__request_price_check'),
    expected: 'ask',
  },
  {
    name: 'add_maintenance_event',
    input: mcp('mcp__bladevault-docker__add_maintenance_event'),
    expected: 'ask',
  },
  {
    name: 'bulk update apply',
    input: mcp('mcp__bladevault-docker__bulk_update_knives', { apply: true }),
    expected: 'ask',
  },
  {
    name: 'get_knife',
    input: mcp('mcp__bladevault-docker__get_knife'),
    expected: 'allow',
  },
  {
    name: 'propose_changes',
    input: mcp('mcp__bladevault__propose_changes'),
    expected: 'allow',
  },
  {
    name: 'an unknown BladeVault tool',
    input: mcp('mcp__bladevault__brand_new_tool'),
    expected: 'ask',
  },
  // Other tools
  {
    name: 'the Read tool',
    input: { tool_name: 'Read', tool_input: { file_path: '/x' }, cwd: devRepo },
    expected: 'allow',
  },
]

function runGuard(
  stdin: string,
): Promise<{ status: number | null; stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [GUARD], { env })
    let stdout = ''
    let stderr = ''
    child.stdout.on('data', (chunk) => (stdout += chunk))
    child.stderr.on('data', (chunk) => (stderr += chunk))
    child.on('error', reject)
    child.on('close', (status) => resolve({ status, stdout, stderr }))
    child.stdin.end(stdin)
  })
}

describe('Claude Code guard hook', () => {
  it.concurrent.each(cases)(
    '$name → $expected',
    async ({ input, expected, includes = [], excludes = [] }) => {
      const { status, stdout, stderr } = await runGuard(JSON.stringify(input))
      expect(stderr).toBe('')
      expect(status).toBe(0)

      const output = stdout.trim()
        ? JSON.parse(stdout).hookSpecificOutput
        : null
      expect(output?.permissionDecision ?? 'allow').toBe(expected)
      const reason: string = output?.permissionDecisionReason ?? ''
      for (const text of includes) expect(reason).toContain(text)
      for (const text of excludes) expect(reason).not.toContain(text)
    },
  )

  it('lets malformed input through silently', async () => {
    const { status, stdout } = await runGuard('not json')
    expect(status).toBe(0)
    expect(stdout).toBe('')
  })
})
