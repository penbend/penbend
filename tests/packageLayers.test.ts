import assert from 'node:assert/strict';
import test from 'node:test';

import { patchEntry, type Site, targets } from '../src/frameworks/shared/nested.ts';
import { instrumentEntry } from '../src/frameworks/vue/instrument.ts';

const script = `<script setup>
import { Icon } from 'icons'
import { Link } from 'kit'
import Card from './Card.vue'
</script>`;

function layers(body: string): Site[] {
    return targets(
        instrumentEntry(script + '<template><main>' + body + '</main></template>').entry,
    );
}

// Each layer with its parent, such as `img in Link`.
function tree(body: string): string[] {
    const list = layers(body);
    const names = new Map(list.map((site) => [site.id, site.name]));

    return list.slice(1).map(({ name, selectionParent }) => {
        return name + ' in ' + names.get(selectionParent ?? '');
    });
}

function ids(body: string): string[] {
    return layers(body).map(({ id }) => id.split('_')[0]);
}

test('a component from a package shows itself and its contents', () => {
    assert.deepEqual(
        tree('<Link href="/"><div><Icon /></div><img src="a.png"><b>Home</b></Link><p>Text</p>'),
        ['Link in main', 'div in Link', 'Icon in div', 'img in Link', 'b in Link', 'p in main'],
    );
    const [, link, image] = layers('<Link href="/"><img src="a.png"></Link>');
    assert.equal(link.element?.origin, 'kit');
    assert.equal(image.slot, 'default');
    assert.deepEqual(tree('<Link><Link><Card><img src="a.png"></Card></Link></Link>'), [
        'Link in main',
        'Link in Link',
        'Card in Link',
        'img in Card',
    ]);
    // The provider of a scoped slot decides what is in it.
    assert.deepEqual(
        tree(
            '<Link><template #icon><i>1</i></template><template #x="{ a }"><b>{{ a }}</b></template></Link>',
        ),
        ['Link in main', 'i in Link'],
    );
});

test('a component without an import has a layer too', () => {
    assert.deepEqual(
        tree(
            '<RouterLink to="/"><img src="a.png"></RouterLink><router-view /><component :is="kind"><b>1</b></component>',
        ),
        ['RouterLink in main', 'img in RouterLink', 'router-view in main', 'b in main'],
    );
    assert.equal(layers('<RouterLink to="/" />')[1].element?.origin, undefined);
});

test('the components of Vue itself only show their contents', () => {
    for (const name of ['Transition', 'transition', 'KeepAlive', 'keep-alive', 'TransitionGroup']) {
        assert.deepEqual(tree(`<${name}><p>One</p></${name}>`), ['p in main'], name);
    }

    assert.deepEqual(tree('<Teleport to="body"><p>One</p></Teleport>'), ['p in main']);
    assert.deepEqual(
        tree('<Suspense><p>One</p><template #fallback><i>Wait</i></template></Suspense>'),
        ['p in main', 'i in main'],
    );
});

// A design keeps its changes by the ids of the layers.
test('the new layers do not change the ids of the others', () => {
    const inside = '<Link><p>1</p><Card><p>2</p></Card><Icon /></Link>';
    const known = '<Card><p>3</p><Icon /></Card><p>4</p>';
    assert.deepEqual(
        ids(inside + known).filter((id) => ! id.startsWith('inside')),
        ids(known),
    );
    assert.equal(ids(inside).filter((id) => id.startsWith('inside')).length, 5);
    const slot = '<Card><template v-if="open" #default><Link><i>5</i></Link></template></Card>';
    assert.deepEqual(
        ids(slot + inside).filter((id) => id.startsWith('inside')),
        ids(inside).filter((id) => id.startsWith('inside')),
    );
});

test('a text in a new layer does not change the place of another text', () => {
    const list = layers('First <Link>Second <b>Third</b></Link> Fourth');
    const [main, link, bold] = list;

    function values(site: Site): string[] | undefined {
        return site.texts?.map(({ key, places }) => key + ' ' + places[0].value.trim());
    }

    assert.deepEqual(values(main), ['$text First', '$text.3 Fourth']);
    assert.deepEqual(values(link), ['$text Second']);
    assert.deepEqual(values(bold), ['$text Third']);
});

test('a change inside a package component changes only its own tag', () => {
    const source = script + '<template><main><Link><img src="a.png"></Link></main></template>';
    const { entry, code } = instrumentEntry(source);
    const image = targets(entry).at(-1)!;
    assert.equal(
        patchEntry(entry, { [image.id]: { width: '40px' } }).code,
        source.replace('<img src="a.png"', '<img src="a.png" style="width: 40px;"'),
    );
    assert.equal(code.match(/ref="/g)?.length, 3);
});

test('a slot with a condition shows its contents too', () => {
    const slot = '<template v-if="open" #actions><i>1</i></template>';
    assert.deepEqual(tree(`<Card>${slot}<p>2</p></Card>`), [
        'Card in main',
        'i in Card',
        'p in Card',
    ]);
    assert.deepEqual(ids(`<Card>${slot}<p>2</p></Card>`), ['e0', 'c0', 'conditional0', 'se0']);
});
