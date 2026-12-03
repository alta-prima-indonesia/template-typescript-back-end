---

name: commit
description: Commit the current changes with the AGENTS.md §9 message format ("[TYPE] lowercase imperative summary" plus a "- area: what and why" list). Use when the user runs /commit or asks to commit the current changes.
disable-model-invocation: true
---

# Commit

Commit the working tree following [AGENTS.md §9](../../../AGENTS.md#9-commits). Arguments, if any (for example `one commit`), are the user's instructions for this commit.

## Steps

1. Run `git status` and `git diff HEAD`, and read every untracked file. If there is nothing to commit, say so and stop.
2. Check the branch: commit on the current branch, normally `development` or a feature branch. Never commit directly on `staging` or `main` (they change only by PR); if the current branch is one of them, stop and ask which branch to use.
3. Leave out anything AGENTS.md §8 forbids committing: `.env*` (except `*.example`), `src/generated/`, `dist/`, and anything else that looks like a secret. Warn the user about each file left out.
4. Group the changes. One coherent change per commit: when the diff holds unrelated changes, stage and commit each group by file (`git add <files>`), in dependency order. When one file mixes two changes, commit them together and say so in the report.
5. Write the message from the actual diff:
   - **Title**: `[TYPE] lowercase imperative summary`, no trailing period.
     - `TYPE`: exactly one of `FEAT`, `FIX`, `REFACTOR`, `PERF`, `TEST`, `DOCS`, `BUILD`, `CHORE`.
   - **Body**: one line per area, `- area or file: what changed and why`.
   - Attribution: add only the lines the session's system reminder requires, nothing else.
6. Commit with the title and the body as two `-m` values, using a heredoc so the body's newlines are preserved:

```bash
git commit -m "[FIX] resolve review findings" -m "$(cat <<'EOF'
- rate-limit.guard.ts: parse IPv6 numerically so every IPv4-mapped form keys as its IPv4 client
- docs/architecture.md: rate limit keying
EOF
)"
```

7. Run `git status` and `git log --oneline -<n>` to confirm, then report each commit's hash and title.

## Rules

- Never push unless the user asks.
- Never use `--no-verify`, and never amend or rewrite an existing commit unless the user asks.
- If a pre-commit hook fails, fix the cause and create a new commit; report what failed.
- Don't run `bun run check` here unless the user asks; it is the gate before committing, not part of it.
