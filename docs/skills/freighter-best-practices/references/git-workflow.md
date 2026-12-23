# Git & PR Workflow -- Freighter Extension

## Main Branch

The primary branch is `master`. All feature work branches from and merges back
to `master`.

## Branch Naming

Use descriptive prefixes:

| Prefix     | Use Case                   | Example                        |
| ---------- | -------------------------- | ------------------------------ |
| `feature/` | New functionality          | `feature/token-swap-ui`        |
| `fix/`     | Bug fixes                  | `fix/balance-display-rounding` |
| `chore/`   | Maintenance, config, deps  | `chore/upgrade-vite`           |
| `bugfix/`  | Alternative bug fix prefix | `bugfix/content-script-race`   |

## Commit Messages

- Start with an action verb in present tense: **Add**, **Fix**, **Update**,
  **Improve**, **Remove**, **Refactor**
- Keep the subject line concise (under 72 characters)
- PR number is auto-added by GitHub on squash merge

```
Add token swap confirmation dialog
Fix balance rounding for very small amounts
Update Vite to v8.4
Refactor background message handler registration
```

## Pull Request Expectations

- **Focused scope** -- one concern per PR. Split large changes into stacked PRs.
- **Screenshots** for any UI changes (before/after)
- **Self-review** -- review your own diff before requesting reviews
- **Tests** for new features and bug fixes
- **Cross-browser testing** -- verify in both Chrome and Firefox
- **Translations updated** -- run `yarn translations:extract` and commit locale
  changes

## CI on Pull Requests

Two workflows run automatically on every PR:

1. **`runTests.yml`** -- runs the type check, ESLint, Vitest unit tests and
   Playwright e2e tests
2. **`codeql.yml`** -- runs CodeQL security analysis

Both must pass before merging.

## Release Branches

Freighter uses release branches to manage versioned releases:

| Branch              | Purpose                                                        |
| ------------------- | -------------------------------------------------------------- |
| `release`           | Active release branch created by the release workflow          |
| `emergency-release` | Hotfix branch for releasing critical fixes from older versions |

## Release Process

Releases are managed by the `newRelease.yml` GitHub Actions workflow:

1. Manual dispatch with `appVersion` parameter (e.g., `5.12.0`)
2. Workflow creates a `release` (or `emergency-release`) branch and a `v{X.Y.Z}`
   version branch
3. Bumps `package.json` version and `manifest.json` version on the version
   branch
4. Opens a PR from `v{X.Y.Z}` into the release branch
5. Later, `submitProduction.yml` creates the plain semver git tag (`X.Y.Z`) and
   GitHub release during store submission

## Submission Workflows

Submission workflows by channel:

- **`submitProduction.yml`** -- creates the semver git tag and GitHub release,
  then submits to the stores per its inputs: `chrome_mode` (`none` / `draft`
  (default) / `publish`) and `firefox_channel` (`none` (default) / `unlisted` /
  `listed`). By default, Chrome receives a draft upload and Firefox is skipped;
  neither store publishes this build. The tag, GitHub release and Slack post
  still happen. For a regular store release, pick `publish` and `listed`.
- **`submitBeta.yml`** -- beta/preview submission
- **npm** -- `deployFreighterApiProduction.yml` publishes
  `@stellar/freighter-api` to the npm registry
