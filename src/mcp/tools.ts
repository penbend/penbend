// Public tool definitions double as validation rules. Named operations keep
// the underlying canvas vocabulary (x, y, w, h, parent, responsive, etc.).
interface Rule {
    type: string;
    description?: string;
    enum?: string[];
    properties?: Record<string, Rule>;
    additionalProperties?: boolean;
    required?: string[];
    items?: Rule;
    minimum?: number;
    maximum?: number;
    maxLength?: number;
    minLength?: number;
    minItems?: number;
    maxItems?: number;
}

type Fields = Record<string, Rule>;

function stringRule(maxLength = 100, minLength = 1): Rule {
    return {
        type: 'string',
        minLength,
        maxLength,
    };
}

function choice(...values: string[]): Rule {
    return { type: 'string', enum: values };
}

function numberRule(minimum = 0, maximum = 10000): Rule {
    return { type: 'number', minimum, maximum };
}

function integerRule(minimum = 0, maximum = 10000): Rule {
    return { type: 'integer', minimum, maximum };
}

function list(items: Rule, maxItems = 100): Rule {
    return {
        type: 'array',
        items,
        minItems: 1,
        maxItems,
    };
}

function objectRule(properties: Fields, required: string[] = []): Rule {
    return {
        type: 'object',
        properties,
        required,
        additionalProperties: false,
    };
}

const booleanRule: Rule = { type: 'boolean' };
const map: Rule = { type: 'object' };
const id = stringRule(128);
const name = stringRule();
const text = stringRule(10000, 0);
const canvas = stringRule(40);
const parent = { ...id, description: 'Parent ID. Use root for the canvas.' };
const version = {
    ...integerRule(1, Number.MAX_SAFE_INTEGER),
    description: 'Current revision returned by get_basic_info or the preceding edit.',
};
const coordinate = numberRule(-100000, 100000);
const size = numberRule(1);
const rect = { x: coordinate, y: coordinate, w: size, h: size };
const font = {
    size: numberRule(1, 1024),
    weight: integerRule(1, 1000),
    font: stringRule(120),
    align: choice('left', 'center', 'right'),
    italic: booleanRule,
    decoration: choice('none', 'underline', 'line-through'),
    lineHeight: numberRule(1, 2048),
    spacing: numberRule(-100, 100),
};
const layout = {
    layout: choice('free', 'row', 'column', 'grid'),
    gap: numberRule(),
    padding: numberRule(),
    rowGap: numberRule(),
    wrap: booleanRule,
    columns: integerRule(1, 100),
    rows: integerRule(1, 100),
    items: choice('flex-start', 'center', 'flex-end', 'stretch'),
    justify: choice(
        'flex-start',
        'center',
        'flex-end',
        'space-between',
        'space-around',
        'space-evenly',
    ),
};
const sizing = choice('fixed', 'fill', 'hug');
const paint = {
    fill: { ...stringRule(), description: 'Hex color or var(--token)' },
    border: stringRule(),
    stroke: numberRule(),
    radius: numberRule(),
    opacity: numberRule(0, 100),
};
const appearance = { ...rect, ...paint, ...font, ...layout, widthMode: sizing, heightMode: sizing };
const position = { parent, ...rect };
const breakpoint = choice('tablet', 'mobile');
const effects = {
    alt: { ...stringRule(2000, 0), description: 'Alt text of an image. Empty when decorative.' },
    styles: {
        ...map,
        description:
            'CSS that has no field: box-shadow, filter, mix-blend-mode, background-image (a gradient), border-width per side, border-style, outline-*, object-fit, object-position and scale. The initial value, such as none, removes one.',
    },
};
const layer = { name, text, ...appearance, ...effects };
const kind = choice('frame', 'rect', 'text', 'circle');
const token = stringRule(80);
const path = {
    ...stringRule(512),
    description: 'Exact path from list_project_entries, including the project name.',
};

const component = {
    ...stringRule(100),
    description:
        'Name of a component from list_project_entries, for a file that exports more of them. Without it, the main one.',
};
const app = {
    ...stringRule(100),
    description: 'Name of an app from list_project_entries, if the project has more of them.',
};
const project = {
    ...stringRule(100),
    description:
        'Name of a connected project from list_project_entries. Without it, the project that the person has open.',
};
const props = {
    values: { ...map, description: 'Map of plain prop names to string, boolean or number values.' },
};

