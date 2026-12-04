# GitHub Rulesets

Branch rulesets for the flow working branch → `development` → `staging` → `main`. Import each file in the repository settings: **Settings → Rules → Rulesets → New ruleset → Import a ruleset**.

| File                         | Branch        | Rules                                                                                   |
| :--------------------------- | :------------ | :-------------------------------------------------------------------------------------- |
| `development-protector.json` | `development` | No deletion or force push; changes only through a pull request; any merge method; no CI |
| `staging-protector.json`     | `staging`     | Same, plus the required check `validate`; merge commits only                            |
| `main-protector.json`        | `main`        | Same as `staging`                                                                       |

Why:

- **Merge commits only on `staging` and `main`.** A squash or rebase merge writes new commits, so the source branch never contains them: the next promotion repeats old changes and raises false conflicts.
- **No "Require branches to be up to date".** A promotion pull request always comes from the previous branch (`validate` enforces it), so the base only gains empty merge commits. The "out-of-date with the base branch" banner on a promotion pull request is expected and safe to ignore.
- **`validate`** is the job name in `.github/workflows/ci.yaml`. The `integration_id` `15368` is GitHub Actions. Renaming the job blocks every merge until the rulesets change with it.
