# Readable TypeScript

Write for the next person tracing a user action from the interface to a saved document. Give the decisions in that flow names, make the order of effects visible and keep the data contracts easy to find.

## A small example

The editor [finds alternative previews](../src/editor/review/explore.ts) by comparing the source of each top-level layer. A guard handles the case where there is nothing to compare.

```ts
export function alternatives(page: Page, layer: Layer): Layer[] {
    if (! layer.source) {
        return [];
    }

    const sourceKey = keyFor(layer.source);

    return forExport(page).nodes.filter((candidate) => {
        if (candidate.parent || ! candidate.source) {
            return false;
        }

        return keyFor(candidate.source) === sourceKey;
    });
}
```

The function name describes what the caller gets. The source key is computed once. The callback has one job, so it stays beside the filter.

## Naming and control flow

- Use names that explain a value's role. Prefer `originalLayer`, `destination` and `horizontalOffset` over abbreviations. Keep familiar coordinates like `x` and `y`, and preserve keys in public APIs and stored documents.
- Use named function declarations for operations, including local helpers. Give them explicit return types. Inline callbacks and functions with an existing contextual signature can rely on inference.
- Use an interface for a plain object contract. Use a type alias for a union, tuple, mapped type or intersection. Import existing contracts with `import type` when they are only used by TypeScript.
- Handle invalid cases early. Use braces on every branch and loop. Keep a ternary for a simple choice between two values. Use explicit branches when a decision has several outcomes.
- Put each declaration and assignment on its own line. Separate validation, calculation and mutation with blank lines. Name non-obvious constants and explain constraints in comments when the code alone cannot convey them.

## Organizing a change

Keep state and the operations that own it together. Extract a helper when it names a meaningful operation, especially when it can be tested independently. Keep a short calculation local if extracting it would force the reader to jump between files.

In Vue, use a component for an independently understandable part of the interface. Use a composable for a related set of reactive state, handlers and cleanup. For example, [canvas storage](../src/editor/canvas/useStorage.ts) owns persistence while [the viewport](../src/editor/canvas/useViewport.ts) owns pan and zoom. Pass only the dependencies a unit needs.

### Vue partials

Keep panel components and their behavior together in the [owning feature](architecture.md#finding-editor-code). Import reusable controls through the `controls` entry point inside the editor and `penbend/ui` in other packages.

When splitting a Vue component, keep each private partial in the same directory as the main component. Prefix its PascalCase filename with one underscore. Keep the import binding and template tag in PascalCase.

```text
review/
    NewFiles.vue
    _NewFilesSource.vue
    _NewFilesWidth.vue
```

For example, `NewFiles.vue` imports `NewFilesSource` from `./_NewFilesSource.vue` and uses `<NewFilesSource />`. Keep the partial's styles and presentation logic with it. The parent owns the workflow and passes data through props, events or `v-model`.

Use an ordinary PascalCase filename for a standalone component or a control shared across features. If another feature needs a partial, move the reusable part into the appropriate shared directory and remove the underscore. Composables keep their `useName.ts` naming.

### Project and document boundaries

Keep framework-specific parsing in its adapter. Keep stored keys, public exports, undo boundaries and the distinction between draft changes and source writes intact during refactors. Use disposable projects to test write paths.

## Formatting and checks

Use four spaces for TypeScript, including Vue script blocks, and two for Vue templates. Use single quotes, semicolons and trailing commas. Aim for 100 columns. Leave a space after logical negation, as in `! layer.source`.

Run from the repository root with Node 22, 24 or 26 after `npm ci`.

| Command | Purpose |
| --- | --- |
| `npm run format` | Apply Prettier to TypeScript and ESLint fixes to first-party TypeScript and Vue files. |
| `npm run format -- src/core/model.ts` | Format one file. |
| `npm run format:check` | Check formatting without writing. |
| `npm run check` | Run formatting, lint, lint rule tests, type checking, the build and unit tests. |

The default formatter skips example projects. It parses Vue script blocks separately so Prettier leaves template text, CSS and embedded examples alone. ESLint still checks Vue template conventions. Use the combined command so Prettier and ESLint agree on the final spacing.

Review the diff for naming, readability and behavior. For interaction changes, follow the [browser testing instructions](../CONTRIBUTING.md).