// A host tool needs something outside the design, so each host has its own.
export type Mode = 'read' | 'edit' | 'project' | 'projectEdit' | 'render' | 'host';

export interface Tool {
    name: string;
    description: string;
    inputSchema: Rule;
    mode: Mode;
    annotations: { readOnlyHint: boolean; destructiveHint: boolean; openWorldHint: boolean };
}

export const registry: Tool[] = [];

function tool(
    mode: Mode,
    toolName: string,
    description: string,
    fields: Fields = {},
    required: string[] = [],
    destructive = false,
): void {
    const write = mode === 'edit' || mode === 'projectEdit';
    const inputSchema = objectRule(
        write ? { version, ...fields } : fields,
        write ? ['version', ...required] : required,
    );
    registry.push({
        name: toolName,
        description,
        inputSchema,
        mode,
        annotations: {
            readOnlyHint: ! write,
            destructiveHint: destructive,
            openWorldHint: false,
        },
    });
}

function read(name: string, description: string, extra: Fields = {}, request: string[] = []): void {
    tool('read', name, description, { canvas, ...extra }, ['canvas', ...request]);
}

function edit(
    name: string,
    description: string,
    extra: Fields = {},
    request: string[] = [],
    destructive = false,
): void {
    tool('edit', name, description, { canvas, ...extra }, ['canvas', ...request], destructive);
}

function update(
    name: string,
    description: string,
    extra: Fields = {},
    request: string[] = [],
    destructive = false,
): void {
    edit(name, description, { id, ...extra }, ['id', ...request], destructive);
}

