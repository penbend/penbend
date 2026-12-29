# Penbend

Design with real Vue and React components on an infinite canvas. Change the text, spacing, layout and styles of the components from your own project. Then review the difference and write it back to the source file.

![The Penbend editor with a component from the Atlas example](docs/editor.webp)

## Quick start

You need Node.js 22.18 or later, 24 or 26, on macOS or Linux. Run this in the folder of your Vue or React project, or in an empty folder to try the example.

```sh
npx @penbend/penbend
```

Then open [the editor](http://127.0.0.1:4321). You need no account and no database. To work on Penbend itself, see [Contributing](CONTRIBUTING.md).

## Edit your own project

**Only connect a project that you trust.** Penbend runs its Vite config and plugins on your computer, and it reads and writes the files in that folder.

Install the dependencies of your project first.

1. Start Penbend in the folder of your project, or choose **Connect folder** in the editor. Penbend remembers it.
2. Choose the pages to import, or click a component to add it to the canvas.
3. Double-click a text until you can type. Each double-click goes one layer deeper. Press Enter when you are done.
4. Select a layer to change its spacing, layout, colors and other styles in the right sidebar.
5. Choose **Review** to see the changed files. **Show patch** shows the exact difference.
6. Choose **Apply**, then **Confirm update**. Penbend changes your source files only in this step.

Commit your work in Git before you apply changes, so that you can always go back.

## What works, and what does not

| | Supported |
| --- | --- |
| Vue | Vue 3 single-file components |
| React | React 18 and 19, in `.jsx` and `.tsx` files. A file can hold more components. |
| Build tool | Projects with a Vite config, also when a server gives the pages. Penbend builds previews with Vite 8. Next.js and Nuxt have no Vite config, so they do not work yet. |
| Tailwind | Class editing needs Tailwind CSS 4 with `@tailwindcss/vite`. In other projects, Penbend writes inline styles. |
| System | macOS and Linux. Nobody tested Windows yet. |

- A page of your project becomes a canvas without its server, so lists are empty and some texts show a readable name.
- Penbend edits what it can find in the source as fixed text, classes, styles and props, also inside `cn()` and `cva()`. Values from expressions, spreads and repeated callbacks can limit an edit.
- Text without a fixed place in the code shows **Not saved to code**.
- Previews run your own app, with its router, stores and providers. They have no network, so a component that loads data needs [sample data](docs/previews.md#sample-data). Penbend downloads only the [images](docs/previews.md#images-from-other-websites) that your project names.

## Your data

Designs are JSON files in `~/Penbend`, or in the folder that you choose with `--files`. They can contain parts of your source code, so check them before you share them. The editor works offline after installation. It contacts Google only when you preview or use a Google font.

The local server accepts connections only from your own computer. Do not put it behind a tunnel or a shared proxy. See [Security](SECURITY.md) for the details and for reporting a problem.

## Documentation

- [Using Penbend](docs/guide.md): files, projects, layers, React, fonts and the MCP server for agents
- [Editing in detail](docs/editing.md): every way to select, draw, change a component, review and recover
- [Previews](docs/previews.md): your app around a component, sample data and conflicts
- [Architecture](docs/architecture.md): source layout and embedding the editor
- [Contributing](CONTRIBUTING.md): development, tests and coding standards

## Contributing

Bug reports, ideas and code are welcome. Start with [Contributing](CONTRIBUTING.md). Before we merge your first change, you sign a short [contributor agreement](CLA.md) once.

## License

Copyright © 2026 Temperate B.V. Penbend is a product of Temperate B.V.

Penbend is available under the [GNU Affero General Public License, version 3 only](LICENSE). Third-party parts keep [their own licenses](THIRD_PARTY.md).
