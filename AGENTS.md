# Penbend editor

Read [Coding standards](docs/coding-standards.md) and [Contributing](CONTRIBUTING.md) before changing TypeScript or Vue.

- Keep the editor usable on its own. Preserve the separation between canvas drafts and reviewed source writes.
- Write named functions with explicit return types, descriptive variables, braced guards and one assignment per line. Use interfaces for object contracts. Keep inline callbacks focused.
- When splitting a Vue component, put private partials beside the main component and prefix their filenames with `_`. Import `_Panel.vue` as `Panel`. Keep shared components unprefixed.
- Use four spaces for TypeScript and two in Vue templates. Run `npm run format -- <paths>` on changed source files, then `npm run check`.
- Run `npm run test:browser` after building for editor or connection changes. Exercise write paths only in disposable projects. Keep user projects and example source formatting intact.
