---
name: open-pr
description: Commit reviewed work on a dev/ branch and open a BladeVault pull request with the correct git identity, exactly one category label and a filled-in release note.
disable-model-invocation: true
argument-hint: '[short description of the change]'
---

# Open a BladeVault pull request

Running this skill is the user's authorization to commit, push and open one PR for the current work. It does not authorize merging, deploying or polling CI.

## 1. Check state

- `git status`, `git branch --show-current`, `git diff --stat`. Preserve unrelated changes — stage only paths that belong to this change, and list anything you leave out.
- If on `main` (or any non-`dev/` branch with no open PR), create `dev/<short-kebab-name>` from the current HEAD.
- Never stage `.claude/settings.local.json`, `.env*`, `data/`, `*.sqlite`, `design-proposals/`, or build output.

## 2. Check identity

- `git config user.name` and `git config user.email` must match the maintainer's existing commits: `git log --format='%an <%ae>' -20 | sort -u` (excluding bots). If the global identity is an agent/AI identity, set a **repository-local** identity matching those commits.
- No `Co-Authored-By` agent trailers, "Generated with" lines, `Claude-Session` links or AI author/committer anywhere.

## 3. Validate proportionally

Follow `AGENTS.md` → Tooling and proportional validation. Text-only change: inspect the diff, run nothing. Behavior change: the smallest relevant check (`npm test -- tests/unit/<file>.test.ts`, `npx eslint <paths>`, `npm run build` when routing/TS integration changed). Record exactly what ran for the PR body.

## 4. Commit and push

- Commit message: one imperative summary line in the style of recent `git log --oneline -15` (area prefix like `Desktop:` when the history uses one), optional body.
- Verify: `git log --format='%an <%ae> | %cn <%ce>%n%B' -1` — identity correct, no AI trailers.
- `git push -u origin <branch>`.

## 5. Create the PR

Use `gh pr create` with a body following `.github/pull_request_template.md`:

- **What changed** / **Why** — short, concrete.
- **Release note** — one plain sentence for BladeVault users, or `none` if users won't notice.
- **How it was verified** — tick only the checks that actually ran; name anything not verified.
- **Checklist** — tick only what is true.

Add **exactly one** category label (`scripts/release-notes.cjs` groups by it):

| Label           | Use for                          |
| --------------- | -------------------------------- |
| `feature`       | new capability                   |
| `enhancement`   | improvement to existing behavior |
| `bug`           | fix                              |
| `documentation` | docs only                        |
| `internal`      | CI, tests, refactors, tooling    |

If the category is genuinely ambiguous, ask before creating the PR.

## 6. Report

PR URL, branch, worktree path, label, release note, and which checks ran locally. Do not poll CI or merge.
