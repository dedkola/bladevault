@AGENTS.md

## Claude Code Tooling

- **Context7 MCP (`mcp__Context7__*`):** Configured in the tracked `.mcp.json` (HTTP, no key). Deferred: load via `ToolSearch` (`select:mcp__Context7__resolve-library-id,mcp__Context7__query-docs`) whenever `AGENTS.md` calls for a docs lookup, then call `resolve-library-id` followed by `query-docs`.
- **Skills (`.claude/skills/`, user-invoked):** `/qa-vault [port]` starts the dev server on a disposable vault for QA that writes data; `/open-pr` commits on a `dev/` branch and opens a PR with the right identity, one label and a release note.
- **Subagents (`.claude/agents/`, read-only reviewers):** Before reporting finished work or opening a PR, run `theme-reviewer` when the diff changes appearance in `app/`, `components/` or `static-app/`, and `vault-safety-reviewer` when it touches `lib/storage/`, `lib/local-db.ts`, `lib/services/`, `lib/mcp/`, `cli/`, `app/api/` or backup/restore code. Run both in parallel when both apply; fix confirmed findings and mention the rest.

## Enforced in `.claude/settings.json`

Permission rules and the `.claude/hooks/guard.mjs` hook enforce these; `AGENTS.md` has the full rules. If one stops a step you think is needed, tell the user instead of working around it.

- Merging a PR, deploying, publishing, watching CI and running the whole test suite ask the user first. Pushing a `dev/` branch and opening a PR do not ask again once the user has requested them.
- Use npm: yarn, pnpm and bun are denied.
- Stage reviewed paths by name: `git add -A`, `git add .`, `git add -u`, `git add -f` and `git commit -a` are blocked.
- Commit and push on a `dev/` branch: committing on `main` and pushing to `main` are blocked.
- Commit as the maintainer: an AI git identity, AI `Co-Authored-By` or "Generated with" lines, and session links in commits or PR text are blocked.
- `git reset --hard`, `git clean`, and a `git checkout` or `git restore` that discards working-tree changes ask the user first.
- `gh pr create` asks the user first when the diff needs `theme-reviewer` or `vault-safety-reviewer` and that reviewer has not run in the session.
- The real vault is read-only: HTTP writes to port `3000`, `sqlite3` writes to a vault database (read with `-readonly`), and deleting or moving a vault folder outside temp folders are blocked.
- BladeVault MCP writes ask the user first: `apply: true` calls, `update_knife`, `add_maintenance_event`, `request_price_check`, and any tool not known to be read-only.

## Dev Server & Live Preview

- `.claude/launch.json` is tracked in git (like `.mcp.json`, `.claude/settings.json`, `.claude/rules/`, `.claude/hooks/`, `.claude/skills/` and `.claude/agents/`; `settings.local.json` and `worktrees/` stay ignored), giving every worktree the `dev` server config on port `3000`. Start it with `preview_start` (`{ "name": "dev" }`).
- Only one worktree can bind port `3000` at a time—check if `3000` is already active or stop the other worktree's server first (or use a temporary local port without committing).
- After user-facing UI changes, ensure the dev server is running so the change can be checked live (real vault, read-only; see `AGENTS.md`).
- To preview a theme/style without persisting settings, dispatch `window.dispatchEvent(new CustomEvent('bladevault-settings-change', { detail: { themeStyle, theme } }))`.

## UI & CSS Gotchas

- **CSS Modules:** Attribute-only selectors must be prefixed with `.root` (e.g. `.root[data-theme-variant='forge'] .cell`).