tool(
    'read',
    'get_basic_info',
    'Start here. Without file, it describes the design that the person has open, or the only design of this server. Get the file, version, canvas IDs, layer totals, bounds and connection state. Pass the returned file to every other tool, also when the person opens another design.',
);
tool(
    'host',
    'list_designs',
    'List the designs that this server can open, and the one that the person has open. Use it when the person names a design.',
);
tool(
    'host',
    'set_agent_focus',
    'Show the person which layer you work on. The editor already shows each layer that you change.',
    { canvas, id },
    ['canvas', 'id'],
);
tool(
    'host',
    'finish_working',
    'Tell the person that you are ready. Call this after your last edit.',
);
tool(
    'read',
    'read_file',
    'Return the entire draft document, including all canvases. Prefer targeted reads for large files.',
);
read(
    'get_tree_summary',
    'Compact nested layer hierarchy. Optionally start at one layer and limit depth.',
    { id, depth: integerRule(0, 30) },
);
read(
    'get_layer',
    'Read one complete layer including source, props, slot overrides and responsive values.',
    { id },
    ['id'],
);
read('get_children', 'List direct children in layer order. Omit parent for roots.', { parent });
read(
    'find_layers',
    'Filter by name or text, layer kind, or token. All supplied filters must match.',
    {
        query: stringRule(256),
        kind: choice('frame', 'rect', 'text', 'circle', 'image', 'card', 'vue'),
        token,
    },
);
read(
    'get_layer_styles',
    'Read editor CSS rules and variables at a breakpoint. Use get_computed_styles for actual rendered pixels.',
    { id, breakpoint },
    ['id'],
);
read('get_tokens', 'Read canvas colors, metrics, and Vite token overrides.');
read('find_token_usage', 'Find layers linked to a local color or metric.', { token }, ['token']);
read('list_instances', 'List component instances, their sources, props and slot overrides.');
read(
    'get_slot_contents',
    'Inspect slot text and child layers on a Vue or React instance.',
    { id },
    ['id'],
);
read(
    'export_vue',
    'Generate Vue source for the canvas or a frame. Leaves project files unchanged.',
    {
        id,
    },
);
read(
    'export_react',
    'Generate TSX or JSX for the canvas or a frame. Leaves project files unchanged.',
    {
        id,
        format: choice('tsx', 'jsx'),
    },
);
tool(
    'render',
    'get_screenshot',
    'Render the saved canvas or one visible layer as a PNG in Chromium. Local component previews require project access.',
    { canvas, id, scale: integerRule(1, 2) },
    ['canvas'],
);
tool(
    'render',
    'get_computed_styles',
    'Get measured bounds and computed CSS from the saved canvas rendered in Chromium.',
    { canvas, ids: list(id, 40) },
    ['canvas', 'ids'],
);
tool('edit', 'create_canvas', 'Add an empty canvas to this file.', { name: stringRule(60) }, [
    'name',
]);
edit('rename_canvas', 'Rename one canvas.', { name: stringRule(60) }, ['name']);
edit(
    'duplicate_canvas',
    'Duplicate all layers and tokens into a new canvas.',
    { name: stringRule(60) },
    ['name'],
);
edit('add_layer', 'Add a native layer. Geometry is in parent pixels.', { kind, parent, ...layer }, [
    'kind',
]);
update(
    'edit_layer',
    'Edit a layer using native layout, paint, geometry or typography fields.',
    layer,
);
update('set_text_content', 'Replace a text layer’s content.', { text }, ['text']);
edit(
    'update_styles',
    'Apply the same style to multiple layers in one edit.',
    { ids: list(id), style: objectRule({ ...appearance, ...effects }) },
    ['ids', 'style'],
);
update('set_layout', 'Set frame layout, alignment, gap, padding or grid tracks.', layout);
update(
    'set_breakpoint',
    'Override styles at one responsive breakpoint.',
    { breakpoint, style: objectRule(appearance) },
    ['breakpoint', 'style'],
);
update('clear_breakpoint', 'Remove one breakpoint override.', { breakpoint }, ['breakpoint'], true);
update('duplicate_layer', 'Duplicate this layer and its entire subtree.', {
    dx: coordinate,
    dy: coordinate,
});
update(
    'delete_layer',
    'Remove this layer and its descendants. Prefer saving a version first.',
    {},
    [],
    true,
);
update(
    'move_layer',
    'Reparent or reorder a layer. Omit before to append.',
    { parent, before: id },
    ['parent'],
);
update('set_visibility', 'Hide or show a layer.', { hidden: booleanRule }, ['hidden']);
update('set_locked', 'Lock or unlock a layer.', { locked: booleanRule }, ['locked']);
edit(
    'set_color_token',
    'Create or update a named color token using a hex color.',
    { token, value: stringRule(9) },
    ['token', 'value'],
);
edit(
    'set_metric_token',
    'Set a numeric token with space-, radius-, text- or leading- prefix.',
    { token, value: numberRule(0, 9999) },
    ['token', 'value'],
);
update(
    'bind_token',
    'Link paint or spacing and type metrics to an existing token.',
    { token, property: choice('fill', 'border', 'size', 'gap', 'radius', 'padding', 'lineHeight') },
    ['token', 'property'],
);
edit('delete_token', 'Delete a local token only if unused.', { token }, ['token'], true);
update(
    'set_instance_props',
    'Merge primitive Vue or React prop overrides into this instance and linked views.',
    props,
    ['values'],
);
update(
    'reset_instance_props',
    'Reset a list of prop overrides.',
    { keys: list(stringRule()) },
    ['keys'],
    true,
);
update(
    'set_slot_text',
    'Set one plain text slot override, such as default.',
    { slot: stringRule(80), text },
    ['slot', 'text'],
);
update(
    'move_into_slot',
    'Move a layer into a Vue slot or the default slot for React children.',
    { owner: id, slot: stringRule(80), beforeText: booleanRule },
    ['owner', 'slot'],
);
update(
    'set_viewport',
    'Set a root preview width in pixels or show desktop, tablet and mobile together.',
    { width: integerRule(8, 9999), all: booleanRule },
);
tool(
    'project',
    'list_project_entries',
    'List indexed Vue and React components and stylesheets of a connected project, its apps if it has more than one, and the names of the other projects.',
    { kind: choice('component', 'css'), query: stringRule(100), project },
);
tool(
    'project',
    'get_project_tokens',
    'Read declared CSS variables and their source locations in a connected project.',
    { project },
);
tool(
    'project',
    'inspect_component',
    'Inspect declared primitive props, static slots and component dependencies.',
    { path, component },
    ['path'],
);
tool('project', 'get_project_source', 'Read one indexed Vue, JSX, TSX or CSS file.', { path }, [
    'path',
]);
tool(
    'projectEdit',
    'set_project_token',
    'Override a unique project stylesheet variable on this canvas only. Use its full --name and a hex color or compatible literal. Omit value to reset.',
    { canvas, token: stringRule(150), value: stringRule(240), app, project },
    ['canvas', 'token'],
);
tool(
    'projectEdit',
    'insert_component',
    'Insert a connected Vue or React component or page by indexed path. A page uses its own app. Name the app for a shared component. A component without contents of its own starts with its name as the text of its default slot.',
    { canvas, path, component, app, ...position, ...props },
    ['canvas', 'path'],
);
edit(
    'write_html',
    'Insert an HTML fragment as native layers. Style it with inline CSS only: flex, grid with equal columns, gap, padding, width and height (px, rem, 100%, fit-content), min and max sizes, background, gradient, border per side, border-radius, box-shadow, filter, opacity and text styles. button, a and label become real elements. Every text starts at 16px and weight 400, also a heading. A text without a size follows its content or its parent. There are no margins, class names, scripts, links or image addresses. The result lists under "changed" what was left out or became something else.',
    { html: stringRule(50000), parent, x: coordinate, y: coordinate },
    ['html'],
);
edit(
    'apply_batch',
    'Atomically run up to 50 layer, layout, instance and token edits on one canvas. Each item has tool and args. Omit canvas and version inside args. Refer to a prior result ID with $0, $1, etc.',
    { operations: list(objectRule({ tool: stringRule(), args: map }, ['tool', 'args']), 50) },
    ['operations'],
    true,
);

