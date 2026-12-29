import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { guardCode } from '../src/frameworks/shared/guards.ts';

type Preview = Record<string, unknown> & { $canvasMissing?: { allow: () => void } };

const runtime = readFileSync('src/frameworks/shared/missing.js', 'utf8');

// Run a function body the way that a preview does, before or after a component failed.
async function run(code: string, allowed: boolean): Promise<unknown> {
    const { parseAst } = await import('vite');
    const source = `async function example(given, missing) {\n${code}\n}`;
    const window: Preview = {};
    new Function('window', runtime)(window);

    if (allowed) {
        window.$canvasMissing!.allow();
    }

    const text = guardCode(source, parseAst(source).body) ?? source;

    return new Function('window', text + '\nreturn example')(window)(
        {
            name: 'Sam',
            add: (a: number, b: number) => a + b,
            list: [1, 2],
            fail: () => {
                throw new Error('No app');
            },
            load: () => Promise.reject(new Error('No server')),
        },
        undefined,
    );
}

const works: [string, unknown][] = [
    ['return given.name.length + given.add(1, 2)', 6],
    ['const { name, other: { deep } = { deep: 4 } } = given; return name + deep', 'Sam4'],
    ['const [first, ...rest] = given.list; return [first, ...rest, ...given.list]', [1, 2, 1, 2]],
    ['let sum = 0; for (const item of given.list) sum += item; return sum', 3],
    ['return missing?.a.b.c(1).d ?? "none"', 'none'],
    ['return given?.list.map((item) => item * 2)[1]', 4],
    ['return new Map([["a", given.name]]).get("a")', 'Sam'],
    ['return await given.add(await Promise.resolve(1), 2)', 3],
    [
        'const total = 1\ngiven.name = "Kim"\ngiven.list[0]++\nreturn total + given.name + given.list',
        '1Kim2,2',
    ],
    ['if (given.none) given.none.x = 1\nelse given.x = 2\nreturn given.x', 2],
    ['return (0, given.add)(1, 2) + ((a) => a)(1)', 4],
    ['return `${given.name}` + (given.a || given.b ? 1 : 2) + ("name" in given)', 'Sam2true'],
    ['class Item { #size = 2; get size() { return this.#size } } return new Item().size', 2],
    ['try { missing.a.b } catch { return "own answer" }', 'own answer'],
    ['function pair({ a }, [b]) { return a + b } return pair({ a: 1 }, [2])', 3],
    ['return typeof undeclared', 'undefined'],
    ['return ((first, { a }, [b]) => a).length', 3],
    ['return `${null} ${0} ${false} ${given.name}`.length', 16],
    ['return String.raw`${given.name}\\n`', 'Sam\\n'],
    ['delete given.name; return Object.keys(given).length', 4],
];

test('a guarded function gives the same result', async () => {
    for (const [code, expected] of works) {
        assert.deepEqual(await run(code, false), expected, code);
        assert.deepEqual(await run(code, true), expected, code);
    }
});

const breaks: [string, unknown, RegExp][] = [
    ['return missing.user.name', undefined, /Cannot read properties of undefined/],
    ['return given.user.roles.includes("admin")', undefined, /Cannot read properties of undefined/],
    ['return missing.user ? 1 : 2', 2, /Cannot read properties of undefined/],
    ['const { user: { name } } = given; return name', undefined, /undefined|destructure/],
    ['const [{ a }] = []; return a', undefined, /undefined|destructure/],
    ['const { t } = given.fail(); return t("Save")', 'Save', /No app/],
    ['return given.$t("Save") + missing.t("Stop")', 'SaveStop', /\$t is not a function/],
    ['return [...missing, 1]', [1], /iterable|undefined/],
    ['for (const item of missing) return item; return 0', 0, /iterable|undefined/],
    ['return Object.keys(missing).length === 0', false, /undefined or null/],
    ['missing.a = 1; return 1', 1, /Cannot set properties of undefined/],
    ['return "a" in missing', false, /in|undefined/],
    ['return new missing.Client("x").send()', undefined, /undefined|constructor/],
    ['return new URL(missing).href', undefined, /Invalid URL/],
    ['const { data } = await given.load(); return data', undefined, /No server/],
    ['if (! missing) throw new Error("Use it inside Tabs"); return 1', 1, /inside Tabs/],
    ['if (! missing) throw (0, new Error("Use it inside Tabs"))\nreturn 1', 1, /inside Tabs/],
    // A loop can need its error to stop.
    [
        'const read = () => { while (true) { throw new Error("End") } }; return read()',
        undefined,
        /End/,
    ],
    ['return given?.user.name', undefined, /^$/],
    ['return given.list?.filter(missing.isGood)', undefined, /undefined/],
    ['function show({ a }) { return a } return show(missing)', undefined, /undefined|destructure/],
];

test('a text leaves out a value that is missing', async () => {
    const code = 'return `By ${given.author} on ${given.count * 2}.`';
    assert.equal(await run(code, false), 'By undefined on NaN.');
    assert.equal(await run(code, true), 'By  on .');
});

test('the name of a text becomes readable, and a text stays the same', async () => {
    const names = {
        'cart.empty_title': 'Empty title',
        'panel.account:billing:add-card': 'Add card',
        'shop/cart.addItem': 'Add item',
        'Save changes': 'Save changes',
        'Save.': 'Save.',
        Save: 'Save',
        'https://example.com/a': 'https://example.com/a',
        '10.5': '10.5',
    };

    for (const [name, text] of Object.entries(names)) {
        assert.equal(await run(`return given.$t(${JSON.stringify(name)})`, true), text);
    }
});

test('a guarded function does nothing with a value that is missing', async () => {
    for (const [code, expected, error] of breaks) {
        if (error.source !== '^$') {
            await assert.rejects(run(code, false), error, code);
        }

        assert.deepEqual(await run(code, true), expected, code);
    }
});

test('the functions of Penbend itself stay as they are', async () => {
    const { parseAst } = await import('vite');
    const code =
        'function Page() { const draft = window.useCanvasDraft("Page"); return window.$canvasNode("e0", draft) }';
    assert.equal(guardCode(code, parseAst(code).body), undefined);
});

test('a build leaves code outside a function and the values of the build alone', async () => {
    const { parseAst } = await import('vite');
    const code = [
        'import { h } from "vue"',
        'const sizes = tokens.sizes.map(Number)',
        'const show = () => h("p", import.meta.env.MODE, process.env.NODE_ENV)',
    ].join('\n');
    assert.equal(guardCode(code, parseAst(code).body), undefined);
    const react =
        'import { jsx as _jsx } from "react/jsx-runtime"; const Page = () => _jsx(Link, _jsx("b", {}))';
    assert.match(
        guardCode(react, parseAst(react).body)!,
        /_jsx\(window\.\$canvasType\(\(Link\),"Link"\), _jsx\("b", \{\}\)\)$/,
    );
});
