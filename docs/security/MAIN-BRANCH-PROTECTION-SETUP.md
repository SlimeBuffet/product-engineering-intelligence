# Main Branch Protection Setup

- Status: **NOT CONFIGURED**
- Target repository: `SlimeBuffet/product-engineering-intelligence`
- Target branch: `main`
- Tracking issue: [#45 — Configure main branch protection and required CI checks](https://github.com/SlimeBuffet/product-engineering-intelligence/issues/45)
- Last repository inspection: 2026-12-21

This runbook records the administrator-side settings needed to protect `main`. It does not claim that repository settings have been changed. On the last inspection, GitHub reported `main.protected=false` and the repository-level ruleset listing returned an empty array.

## Recommended configuration

Use a repository branch ruleset so the target branch, enforcement mode, rules and bypass policy are visible together.

| Setting | Required value |
| --- | --- |
| Ruleset name | `Protect main` |
| Enforcement status | `Active` |
| Target branches | Include the repository's default branch (currently `main`) |
| Bypass list | Empty; no actors or apps may bypass |
| Require a pull request before merging | Enabled |
| Required approving reviews | `0` for now; revisit when a second maintainer is available |
| Require conversation resolution | Enabled |
| Require status checks to pass | Enabled |
| Required status check | `Quality gates` |
| Require branches to be up to date before merging | Enabled |
| Restrict deletions | Enabled |
| Block force pushes | Enabled |

An empty bypass list is intentional: the rule should apply to repository administrators too. Do not add the repository owner, administrators, users, teams, or GitHub Apps as bypass actors. If GitHub presents a separate administrator-bypass option in a legacy branch-protection form, enable the option that applies the protection to administrators / disables bypass.

## Configure in GitHub

1. Open the repository on GitHub and select **Settings**.
2. Under **Code, planning, and automation**, open **Rulesets**.
3. Select **New ruleset**, then **New branch ruleset**.
4. Name it `Protect main` and set enforcement to **Active**.
5. Under **Target branches**, add the default branch (currently `main`). Do not use a wildcard that also protects feature branches unless that is separately intended.
6. Leave the bypass list empty.
7. Enable the branch protection rules in the table above.
8. In required status checks, add the exact check name `Quality gates`. Confirm that the entry is committed/selected in the UI; typing the name without selecting the offered check may not add it.
9. Enable the up-to-date requirement. GitHub requires a required status check to be defined when this setting is enabled.
10. Save/create the ruleset and verify the resulting ruleset is shown as **Active** and targets `main`.

Official GitHub instructions:
- [Creating rulesets for a repository](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/creating-rulesets-for-a-repository)
- [Available rules for rulesets](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/available-rules-for-rulesets)
- [About protected branches](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/about-protected-branches)

## Why zero required approvals for now

The repository currently has one maintainer account. A maintainer cannot provide an independent approval of their own pull request. Requiring one approval now could make normal contribution/merge operations impossible. Keep the required approval count at zero until a second maintainer is added; do not confuse this with the separate security-review requirement on security-sensitive PRs such as BASE-009.

## Verification checklist

After saving the ruleset, record the exact GitHub ruleset URL/ID and capture evidence of its active state and target branch. Then verify:

- [ ] GitHub reports the ruleset as **Active** and its target includes only `main`.
- [ ] Bypass list is empty.
- [ ] A pull request with a failing or pending `Quality gates` check cannot merge.
- [ ] A PR branch behind `main` is required to update and rerun checks before merging.
- [ ] Direct push to `main` is rejected by the ruleset.
- [ ] Force push to `main` is rejected.
- [ ] Deleting `main` is rejected.
- [ ] Administrator actions are subject to the same rules because no bypass actor is configured.
- [ ] Ruleset URL/ID, verifier, verification date, and test evidence are recorded in issue #45.

Do not test destructive protections by attempting to delete or force-update the real `main` branch. Use GitHub's visible active-ruleset configuration and a safe, non-destructive verification method.

## Current evidence

| Evidence | Current observation |
| --- | --- |
| Default branch | `main` |
| Branch protection API flag | `protected=false` |
| Repository ruleset listing | Empty array |
| Required check configured | Not verified |
| Enforcement active | No active ruleset found in repository listing |
| Direct-push/force-push/deletion rejection | Not tested |

This work remains **NOT CONFIGURED** until the repository administrator applies the settings and the active ruleset is independently inspected. A documentation commit does not satisfy issue #45's acceptance criteria by itself.
