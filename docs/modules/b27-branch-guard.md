# B27 — Branch guard (pre-push hook + CI job)

**Status: implemented, pending verify-b27 + security audit B27-A.** Decision 58 (user, 27-nov-2026). No API, database, dependency or legal-text changes. Replaces GitHub rulesets, which private repositories on the Free plan do not enforce.

**Rules** (`scripts/git/branch-guard-lib.mjs`, no dependencies):
- `main` and `academia/*` are never deleted and never rewritten (the old tip must be an ancestor of the new one).
- `main` never takes commits of an academy branch: for each `academia/*` ref (local and `origin/`), the commits of its **first-parent chain** since it left the old `main` must not be among the commits the push adds. Merging `main` into a branch brings main commits as second parents, so updating a branch never trips the check. A brand-file change on `main` itself is only a WARN (main carries the Acadexy demo brand).
- An academy branch only changes `packages/shared/src/brand.ts`, `apps/web/public/brand/**` and `apps/web/src/app/globals.css` against `origin/main` (three-dot diff from the merge base, both sides of renames).

**Where it runs** (`scripts/git/branch-guard.mjs`, exit 0 allowed / 1 blocked / 2 usage, read-only):
- `pre-push <remote>`: lefthook `pre-push` (`use_stdin: true`, refs on stdin). Installed by `pnpm install` (`prepare`) or `pnpm exec lefthook install`. Unknown remote commit → asks for `git fetch`. Skippable with `--no-verify` (forbidden for agents, AGENTS.md).
- `ci`: job `branch-guard` in `ci.yml` (`fetch-depth: 0`, every branch). `push`: fails when the event says `forced`, then the same rules with `before`/`after`. `pull_request`: fails when the head is `academia/*`; otherwise checks the PR commits against the merge base with `origin/main`. On an academy branch a red run stops Railway *Wait for CI*; on `main` it is an alarm (fix with `git revert`, never `--force`).

**Tests:** `scripts/git/branch-guard.test.mjs` (`node --test`, 15 scenarios on throwaway bare repos: fast-forward, delete, rewrite, fetch hint, brand-only branch, outside file, merge of `origin/main` into a branch, merge and fast-forward of a branch into `main`, local branch that merged local `main`, brand WARN, unguarded refs, CI forced, CI PRs, skipped events). Runs in the CI job too.

**Gotchas:** push `main` before the academy branch that merges it (otherwise the branch diff still shows the main changes); delete an academy branch from the GitHub web UI (the hook blocks it on purpose); a squash or cherry-pick of brand commits into `main` is only caught by the brand WARN.
