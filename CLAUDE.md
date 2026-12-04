@AGENTS.md

## Claude Code Tooling

- **Context7 MCP (`mcp__Context7__*`):** Configured in the tracked `.mcp.json` (HTTP, no key). Deferred: load via `ToolSearch` (`select:mcp__Context7__resolve-library-id,mcp__Context7__query-docs`) whenever `AGENTS.md` calls for a docs lookup, then call `resolve-library-id` followed by `query-docs`.
- **Skills (`.claude/skills/`, user-invoked):** `/qa-vault [port]` starts the dev server on a disposable vault for QA that writes data; `/open-pr` commits on a `dev/` branch and opens a PR with the right identity, one label and a release note.
- **Subagents (`.claude/agents/`, read-only reviewers):** Before reporting finished work or opening a PR, run `theme-reviewer` when the diff changes appearance in `app/`, `components/` or `static-app/`, and `vault-safety-reviewer` when it touches `lib/storage/`, `lib/local-db.ts`, `lib/services/`, `lib/mcp/`, `cli/`, `app/api/` or backup/restore code. Run both in parallel when both apply; fix confirmed findings and mention the rest.

## Dev Server & Live Preview

- `.claude/launch.json` is tracked in git (like `.mcp.json`, `.claude/settings.json`, `.claude/rules/`, `.claude/hooks/`, `.claude/skills/` and `.claude/agents/`; `settings.local.json` and `worktrees/` stay ignored), giving every worktree the `dev` server config on port `3000`. Start it with `preview_start` (`{ "name": "dev" }`).
- Only one worktree can bind port `3000` at a time—check if `3000` is already active or stop the other worktree's server first (or use a temporary local port without committing).
- After user-facing UI changes, ensure the dev server is running so the change can be checked live (real vault, read-only; see `AGENTS.md`).
- To preview a theme/style without persisting settings, dispatch `window.dispatchEvent(new CustomEvent('bladevault-settings-change', { detail: { themeStyle, theme } }))`.

## UI & CSS Gotchas

- **CSS Modules:** Attribute-only selectors must be prefixed with `.root` (e.g. `.root[data-theme-variant='forge'] .cell`).
