#!/usr/bin/env node
// Checks a pull request against the AGENTS.md rules that CI can see:
// exactly one category label, a filled-in release note, no AI identity or AI
// credits, no ignored files and no other package manager's lockfile. Bot PRs
// skip the label and release-note checks. Scraper code changed without a
// scrape test or fixture only warns, since "meaningful" is a judgment call.
//
// Runs in .github/workflows/pr-policy.yml; the functions are exported for
// tests/unit/pr-policy.test.ts.
'use strict'

const { execFileSync } = require('node:child_process')
const fs = require('node:fs')

// scripts/release-notes.cjs groups the release page by these labels.
const CATEGORY_LABELS = [
  'feature',
  'enhancement',
  'bug',
  'documentation',
  'internal',
]

const AI_NAMES = '(claude|anthropic|openai|chatgpt|copilot|codex|devin|gemini)'
const AI_IDENTITY = new RegExp(`\\b${AI_NAMES}\\b|cursor\\.com`, 'i')
const AI_CREDITS = [
  new RegExp(`co-authored-by:[^\\n]*\\b${AI_NAMES}\\b`, 'i'),
  /generated (with|by) \[?(claude|chatgpt|copilot|codex|gemini)/i,
  /claude\.ai\/code\/session/i,
  /^claude-session:/im,
]

// Files .gitignore keeps out on purpose; a PR that adds one used `git add -f`.
const FORBIDDEN_PATHS = [
  {
    test: (file) =>
      /(^|\/)\.env($|\.)/.test(file) && !/(^|\/)\.env\.example$/.test(file),
    what: 'an environment file',
  },
  {
    test: (file) => file === '.claude/settings.local.json',
    what: 'local Claude Code settings',
  },
  {
    test: (file) => /\.sqlite(-shm|-wal)?$/.test(file),
    what: 'a SQLite database',
  },
  {
    test: (file) => /^data\//.test(file) && !/(^|\/)\.gitkeep$/.test(file),
    what: 'vault data',
  },
  { test: (file) => /^design-proposals\//.test(file), what: 'a design mockup' },
  {
    test: (file) =>
      /^(\.next|dist|output|static-app\/out|static-app\/\.next)\//.test(file),
    what: 'build output',
  },
]

const OTHER_LOCKFILES = new Set([
  'yarn.lock',
  'pnpm-lock.yaml',
  'bun.lock',
  'bun.lockb',
])

function isBot(user) {
  return user?.type === 'Bot' || /\[bot\]$/.test(user?.login || '')
}

function labelProblem(labels) {
  const categories = labels.filter((label) => CATEGORY_LABELS.includes(label))
  if (categories.length === 1) return null
  const found = categories.length
    ? `it has ${categories.join(', ')}`
    : 'it has none'
  return `Add exactly one category label (${CATEGORY_LABELS.join(', ')}); ${found}.`
}

// The text under "## Release note", without the template's HTML comment.
function releaseNoteText(body) {
  const match = String(body || '').match(
    /^##\s+Release note\s*$([\s\S]*?)(?=^##\s|(?![\s\S]))/im,
  )
  if (!match) return null
  return match[1].replace(/<!--[\s\S]*?-->/g, '').trim()
}

function releaseNoteProblem(body) {
  const text = releaseNoteText(body)
  if (text === null)
    return 'Keep the "## Release note" section from the PR template.'
  if (!text)
    return 'Fill in the Release note with one plain sentence for users, or `none`.'
  return null
}

function aiCreditProblems(texts) {
  return texts
    .filter(({ text }) => AI_CREDITS.some((pattern) => pattern.test(text)))
    .map(
      ({ where }) =>
        `Remove the AI credit (Co-Authored-By, "Generated with" or a session link) from ${where}.`,
    )
}

function aiIdentityProblems(commits) {
  const problems = []
  for (const commit of commits) {
    for (const role of ['author', 'committer']) {
      const name = commit[`${role}Name`] || ''
      const email = commit[`${role}Email`] || ''
      // GitHub's own committer and bot accounts are not agent identities.
      if (/\[bot\]$/.test(name) || email === 'noreply@github.com') continue
      if (AI_IDENTITY.test(name) || AI_IDENTITY.test(email)) {
        problems.push(
          `Commit ${commit.sha.slice(0, 7)} has an AI ${role} (${name} <${email}>); commit as the maintainer.`,
        )
      }
    }
  }
  return problems
}

function forbiddenPathProblems(files) {
  const problems = []
  for (const file of files) {
    const rule = FORBIDDEN_PATHS.find(({ test }) => test(file))
    if (rule)
      problems.push(
        `Remove ${file}: it is ${rule.what}, which .gitignore keeps out of the repository.`,
      )
  }
  return problems
}

function lockfileProblems(trackedFiles) {
  return trackedFiles
    .filter((file) => OTHER_LOCKFILES.has(file.split('/').pop()))
    .map(
      (file) =>
        `Remove ${file}: BladeVault uses npm and package-lock.json only.`,
    )
}

function scraperWarning(files) {
  const scraper = files.filter((file) =>
    /^lib\/scrape[^/]*\.ts$|^app\/api\/scrape\//.test(file),
  )
  if (!scraper.length) return null
  const tested = files.some((file) =>
    /^tests\/unit\/scrape-[^/]*\.test\.ts$|^tests\/fixtures\/scrape\//.test(
      file,
    ),
  )
  if (tested) return null
  return `Scraper code changed (${scraper.join(', ')}) without a scrape test or fixture. Meaningful extraction changes get a fixture in tests/fixtures/scrape/ and a tests/unit/scrape-*.test.ts regression.`
}

function checkPullRequest({ pr, commits, changedFiles, trackedFiles }) {
  const errors = []
  if (!isBot(pr.user)) {
    const label = labelProblem(pr.labels)
    if (label) errors.push(label)
    const note = releaseNoteProblem(pr.body)
    if (note) errors.push(note)
  }
  errors.push(
    ...aiCreditProblems([
      { where: 'the PR title', text: pr.title || '' },
      { where: 'the PR description', text: pr.body || '' },
      ...commits.map((commit) => ({
        where: `commit ${commit.sha.slice(0, 7)}`,
        text: commit.message,
      })),
    ]),
    ...aiIdentityProblems(commits),
    ...forbiddenPathProblems(changedFiles),
    ...lockfileProblems(trackedFiles),
  )
  const warning = scraperWarning(changedFiles)
  return { errors, warnings: warning ? [warning] : [] }
}

// ---------------------------------------------------------------------------
// GitHub Actions entry point

function git(...args) {
  return execFileSync('git', args, {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  })
}

function readCommits(base, head) {
  const unit = '\x1f'
  const record = '\x1e'
  const log = git(
    'log',
    `--format=%H${unit}%an${unit}%ae${unit}%cn${unit}%ce${unit}%B${record}`,
    `${base}..${head}`,
  )
  return log
    .split(record)
    .map((entry) => entry.replace(/^\n/, ''))
    .filter(Boolean)
    .map((entry) => {
      const [
        sha,
        authorName,
        authorEmail,
        committerName,
        committerEmail,
        message,
      ] = entry.split(unit)
      return {
        sha,
        authorName,
        authorEmail,
        committerName,
        committerEmail,
        message,
      }
    })
}

// The event payload can be stale: `gh pr create --label` adds labels just
// after the "opened" event. Read the current title, body and labels instead.
function currentPullRequest(event) {
  const payload = event.pull_request
  const pr = {
    user: payload.user,
    title: payload.title,
    body: payload.body,
    labels: (payload.labels || []).map((label) => label.name),
  }
  try {
    const fresh = JSON.parse(
      execFileSync(
        'gh',
        [
          'pr',
          'view',
          String(payload.number),
          '--repo',
          process.env.GITHUB_REPOSITORY,
          '--json',
          'title,body,labels',
        ],
        { encoding: 'utf8' },
      ),
    )
    pr.title = fresh.title
    pr.body = fresh.body
    pr.labels = fresh.labels.map((label) => label.name)
  } catch (error) {
    console.log(
      `::notice::Using the event payload; could not read the current PR: ${error.message}`,
    )
  }
  return pr
}

function main() {
  const event = JSON.parse(
    fs.readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8'),
  )
  if (!event.pull_request) {
    console.log('Not a pull request event; nothing to check.')
    return
  }
  const base = event.pull_request.base.sha
  const head = event.pull_request.head.sha

  const result = checkPullRequest({
    pr: currentPullRequest(event),
    commits: readCommits(base, head),
    changedFiles: git(
      'diff',
      '--name-only',
      '--diff-filter=ACMR',
      `${base}...${head}`,
    )
      .split('\n')
      .filter(Boolean),
    trackedFiles: git('ls-tree', '-r', '--name-only', head)
      .split('\n')
      .filter(Boolean),
  })

  for (const warning of result.warnings) console.log(`::warning::${warning}`)
  for (const error of result.errors) console.log(`::error::${error}`)
  if (result.errors.length) {
    process.exitCode = 1
  } else {
    console.log(
      'The pull request follows the label, release note, attribution and file rules.',
    )
  }
}

if (require.main === module) main()

module.exports = {
  CATEGORY_LABELS,
  aiCreditProblems,
  aiIdentityProblems,
  checkPullRequest,
  forbiddenPathProblems,
  isBot,
  labelProblem,
  lockfileProblems,
  releaseNoteProblem,
  releaseNoteText,
  scraperWarning,
}
