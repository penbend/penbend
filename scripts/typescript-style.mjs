// ESLint's built-in statement padding skips type declarations and exported functions.
const separateDeclarations = {
    meta: {
        type: 'layout',
        fixable: 'whitespace',
        schema: [],
        messages: { separate: 'Separate declarations with a blank line.' },
    },
    create(context) {
        const declarations = new Set([
            'FunctionDeclaration',
            'ClassDeclaration',
            'TSInterfaceDeclaration',
            'TSTypeAliasDeclaration',
        ]);

        function isDeclaration(statement) {
            return declarations.has(statement.declaration?.type ?? statement.type);
        }

        function check({ body }) {
            for (let index = 1; index < body.length; index++) {
                const previous = body[index - 1];
                const current = body[index];

                if (!isDeclaration(previous) && !isDeclaration(current)) {
                    continue;
                }

                const comments = context.sourceCode.getCommentsBefore(current);
                const first = comments.find((comment) => comment.loc.start.line > previous.loc.end.line) ?? current;

                if (first.loc.start.line !== previous.loc.end.line + 1) {
                    continue;
                }

                context.report({
                    node: current,
                    messageId: 'separate',
                    fix: (fixer) => fixer.insertTextAfter(previous, '\n'),
                });
            }
        }

        return { Program: check, BlockStatement: check };
    },
};

// Shared by the editor and its development hosts. Each host supplies its own
// TypeScript and Vue parsers and keeps its existing product-specific rules.
export const readability = {
    files: ['**/*.{ts,vue}'],
    ignores: ['examples/**', 'samples/**'],
    plugins: {
        penbend: { rules: { 'separate-declarations': separateDeclarations } },
    },
    rules: {
        'penbend/separate-declarations': 'error',
        'func-style': ['error', 'declaration', { allowTypeAnnotation: true }],
        'curly': ['error', 'all'],
        'one-var': ['error', 'never'],
        'no-nested-ternary': 'error',
        'no-multi-assign': 'error',
        'space-unary-ops': ['error', { words: true, nonwords: false, overrides: { '!': true } }],
        'padding-line-between-statements': [
            'error',
            { blankLine: 'always', prev: '*', next: 'return' },
            { blankLine: 'always', prev: '*', next: ['function', 'class', 'if', 'switch', 'try', 'for', 'while'] },
            { blankLine: 'always', prev: ['block-like', 'function', 'class'], next: '*' },
            { blankLine: 'always', prev: 'import', next: '*' },
            { blankLine: 'any', prev: 'import', next: 'import' },
        ],
        '@typescript-eslint/consistent-type-definitions': ['error', 'interface'],
        '@typescript-eslint/explicit-function-return-type': ['error', {
            allowExpressions: true,
            allowTypedFunctionExpressions: true,
            allowHigherOrderFunctions: false,
        }],
    },
};
