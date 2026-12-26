import assert from 'node:assert/strict';
import test from 'node:test';

import {
    findComponents,
    groupComponents,
    type ListedComponent,
} from '../src/core/componentList.ts';

function named(paths: string[], term = ''): ListedComponent[] {
    return findComponents(
        paths.map((path) => ({ path, name: path.split('/').at(-1)! })),
        term,
    );
}

const button = 'shop/system/Components/Button/Button.vue';
const panel = 'shop/ts/panel/Components/Button/components/Button.vue';

test('the search looks at the name and the path of a component, and at nothing else', () => {
    const entry = { path: 'shop/panel/Form.vue', name: 'Form.vue', uses: ['Button'] };
    assert.deepEqual(findComponents([entry], 'button'), []);
    assert.equal(findComponents([entry], ' PANEL ').length, 1);
});

test('the best match comes first', () => {
    const paths = [
        'shop/panel/Button/Icon.vue',
        'shop/panel/SplitButton.vue',
        'shop/panel/ButtonIcon.vue',
        'shop/panel/ButtonGroup.vue',
        button,
    ];
    assert.deepEqual(
        named(paths, 'button').map(({ label }) => label),
        ['Button', 'ButtonGroup', 'ButtonIcon', 'SplitButton', 'Icon'],
    );
    // Without a search, the list keeps its order.
    assert.equal(named(paths)[0].label, 'Icon');
});

test('components with the same name show where they are different', () => {
    assert.deepEqual(
        named([button, panel, 'shop/panel/Card.vue']).map(({ label, folder }) => [label, folder]),
        [
            ['Button', 'system'],
            ['Button', 'ts/panel'],
            ['Card', undefined],
        ],
    );
    assert.deepEqual(
        named(['a/x/one/Row.vue', 'a/x/two/Row.vue', 'a/y/one/Row.vue']).map(
            ({ folder }) => folder,
        ),
        ['x/one', 'x/two', 'y/one'],
    );
    // The folder does not depend on what a search leaves out.
    assert.equal(named([button, panel], 'panel')[0].folder, 'ts/panel');
});

test('an index file has the name of its folder', () => {
    assert.equal(named(['shop/panel/Dialog/Index.vue'])[0].label, 'Dialog / Index');
});

function grouped(paths: string[]): string[] {
    return groupComponents(named(paths)).map(({ label, parts }) =>
        [label, ...parts.map((part) => part.label)].join(' > '),
    );
}

test('a component keeps the other files of its own folder as its parts', () => {
    assert.deepEqual(
        grouped([
            'shop/system/Card/CardFooter.vue',
            'shop/system/Card/Card.vue',
            'shop/system/Card/CardTitle.vue',
            'shop/panel/Select/components/Option.vue',
            'shop/panel/Select/components/Select.vue',
            'shop/ui/dropdown-menu/DropdownMenu.vue',
            'shop/ui/dropdown-menu/DropdownMenuItem.vue',
            'shop/ui/Tabs/index.vue',
            'shop/ui/Tabs/Tab.vue',
        ]),
        [
            'Card > CardFooter > CardTitle',
            'Select > Option',
            'DropdownMenu > DropdownMenuItem',
            'Tabs / index > Tab',
        ],
    );
});

test('a folder without a component of its own name keeps each file in the list', () => {
    assert.deepEqual(
        grouped([
            'shop/src/app/App.vue',
            'shop/src/app/components/Button.vue',
            'shop/src/app/components/Input.vue',
            'shop/src/app/components/Input/Hint.vue',
        ]),
        ['App', 'Button', 'Input', 'Hint'],
    );
});
