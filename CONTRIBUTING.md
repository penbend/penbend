# Contributing to Penbend

Use Node.js 24 or 26 and npm. From a clean checkout, run `npm ci` and `npm run dev`. The app opens on [localhost](http://127.0.0.1:4321). Try Atlas or connect a local Vite project you trust. Use a disposable design folder for manual checks.

Read the [TypeScript and Vue coding standards](docs/coding-standards.md). Run `npm run format` to apply the shared style and review the diff before submitting.

## Before submitting

1. Reproduce the issue with a small test or a project in `examples/`. Exclude personal designs, credentials and generated files.
2. Keep changes focused. Use the existing controls and tokens in `src/editor/controls`. Keep file and project access in the host or server. See [Architecture](docs/architecture.md).
3. Run `npm run check`. It checks formatting, lint rules, TypeScript, the production build and the Node tests.
4. For changes to the editor or project connection, run `npm run test:browser` after building. Set `PLAYWRIGHT_CORE` to an installed Playwright Core directory and `CHROMIUM_PATH` to a compatible Chromium executable. Tests use disposable designs.
5. For package changes, stage new files first. The package uses the Git file list. Run `npm run pack:local` and test the tarball in a fresh directory.

Describe what changed, how you tested it and any effect on saved documents or source writes. Include a small screenshot for visible changes. Keep security reports private as described in [Security](SECURITY.md).