const file = {
    ...stringRule(1000),
    description: 'The design, as get_basic_info or list_designs returns it.',
};

// Each tool works in one design. A server for one design knows which one, so an agent can leave it out.
export function withFile(tool: Tool, hasMore: boolean): Tool {
    if (tool.name === 'list_designs') {
        return tool;
    }

    const { properties, required = [], ...rule } = tool.inputSchema;
    const needsFile = hasMore && tool.name !== 'get_basic_info';

    return {
        ...tool,
        inputSchema: {
            ...rule,
            properties: { file, ...properties },
            required: needsFile ? ['file', ...required] : required,
        },
    };
}

export function validate(rule: Rule, value: unknown, path = 'arguments'): void {
    function invalid(): never {
        throw new Error('Invalid ' + path + '. Check the tool schema.');
    }

    if (rule.type === 'object') {
        if (! value || typeof value !== 'object' || Array.isArray(value)) {
            invalid();
        }

        const data = value as Record<string, unknown>;

        for (const currentKey of rule.required ?? []) {
            if (! Object.hasOwn(data, currentKey)) {
                throw new Error('Missing ' + path + '.' + currentKey);
            }
        }

        for (const [key, item] of Object.entries(data)) {
            if (['constructor', '__proto__', 'prototype'].includes(key)) {
                invalid();
            }

            if (rule.properties) {
                if (! Object.hasOwn(rule.properties, key)) {
                    throw new Error('Unknown field ' + path + '.' + key);
                }

                validate(rule.properties[key], item, path + '.' + key);
            }
        }
    } else if (rule.type === 'array') {
        if (
            ! Array.isArray(value) ||
            value.length < rule.minItems! ||
            value.length > rule.maxItems!
        ) {
            return invalid();
        }

        value.forEach((value, index) => validate(rule.items!, value, path + '[' + index + ']'));
    } else if (rule.type === 'number' || rule.type === 'integer') {
        if (
            typeof value !== 'number' ||
            ! Number.isFinite(value) ||
            value < rule.minimum! ||
            value > rule.maximum! ||
            (rule.type === 'integer' && ! Number.isInteger(value))
        ) {
            invalid();
        }
    } else if (rule.type === 'string') {
        if (
            typeof value !== 'string' ||
            value.length < (rule.minLength ?? 0) ||
            value.length > (rule.maxLength ?? Infinity) ||
            (rule.enum && ! rule.enum.includes(value))
        ) {
            invalid();
        }
    } else if (typeof value !== rule.type) {
        invalid();
    }
}
