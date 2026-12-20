# Penbend editor

Read [Coding standards](docs/coding-standards.md) and [Contributing](CONTRIBUTING.md) before changing TypeScript or Vue.

- Keep the editor usable on its own. Preserve the separation between canvas drafts and reviewed source writes.
- Write named functions with explicit return types, descriptive variables, braced guards and one assignment per line. Use interfaces for object contracts. Keep inline callbacks focused.
- Use four spaces for TypeScript and two in Vue templates. Run `npm run format -- <paths>` on changed source files, then `npm run check`.
- Run `npm run test:browser` after building for editor or connection changes. Exercise write paths only in disposable projects. Keep user projects and example source formatting intact.
