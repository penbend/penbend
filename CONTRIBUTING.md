# Contributing to Penbend

Bug reports, ideas and code are welcome.

- **Bug:** open an issue with the steps to repeat it. Report a security problem privately, as described in [Security](SECURITY.md).
- **Small fix:** open a pull request.
- **New feature or large change:** open an issue first. Then we can agree on the idea before you spend time on the code.

Before we merge your first pull request, you sign the [contributor agreement](CLA.md) once. A bot asks you for this in the pull request. You keep your copyright. Temperate B.V. can also use your work in paid versions of Penbend, and promises to keep it available as open source.

## Set up

Use Node.js 22.18 or later, 24 or 26, and npm. From a clean checkout, run `npm ci` and `npm run dev`. The app opens on [localhost](http://127.0.0.1:4321). Try Atlas or connect a local Vite project you trust. Use a disposable design folder for manual checks.

Read the [TypeScript and Vue coding standards](docs/coding-standards.md). Run `npm run format` to apply the shared style and review the diff before submitting.

## Before submitting

1. Reproduce the issue with a small test or a project in `examples/`. Exclude personal designs, credentials and generated files.
2. Keep changes focused. Use the existing controls and tokens in `src/editor/controls`. Keep file and project access in the host or server. See [Architecture](docs/architecture.md).
3. Run `npm run check`. It checks formatting, lint rules, TypeScript, the production build and the Node tests, all at the same time. A failed check shows its output.
4. For changes to the editor or project connection, run `npm run test:browser`, which also makes the build. To run one file, use `npm run build` and then `node --test tests/browser/images.ts`. Run `npx playwright-core install chromium` once before the first run, or set `CHROMIUM_PATH` to another Chromium executable. Tests use disposable designs.
5. For package changes, stage new files first. The package uses the Git file list. [Test the package](#test-the-package) in a project outside this folder.

Describe what changed, how you tested it and any effect on saved documents or source writes. Include a small screenshot for visible changes. Keep security reports private as described in [Security](SECURITY.md).

## Work on Penbend with Penbend

After a build, run `npm start -- --project . --css src/editor/local/app.css`. The editor preview uses a small native canvas so it can render inside itself.

To try the bundled React project, run `npm start -- --project examples/react/studio`. Choose **Browse components**, add **Overview** and Cmd/Ctrl-click **Type in motion**. Edit its title and open **Review**. **Apply** changes the example in your checkout, so restore it with `git checkout examples`.

## Test the package

`npm run pack:local` makes the package for npm, with the version in `package.json`. Run it from a trusted project with an installed Vite setup. This does not change the dependencies of that project.

```sh
npm run pack:local
package="$PWD"/penbend-penbend-0.1.1.tgz
cd ~/Code/my-app
npx --yes --package "$package" penbend
```

The command finds the Vite config in the current folder, checks the package manifest for Vue, React and Tailwind CSS, and looks for a stylesheet import in `src/main` before it tries conventional CSS paths. Use `--project . --css src/theme.css` to choose another stylesheet.

## Make a release

Set the version in `package.json`, run `npm install --package-lock-only` and push to `main`. After the checks pass, publish a release on GitHub with the tag `v` and that version, for example `v0.1.1`. The workflow `publish.yml` then makes the package and publishes it to npm. npm trusts that workflow, so there is no key.
