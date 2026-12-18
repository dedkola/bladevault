import { createRequire } from 'node:module'
import { describe, expect, it } from 'vitest'

const loadCommonJs = createRequire(import.meta.url)
const {
  checkPullRequest,
  forbiddenPathProblems,
  labelProblem,
  lockfileProblems,
  releaseNoteText,
  scraperWarning,
} = loadCommonJs('../../scripts/check-pr-policy.cjs')

const TEMPLATE_BODY = `## What changed

Adds a thing.

## Release note

<!-- One sentence for the release page, written for people who use BladeVault. Write "none" for changes users won't notice. -->

RELEASE

## How it was verified

- [x] \`npm run lint\`
`

const body = (release: string) => TEMPLATE_BODY.replace('RELEASE', release)

const maintainerCommit = {
  sha: 'a1b2c3d4e5f6',
  authorName: 'Test Maintainer',
  authorEmail: 'maintainer@example.com',
  committerName: 'Test Maintainer',
  committerEmail: 'maintainer@example.com',
  message: 'Settings: add a thing\n',
}

function pullRequest(overrides: Record<string, unknown> = {}) {
  return {
    pr: {
      user: { login: 'maintainer', type: 'User' },
      title: 'Settings: add a thing',
      body: body('Settings can now do a thing.'),
      labels: ['feature'],
    },
    commits: [maintainerCommit],
    changedFiles: ['lib/settings.ts'],
    trackedFiles: ['package.json', 'package-lock.json'],
    ...overrides,
  }
}

describe('labels', () => {
  it('accepts exactly one category label alongside other labels', () => {
    expect(labelProblem(['bug', 'needs review'])).toBeNull()
  })

  it('rejects no category label or more than one', () => {
    expect(labelProblem([])).toMatch(/it has none/)
    expect(labelProblem(['dependencies'])).toMatch(/it has none/)
    expect(labelProblem(['bug', 'internal'])).toMatch(/it has bug, internal/)
  })
})

describe('release note', () => {
  it('reads the text under the heading without the template comment', () => {
    expect(releaseNoteText(body('Photos load faster.'))).toBe(
      'Photos load faster.',
    )
    expect(releaseNoteText(body('none'))).toBe('none')
  })

  it('treats a missing section or only the template comment as missing', () => {
    expect(releaseNoteText('## What changed\n\nStuff')).toBeNull()
    expect(releaseNoteText(body(''))).toBe('')
  })

  it('reads a release note that ends the description', () => {
    expect(releaseNoteText('## Release note\n\nnone')).toBe('none')
  })
})

describe('checkPullRequest', () => {
  it('passes a pull request that follows the rules', () => {
    expect(checkPullRequest(pullRequest())).toEqual({
      errors: [],
      warnings: [],
    })
  })

  it('fails a missing label or an empty release note', () => {
    const { errors } = checkPullRequest(
      pullRequest({ pr: { ...pullRequest().pr, labels: [], body: body('') } }),
    )
    expect(errors).toHaveLength(2)
  })

  it('skips the label and release note checks for bots', () => {
    const { errors } = checkPullRequest(
      pullRequest({
        pr: {
          user: { login: 'dependabot[bot]', type: 'Bot' },
          title: 'Bump next',
          body: 'Bumps next.',
          labels: ['dependencies'],
        },
      }),
    )
    expect(errors).toEqual([])
  })

  it('fails AI credits in the description and commit messages', () => {
    const { errors } = checkPullRequest(
      pullRequest({
        pr: {
          ...pullRequest().pr,
          body: `${body('none')}\n🤖 Generated with [Claude Code](https://claude.com/claude-code)`,
        },
        commits: [
          {
            ...maintainerCommit,
            message: 'Fix\n\nCo-Authored-By: Claude <noreply@anthropic.com>\n',
          },
        ],
      }),
    )
    expect(errors).toEqual([
      expect.stringMatching(/from the PR description/),
      expect.stringMatching(/from commit a1b2c3d/),
    ])
  })

  it('fails an AI author or committer but not GitHub or bot accounts', () => {
    const { errors } = checkPullRequest(
      pullRequest({
        commits: [
          {
            ...maintainerCommit,
            committerName: 'GitHub',
            committerEmail: 'noreply@github.com',
          },
          {
            ...maintainerCommit,
            sha: 'b2c3d4e5f6a1',
            authorName: 'dependabot[bot]',
            authorEmail: '49699333+dependabot[bot]@users.noreply.github.com',
          },
          {
            ...maintainerCommit,
            sha: 'c3d4e5f6a1b2',
            authorName: 'Claude',
            authorEmail: 'noreply@anthropic.com',
          },
        ],
      }),
    )
    expect(errors).toEqual([
      expect.stringMatching(/Commit c3d4e5f has an AI author/),
    ])
  })

  it('does not flag a commit message that only mentions an AI product', () => {
    const { errors } = checkPullRequest(
      pullRequest({
        commits: [
          {
            ...maintainerCommit,
            message: 'Docs: explain the Claude Desktop MCP setup\n',
          },
        ],
      }),
    )
    expect(errors).toEqual([])
  })
})

describe('files', () => {
  it('flags ignored files a pull request adds', () => {
    expect(
      forbiddenPathProblems([
        '.env',
        '.env.local',
        '.claude/settings.local.json',
        'data/bladevault.sqlite',
        'data/images/knife-1/photo.jpg',
        'design-proposals/option-a.html',
        '.next/server/app.js',
        'static-app/out/index.html',
        'backups/vault.sqlite-wal',
      ]),
    ).toHaveLength(9)
  })

  it('allows the files those folders are meant to hold', () => {
    expect(
      forbiddenPathProblems([
        '.env.example',
        'data/.gitkeep',
        'data/images/.gitkeep',
        'lib/local-db.ts',
        'docs/data/backup.md',
        'scripts/dist-helper.cjs',
      ]),
    ).toEqual([])
  })

  it('flags another package manager lockfile anywhere in the tree', () => {
    expect(
      lockfileProblems([
        'package-lock.json',
        'static-app/yarn.lock',
        'pnpm-lock.yaml',
      ]),
    ).toHaveLength(2)
    expect(lockfileProblems(['package-lock.json'])).toEqual([])
  })
})

describe('scraper warning', () => {
  it('warns when scraper code changes without a scrape test or fixture', () => {
    expect(scraperWarning(['lib/scrape-shopify.ts'])).toMatch(
      /lib\/scrape-shopify\.ts/,
    )
    expect(scraperWarning(['app/api/scrape/route.ts'])).toMatch(
      /app\/api\/scrape/,
    )
  })

  it('stays quiet when a scrape test or fixture changes too, or no scraper code changes', () => {
    expect(
      scraperWarning([
        'lib/scrape-shopify.ts',
        'tests/unit/scrape-shopify.test.ts',
      ]),
    ).toBeNull()
    expect(
      scraperWarning([
        'lib/scrape-shopify.ts',
        'tests/fixtures/scrape/shop.html',
      ]),
    ).toBeNull()
    expect(scraperWarning(['lib/settings.ts'])).toBeNull()
  })

  it('only warns, never fails the check', () => {
    const result = checkPullRequest(
      pullRequest({ changedFiles: ['lib/scrape-shopify.ts'] }),
    )
    expect(result.errors).toEqual([])
    expect(result.warnings).toHaveLength(1)
  })
})
