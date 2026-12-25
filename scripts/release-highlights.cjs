const { execFileSync } = require('child_process')

// Builds the short "What's new" list the desktop app shows after an update.
// It runs at build time (from electron-builder.config.cjs) and reads the
// commit titles since the previous release tag. Two title styles are listed:
// "feat: …" / "fix: …" / "perf: …", and merged PRs titled "Wishlist: Show …"
// or "Add …". Chores, docs, CI, tests, dependency and version bumps, and
// areas desktop users never see are left out.

const MAX_ITEMS = 5
const INCLUDED_TYPES = new Map([
  ['feat', 0],
  ['fix', 1],
  ['perf', 1],
])
const CONVENTIONAL = /^(\w+)(?:\([^)]*\))?(!)?:\s*(.+)$/
// Other conventional types, never listed whatever their scope.
const SKIPPED_TYPES =
  /^(?:build|chore|ci|docs?|refactor|revert|style|tests?|wip)(?:\([^)]*\))?!?:/i
// Areas of the repository that are not part of the desktop app.
const SKIPPED_AREAS =
  /^(?:agent guidance|claude code|contributing|docker|github actions|readme)\b[^:]*:/i
const DEPENDENCY_BUMP = /^bump\s/i
const FIX_TEXT = /^(?:[^:]+:\s*)?fix\b/i
const PR_SUFFIX = /\s*\(#\d+\)$/
const VERSION_BUMP = /^v?\d+\.\d+\.\d+([.-][0-9A-Za-z.-]+)?$/

// Turns one commit title into a list item, or null when it is not shown.
function toHighlight(subject) {
  if (typeof subject !== 'string') return null
  const title = subject.trim()
  if (!title || VERSION_BUMP.test(title) || title.startsWith('Merge ')) {
    return null
  }
  const match = CONVENTIONAL.exec(title)
  const type = match ? match[1].toLowerCase() : null
  if (INCLUDED_TYPES.has(type)) {
    return toItem(match[3], INCLUDED_TYPES.get(type))
  }
  // Any other title is listed only when it came from a merged PR.
  if (
    !PR_SUFFIX.test(title) ||
    SKIPPED_TYPES.test(title) ||
    SKIPPED_AREAS.test(title) ||
    DEPENDENCY_BUMP.test(title)
  ) {
    return null
  }
  return toItem(title, FIX_TEXT.test(title) ? 1 : 0)
}

function toItem(value, rank) {
  const text = value.replace(PR_SUFFIX, '').trim()
  if (!text) return null
  return { rank, text: text.charAt(0).toUpperCase() + text.slice(1) }
}

// Features first, then fixes, each in commit order, at most MAX_ITEMS.
function buildReleaseHighlights(subjects, limit = MAX_ITEMS) {
  const seen = new Set()
  const highlights = []
  subjects.forEach((subject, index) => {
    const item = toHighlight(subject)
    if (!item || seen.has(item.text.toLowerCase())) return
    seen.add(item.text.toLowerCase())
    highlights.push({ ...item, index })
  })
  highlights.sort((a, b) => a.rank - b.rank || a.index - b.index)
  return {
    items: highlights.slice(0, limit).map((item) => item.text),
    moreCount: Math.max(0, highlights.length - limit),
  }
}

function git(args, cwd) {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  }).trim()
}

// Reads commit titles since the previous tag. Returns null when the history
// or tags are missing (for example a shallow clone), so no list is shipped.
function readReleaseHighlights(cwd = process.cwd()) {
  try {
    const previousTag = git(['describe', '--tags', '--abbrev=0', 'HEAD^'], cwd)
    const log = git(
      [
        'log',
        `${previousTag}..HEAD`,
        '--reverse',
        '--no-merges',
        '--format=%s',
      ],
      cwd,
    )
    const result = buildReleaseHighlights(log ? log.split('\n') : [])
    return result.items.length > 0 ? result : null
  } catch {
    return null
  }
}

module.exports = { MAX_ITEMS, buildReleaseHighlights, readReleaseHighlights }

if (require.main === module) {
  console.log(JSON.stringify(readReleaseHighlights(), null, 2))
}
