# Contributing to Lumiere

## Discuss a change

Search [open issues](https://github.com/HimanshuHD/lumiere-app/issues) first to see whether the change is already planned. For a bug report, include the app revision or environment, browser, steps to reproduce, and what you expected to happen. Use sample files you have permission to share and redact credentials, account details, and private book content.

For a suspected security issue, use [private vulnerability reporting](https://github.com/HimanshuHD/lumiere-app/security) if GitHub offers it, or contact the maintainer privately before posting details.

## Develop and test

Follow the [local setup guide](docs/development/local-setup.md). Create a focused branch from `staging`, then link the relevant issue and describe how you tested the change in your pull request.

```sh
npm run typecheck
npm run lint
npm test
npm run build
```

For UI changes, follow the [browser validation guide](docs/development/quality-validation.md) and include screenshots or reproduction steps where useful. For schema or Edge Function changes, include the migration or function code and run the applicable Supabase checks against a disposable local stack. Use synthetic accounts and documents for tests and screenshots.

## Review and release

Open pull requests against `staging` and mark them ready when the change is ready for CI. After the required checks pass, the maintainer coordinates hosted preview verification where the change needs it. Release PRs promote accepted staging revisions to `main`. See the [Pages promotion guide](docs/development/pages-promotion.md) for environment and sign-off details.
