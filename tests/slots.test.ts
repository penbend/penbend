import assert from 'node:assert/strict';
import { test } from 'node:test';

import { componentName, startSource } from '../src/core/instanceChanges.ts';
import { instrumentReact } from '../src/frameworks/react/instrument.ts';
import { patchEntry } from '../src/frameworks/shared/nested.ts';
import { markupText } from '../src/frameworks/shared/texts.ts';
import { restructure } from '../src/frameworks/shared/transform.ts';
import { instrumentEntry } from '../src/frameworks/vue/instrument.ts';

const scope = `<script setup>
import Track from './Track.vue'
import Card from './Card.vue'
</script>
<template>
 <main>
  <Track>
    <template #heading><h2>Closing session</h2></template>
    <p>Details</p>
    <Card title="First" />
  </Track>
  <Card title="Last" />
  <footer>End</footer>
 </main>
</template>`;
test('simple named and default slots map to the supplying page and preserve other source ids', () => {
    const { entry } = instrumentEntry(scope);
    const heading = entry.elements.find((site) => site.name === 'h2')!;
    assert.equal(heading.slot, 'heading');
    assert.equal(heading.tree, undefined);
    assert.equal(entry.elements.find((site) => site.name === 'p')?.slot, 'default');
    assert.equal(entry.sites[1].slot, 'default');
    assert.match(entry.sites[2].id, /^c1_/);
    assert.match(entry.elements.at(-1)!.id, /^e1_/);
    assert.equal(
        patchEntry(entry, { [heading.id]: { $text: 'Talks & Q&A' } }).code,
        scope.replace('Closing session', 'Talks &amp; Q&amp;A'),
    );
    const copy = restructure(scope, [{ kind: 'duplicate', id: entry.sites[0].id }]);
    assert.equal(copy.entry.elements.filter((site) => site.slot === 'heading').length, 2);
});
test('scoped, repeated, and dynamic slots stay outside editable targets', () => {
    const { entry } =
        instrumentEntry(`<script setup>import Track from './Track.vue'</script><template>
 <Track><template #header="{user}"><h2>{{user}}</h2></template>
 <template #[dynamic]><p>Unknown</p></template>
 <template #body><div v-for="i in list"><strong>Repeat</strong></div></template></Track>
 <Track v-slot="scope"><span>{{scope.name}}</span></Track>
 </template>`);
    assert.equal(entry.elements.length, 0);
});

test('plain default slot text stays separate from component props and bindings', () => {
    const source = `<script setup>import Button from './Button.vue'</script>
<template><Button variant="primary">  Send &amp; save  </Button><Button>{{ label }}</Button></template>`;
    const { entry, code } = instrumentEntry(source);
    const [plain, bound] = entry.sites;
    assert.equal(markupText(plain)?.value, 'Send & save');
    assert.match(code, /\$canvasText\(/);
    const patch = patchEntry(entry, {
        [plain.id]: { variant: 'outline', $text: 'New <label> {{x}}' },
    });
    assert.equal(
        patch.code,
        source
            .replace('primary', 'outline')
            .replace('Send &amp; save', 'New &lt;label&gt; &#123;&#123;x&#125;&#125;'),
    );
    assert.throws(
        () => patchEntry(entry, { [bound.id]: { $text: 'Never' } }),
        /Unsupported text edit/,
    );
    assert.throws(() => patchEntry(entry, { [plain.id]: { $text: ' ' } }), /Unsupported text edit/);
});

test('standalone slot fields include static names and text fallbacks and skip scoped or dynamic outlets', () => {
    const source =
        '<template><main><slot>Go &amp; save</slot><slot name="badge"/><slot :name="name"/><slot name="item" :value="item" /><slot name="constructor" /></main></template>';
    const { entry } = instrumentEntry(source);
    assert.deepEqual(entry.slots, { default: 'Go & save', badge: '' });
    assert.equal(entry.source, source);
});
test('page slot edits and component props patch their original ranges together', () => {
    const source =
        '<script setup>import Button from "./Button.vue";import Icon from "./Icon.vue"</script><template><main><Button><template #icon>Star</template><template #default><Icon label="Old" />Send</template></Button></main></template>';
    const { entry } = instrumentEntry(source);
    const [button, icon] = entry.sites;
    assert.equal(markupText(button, '$slot-icon')?.value, 'Star');
    assert.equal(markupText(button)?.value, 'Send');
    assert.equal(
        patchEntry(entry, {
            [button.id]: { $text: 'Save & close', '$slot-icon': 'Moon' },
            [icon.id]: { label: 'New' },
        }).code,
        source.replace('Star', 'Moon').replace('Old', 'New').replace('Send', 'Save &amp; close'),
    );
    assert.throws(() => patchEntry(entry, { [button.id]: { '$slot-other': 'Other' } }));
});

test('a component without contents of its own starts with its name', () => {
    function start(template: string): Record<string, string> | undefined {
        const { entry } = instrumentEntry('<template>' + template + '</template>');

        return startSource({ path: 'shop/ui/Button.vue' }, entry).slots;
    }

    assert.deepEqual(start('<button><slot /></button>'), { default: 'Button' });
    assert.deepEqual(start('<label><slot name="hint" /><slot /></label>'), { default: 'Button' });
    // The component already has something to show in that place.
    assert.equal(start('<button><slot>Save</slot></button>'), undefined);
    assert.equal(start('<button><slot><i class="icon" /></slot></button>'), undefined);
    assert.equal(start('<button><slot name="icon" /></button>'), undefined);
    assert.equal(start('<input>'), undefined);

    const { entry } = instrumentReact(
        'export function Button({ children }) { return <button>{children}</button> }',
    );
    const react = { path: 'shop/ui/button.tsx', exportName: 'Button' };
    assert.deepEqual(startSource(react, entry).slots, { default: 'Button' });
    assert.equal(componentName({ path: 'shop/Card/index.vue' }), 'Card');
    assert.equal(componentName({ path: 'shop/Card.jsx', exportName: 'default' }), 'Card');
});

test('a component in the code of another one also starts with its name', () => {
    const source = `<script setup>import Card from './Card.vue'</script>
<template><main><Card /></main></template>`;
    const { entry } = instrumentEntry(source);
    const step = { kind: 'component', id: entry.sites[0].id, path: 'Card.vue' } as const;
    const imports = {
        names: new Map([['Card.vue', 'Card']]),
        images: new Map<string, string>(),
        sync: (code: string) => code,
    };
    const after = { ...step, placement: 'after', text: 'Card' } as const;
    assert.match(
        restructure(source, [after], undefined, imports).entry.source,
        /<Card \/><Card>Card<\/Card>/,
    );
    const markup = { ...after, text: '<b>{{ x }}</b>' };
    assert.doesNotMatch(restructure(source, [markup], undefined, imports).entry.source, /<b>|\{\{/);
});
