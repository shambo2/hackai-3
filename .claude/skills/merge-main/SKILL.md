---
name: merge-main
description: Review the current branch's full diff against main with the merge-reviewer agent, open or update the PR, wait for green checks, and merge to main only on APPROVE. Use whenever work is ready to land on main.
---

# /merge-main

Never merge to `main` any other way.

1. **Preflight.** Refuse if the current branch is `main`. Working tree must be clean (commit or stash first). `git fetch origin` and rebase on `origin/main`; resolve conflicts, then re-run `npm run typecheck && npm run lint && npm test && npm run build` (skip only if no `package.json`).
2. **Show the diff.** Print `git log --oneline origin/main..HEAD` and `git diff --stat origin/main...HEAD` to the user.
3. **Gates evidence.** Check the gate tier (CLAUDE.md "Gate tiers"; if the tier isn't stated, use Full). Full: qa-engineer passed (e2e ×3 on the final pass); ui-reviewer if UI changed; security-privacy if env/API/data/deps changed. Small fix: qa-engineer passed (e2e once); ui-reviewer only for visible copy/layout changes; security-privacy only for API/data changes. Run any that are missing now (in parallel).
4. **Oversight + local review.** Full tier: run the `overseer` agent first; a RED health stops the merge. Small fix: skip the overseer. Then spawn the `merge-reviewer` agent on `origin/main...HEAD`. If the last line is `VERDICT: REQUEST_CHANGES`, hand the blocking issues to the owning builder agent, fix, and restart from step 1. Max 3 loops, then stop and ask the user.
5. **PR.** `git push -u origin HEAD`. Create the PR if none exists (`gh pr create --base main`), title from the branch, body = the merge-reviewer summary + gate results + test evidence. Otherwise add the review as a PR comment.
6. **Checks.** `gh pr checks --watch`. `ci` and `secret-scan` must pass; `claude-review` must pass and must not end with REQUEST_CHANGES when it ran. On failure, fix and go back to step 1.
7. **Merge.** `gh pr merge --squash --delete-branch`. Then `git checkout main && git pull`, update `docs/PROGRESS.md` (Merged = yes), and report the PR link and what landed.
