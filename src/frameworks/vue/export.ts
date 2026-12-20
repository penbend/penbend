import { textStyle } from '../../core/appearance.ts';
import { encode } from '../../core/encode.ts';
import { applyMetrics, metricVars } from '../../core/metrics.ts';
import {
    atBreakpoint,
    bounds,
    type Breakpoint,
    children,
    copy,
    descendants,
    forExport,
    frameTag,
    type Layer,
    limits,
    node,
    type Page,
    photoUrl,
    type Point,
    queries,
    textTags,
    validSlotName,
} from '../../core/model.ts';
import { isReact } from '../adapter.ts';

export function variables(page: Page): { [x: string]: string } {
    return {
        ...Object.fromEntries(
            Object.entries(page.tokens).map(([name, value]) => ['--' + name, value]),
        ),
        ...metricVars(page),
    };
}

function px(pixels: number): string {
    return pixels + 'px';
}

export function styleFor(
    page: Page,
    layer: Layer,
    origin: Point = { x: 0, y: 0 },
): Record<string, string> {
    const parent = node(page, layer.parent);
    const flow = parent && parent.layout !== 'free';
    const style: Record<string, string> = {
        position: flow ? 'relative' : 'absolute',
        width: px(layer.w),
        height: px(layer.h),
        'box-sizing': 'border-box',
    };

    if (layer.widthMode === 'hug') {
        style.width = 'max-content';
    }

    if (layer.heightMode === 'hug') {
        style.height = 'max-content';
    }

    if (layer.widthMode === 'fill') {
        style.width = '100%';
    }

    if (layer.heightMode === 'fill') {
        style.height = '100%';
    }

    if (parent?.source && layer.slotName) {
        style.position = 'relative';
        style.display = 'inline-block';
        style['vertical-align'] = 'middle';
        style.flex = 'none';
    } else if (flow && parent.layout === 'grid') {
        style['grid-column'] = 'span ' + Math.min(parent.columns ?? 2, layer.columnSpan ?? 1);
        style['grid-row'] = 'span ' + (layer.rowSpan ?? 1);

        // Fill needs a content contribution when the track itself is sized by its children.
        if (layer.widthMode === 'fill') {
            style['min-width'] = parent.widthMode === 'hug' ? px(layer.w) : '0';
        }

        if (layer.heightMode === 'fill') {
            style['min-height'] = parent.heightMode === 'hug' || ! parent.rows ? px(layer.h) : '0';
        }
    } else if (flow) {
        const row = parent.layout === 'row';
        const fill = (row ? layer.widthMode : layer.heightMode) === 'fill';
        style.flex = fill ? '1 1 0%' : 'none';

        // A hugging container needs a size contribution even from children
        // filling the available space. Keep the child's last definite extent.
        if (fill) {
            style[row ? 'min-width' : 'min-height'] =
                (row ? parent.widthMode : parent.heightMode) === 'hug'
                    ? px(row ? layer.w : layer.h)
                    : '0';
        }

        if (
            (row ? layer.heightMode : layer.widthMode) === 'fill' &&
            (row ? parent.heightMode : parent.widthMode) === 'hug'
        ) {
            style[row ? 'min-height' : 'min-width'] = px(row ? layer.h : layer.w);
        }

        if (
            (row ? layer.heightMode : layer.widthMode) === 'fill' ||
            (parent.items === 'stretch' && ! (row ? layer.heightMode : layer.widthMode))
        ) {
            // Stretch aligns a capped item to the start in flexbox. When Fill
            // has a maximum, preserve the parent's chosen cross-axis alignment.
            if (
                (row ? layer.maxHeight : layer.maxWidth) == null ||
                (row ? layer.heightMode : layer.widthMode) !== 'fill'
            ) {
                style['align-self'] = 'stretch';
                style[row ? 'height' : 'width'] = 'auto';
            }
        }
    } else {
        style.left = px(layer.x - (parent ? 0 : origin.x));
        style.top = px(layer.y - (parent ? 0 : origin.y));
    }

    for (const key of limits) {
        const value = layer[key];

        if (value != null) {
            style[key.replace(/[WH]/, (character) => '-' + character.toLowerCase())] = px(value);
        }
    }

    if (layer.opacity !== 100) {
        style.opacity = String(layer.opacity / 100);
    }

    if (layer.stroke) {
        style['box-shadow'] = 'inset 0 0 0 ' + px(layer.stroke) + ' ' + layer.border;
    }

    if (layer.kind === 'circle') {
        style['border-radius'] = '50%';
    } else if (layer.corners) {
        style['border-radius'] = layer.corners.map(px).join(' ');
    } else if (layer.radius) {
        style['border-radius'] = px(layer.radius);
    }

    if (layer.kind === 'frame' && layer.layout !== 'free') {
        if (layer.layout === 'grid') {
            style.display = 'grid';

            function tracks(count: number): string {
                return 'repeat(' + count + ', minmax(0, 1fr))';
            }

            style['grid-template-columns'] = tracks(layer.columns ?? 2);

            if (layer.rows) {
                style['grid-template-rows'] = tracks(layer.rows);
            }
        } else {
            style.display = 'flex';
            style['flex-direction'] = layer.layout;

            if (layer.wrap) {
                style['flex-wrap'] = 'wrap';
                style['align-content'] = 'flex-start';
            }

            style['align-items'] = layer.items ?? 'flex-start';
            style['justify-content'] = layer.justify ?? 'flex-start';
        }

        style.padding = layer.insets?.map(px).join(' ') ?? px(layer.padding);
        style.gap =
            (layer.layout === 'grid' && layer.rowGap != null ? px(layer.rowGap) + ' ' : '') +
            px(layer.gap);
    }

    if (layer.kind === 'text') {
        Object.assign(style, {
            ...(layer.textTag ? { margin: '0' } : {}),
            color: layer.fill,
            ...textStyle(layer),
            'white-space': 'pre-wrap',
            'overflow-wrap': 'anywhere',
            overflow: 'hidden',
        });
    } else if (layer.kind === 'card') {
        style.color = 'var(--ink)';
        style['font'] = '14px Arial';
        style['--card-radius'] = px(layer.radius);
        style['--image-radius'] = px(layer.radius);
    } else if (layer.kind === 'vue') {
        style.overflow = 'hidden';

        if (layer.source?.vite) {
            Object.assign(style, page.viteTokens?.[layer.source.vite]);
        }
    } else if (layer.kind === 'image') {
        style.background = 'url(' + photoUrl(layer.photo) + ') center / cover';
    } else {
        style.background = layer.fill;
    }

    applyMetrics(page, layer, style);

    return style;
}

function attributes(values: Record<string, string>): string {
    return Object.entries(values)
        .map(([key, value]) => key + '="' + encode(value) + '"')
        .join(' ');
}

export function isolate(page: Page, id?: string): Page {
    const frame = node(page, id ?? null);

    if (! frame || frame.kind !== 'frame') {
        return page;
    }

    const root = { ...frame, parent: null, x: 0, y: 0 };

    if (frame.responsive) {
        root.responsive = copy(frame.responsive);

        for (const styles of Object.values(root.responsive ?? {})) {
            delete styles.x;
            delete styles.y;
        }
    }

    return { ...page, nodes: [root, ...descendants(page, frame.id)] };
}

export function textProps(page: Page, reserved: string[] = []): Map<string, string> {
    const result = new Map<string, string>();
    const used = new Set([
        ...reserved,
        'key',
        'ref',
        'class',
        'style',
        'is',
        'constructor',
        'prototype',
        'refFor',
        'refKey',
        'slot',
        'slotScope',
    ]);

    for (const layer of page.nodes.filter((currentLayer) => currentLayer.kind === 'text')) {
        const words = layer.name.match(/[a-zA-Z0-9]+/g) ?? [];
        const label = words
            .map((word, index) =>
                index
                    ? word[0].toUpperCase() + word.slice(1)
                    : word[0].toLowerCase() + word.slice(1),
            )
            .join('');
        const base = /^[a-z]/.test(label) && ! /^on[A-Z]/.test(label) ? label : 'text';
        let name = base;

        for (let currentIndex = 2; used.has(name); currentIndex++) {
            name = base + currentIndex;
        }

        used.add(name);
        result.set(layer.id, name);
    }

    return result;
}

export function exportPath(layer: Layer): string {
    const instance = layer.source;

    if (! instance) {
        return '';
    }

    if (! instance.structure && ! Object.keys(instance.nested ?? {}).length) {
        return instance.path;
    }

    return instance.path.replace(
        /\.(vue|[jt]sx)$/i,
        (_, ext) => 'Draft' + layer.id.replace(/^layer/, '') + '.' + ext,
    );
}

export function exportVue(
    page: Page,
    frameId?: string,
    projectImport?: (path: string) => string,
): string {
    page = forExport(page);
    const currentPage = isolate(page, frameId);

    if (currentPage.nodes.some((layer) => layer.source && isReact(layer.source.path))) {
        throw new Error('A React preview cannot be exported as a Vue component.');
    }

    const region = frameId && currentPage !== page ? currentPage.nodes[0] : bounds(currentPage);
    const props = currentPage === page ? new Map<string, string>() : textProps(currentPage);
    const fluidPage =
        ! projectImport &&
        currentPage !== page &&
        currentPage.nodes[0].tag === 'main' &&
        currentPage.nodes[0].widthMode === 'fill';
    // Prefix readable selectors to avoid collisions with project utility classes.
    const classes = new Map<string, string>();

    if (fluidPage) {
        const used = new Set<string>();

        for (const currentLayer of currentPage.nodes) {
            const base =
                'ui-' +
                (currentLayer.name
                    .toLowerCase()
                    .match(/[a-z0-9]+/g)
                    ?.join('-') || 'item');
            let name = base;

            for (let index = 2; used.has(name); index++) {
                name = base + '-' + index;
            }

            used.add(name);
            classes.set(currentLayer.id, name);
        }
    }

    function selector(id: string): string {
        return classes.get(id) ?? id;
    }

    const usesCard = currentPage.nodes.some((layer) => layer.kind === 'card');
    const linked = new Map<string, string>();

    for (const n of currentPage.nodes) {
        if (n.source && ! linked.has(exportPath(n))) {
            const name = n.source.path
                .split('/')
                .at(-1)!
                .slice(0, -4)
                .replace(/[^a-zA-Z0-9]/g, '');
            let alias = 'Project' + (name || 'View') + (linked.size + 1);

            if (fluidPage && /^[A-Z]/.test(name)) {
                const taken = new Set([
                    ...linked.values(),
                    'PlaceCard',
                    'Component',
                    'Teleport',
                    'KeepAlive',
                    'Suspense',
                    'Transition',
                    'TransitionGroup',
                ]);
                alias = name;

                for (let currentIndex = 2; taken.has(alias); currentIndex++) {
                    alias = name + currentIndex;
                }
            }

            linked.set(exportPath(n), alias);
        }
    }

    const lines: string[] = [];

    if (usesCard || props.size || linked.size) {
        lines.push('<script setup lang="ts">');

        for (const css of new Set(currentPage.nodes.map((layer) => layer.source?.stylesheet))) {
            if (css) {
                lines.push('import ' + JSON.stringify('./' + css).replaceAll('<', '\\u003c'));
            }
        }

        for (const [path, name] of linked) {
            const relative = projectImport
                ? projectImport(path)
                : './' + path.split('/').slice(1).join('/');
            lines.push(
                'import ' + name + ' from ' + JSON.stringify(relative).replaceAll('<', '\\u003c'),
            );
        }

        if (usesCard) {
            lines.push('import PlaceCard from \'./PlaceCard.vue\'', '');
        }

        if (props.size) {
            lines.push('const props = withDefaults(defineProps<{');

            for (const name of props.values()) {
                lines.push('  ' + name + '?: string');
            }

            lines.push('}>(), {');

            for (const [id, name] of props) {
                const literal = JSON.stringify(node(currentPage, id)!.text).replaceAll(
                    '<',
                    '\\u003c',
                );
                lines.push('  ' + name + ': ' + literal + ',');
            }

            lines.push('})');
        }

        lines.push('</script>', '');
    }

    const rules: string[] = [];

    function rule(name: string, styles: Record<string, string>): void {
        if (fluidPage && rules.at(-1) === '}') {
            rules.push('');
        }

        rules.push(
            '.' + selector(name) + ' {',
            ...Object.entries(styles).map(([key, value]) => '  ' + key + ': ' + value + ';'),
            '}',
        );
    }

    lines.push('<template>', '  <div class="page">');

    function wrapper(page: Page): { position: string; width: string; height: string } {
        const root = frameId ? node(page, frameId) : undefined;

        function size(mode?: string, pixels = 0): string {
            if (mode === 'fill') {
                return '100%';
            }

            if (mode === 'hug') {
                return 'max-content';
            }

            return px(pixels);
        }

        return {
            position: 'relative',
            width: size(root?.widthMode, root?.w ?? region.w),
            height: size(root?.heightMode, root?.h ?? region.h),
            ...(root
                ? Object.fromEntries(
                      Object.entries(styleFor(page, root)).filter(([key]) =>
                          /^(min|max)-(width|height)$/.test(key),
                      ),
                  )
                : {}),
            ...variables(currentPage),
        };
    }

    function css(page: Page, layer: Layer): Record<string, string> {
        const result = styleFor(page, layer, region);

        if (frameId === layer.id && (layer.widthMode === 'hug' || layer.heightMode === 'hug')) {
            result.position = 'relative';
        }

        return result;
    }

    rule('page', wrapper(currentPage));
    // Extract common declarations once per layer type. Keep responsive deltas
    // specific to the named layer so changes never spill over to siblings.
    const shared = new Map<string, { name: string; styles: Record<string, string> }>();

    if (fluidPage) {
        const groups = new Map<string, Layer[]>();

        for (const n of currentPage.nodes) {
            const kind = n.kind === 'vue' ? 'control' : n.kind;
            const name = 'layout-' + (n.kind === 'frame' ? n.layout : kind);

            if (! groups.has(name)) {
                groups.set(name, []);
            }

            groups.get(name)!.push(n);
        }

        for (const [name, nodes] of groups) {
            if (nodes.length < 2) {
                continue;
            }

            const [first, ...rest] = nodes.map((layer) => css(currentPage, layer));
            const styles = Object.fromEntries(
                Object.entries(first).filter(([key, value]) =>
                    rest.every((other) => other[key] === value),
                ),
            );

            if (Object.keys(styles).length < 2) {
                continue;
            }

            rule(name, styles);

            for (const item of nodes) {
                shared.set(item.id, { name, styles });
            }
        }
    }

    function render(layer: Layer, depth: number): void {
        const space = '  '.repeat(depth);
        const group = shared.get(layer.id);
        const className = selector(layer.id) + (group ? ' ' + group.name : '');
        const styles = css(currentPage, layer);

        if (group) {
            for (const key of Object.keys(group.styles)) {
                delete styles[key];
            }
        }

        if (Object.keys(styles).length) {
            rule(layer.id, styles);
        }

        if (layer.source) {
            if (layer.widthMode === 'fill' || layer.heightMode === 'fill') {
                const fill: Record<string, string> = {};

                if (layer.widthMode === 'fill') {
                    fill.width = '100%';
                }

                if (layer.heightMode === 'fill') {
                    fill.height = '100%';
                }

                rule(selector(layer.id) + ' > :only-child', fill);
            }

            const bindings = Object.entries(layer.source.values)
                .filter(([key]) => /^[a-zA-Z][\w-]*$/.test(key))
                .map(([key, value]) =>
                    fluidPage && typeof value === 'string' && ! /[\r\n]/.test(value)
                        ? ' ' + key + '="' + encode(value) + '"'
                        : ' :' + key + '="' + encode(JSON.stringify(value)) + '"',
                )
                .join('');
            const component = linked.get(exportPath(layer))!;
            const items = children(currentPage, layer.id);
            const labels = layer.source.slots ?? {};
            const names = [
                ...new Set([...Object.keys(labels), ...items.map((item) => item.slotName ?? '')]),
            ].filter(validSlotName);
            const opening = space + '  <' + component + bindings;
            lines.push(space + '<div class="' + className + '">');

            function slotText(value: string): string {
                return encode(value).replaceAll('{', '&#123;').replaceAll('}', '&#125;');
            }

            if (! names.length) {
                lines.push(opening + ' />');
            } else if (! items.length && names.length === 1 && names[0] === 'default') {
                lines.push(opening + '>' + slotText(labels.default) + '</' + component + '>');
            } else {
                lines.push(opening + '>');

                for (const name of names) {
                    const layers = items.filter((item) => item.slotName === name);
                    const start = space + '    <template #' + name + '>';
                    const label = slotText(labels[name] ?? '');

                    if (! layers.length) {
                        lines.push(start + label + '</template>');
                    } else {
                        lines.push(start);

                        for (const item of layers) {
                            if (item.beforeText) {
                                render(item, depth + 3);
                            }
                        }

                        if (label) {
                            lines.push(space + '      ' + label);
                        }

                        for (const item of layers) {
                            if (! item.beforeText) {
                                render(item, depth + 3);
                            }
                        }

                        lines.push(space + '    </template>');
                    }
                }

                lines.push(space + '  </' + component + '>');
            }

            lines.push(space + '</div>');

            return;
        }

        if (layer.kind === 'card') {
            lines.push(
                space + '<div class="' + className + '">',
                space +
                    '  <PlaceCard ' +
                    attributes({
                        title: layer.text,
                        country: layer.country,
                        photo: layer.photo,
                        x: '0',
                        y: '0',
                        width: String(layer.w),
                        height: String(layer.h),
                        radius: px(layer.radius),
                        bookmark: 'yes',
                    }) +
                    ' />',
                space + '</div>',
            );

            return;
        }

        const currentClassName = 'class="' + className + '"';

        if (layer.kind === 'text') {
            const content = props.has(layer.id)
                ? 'props.' + props.get(layer.id)
                : encode(JSON.stringify(layer.text));
            const textTag =
                layer.textTag && textTags.includes(layer.textTag) ? layer.textTag : undefined;

            if (textTag && props.has(layer.id)) {
                lines.push(
                    space +
                        '<' +
                        textTag +
                        ' ' +
                        currentClassName +
                        '>{{ ' +
                        content +
                        ' }}</' +
                        textTag +
                        '>',
                );
            } else if (textTag) {
                lines.push(
                    space + '<' + textTag + ' ' + currentClassName + ' v-text="' + content + '" />',
                );
            } else if ((fluidPage || projectImport) && props.has(layer.id)) {
                lines.push(space + '<div ' + currentClassName + '>{{ ' + content + ' }}</div>');
            } else {
                lines.push(space + '<div ' + currentClassName + ' v-text="' + content + '" />');
            }

            return;
        }

        const nodes = children(currentPage, layer.id);
        const tag = frameTag(layer);

        if (! nodes.length) {
            lines.push(space + '<' + tag + ' ' + currentClassName + ' />');
        } else {
            lines.push(space + '<' + tag + ' ' + currentClassName + '>');

            for (const child of nodes) {
                render(child, depth + 1);
            }

            lines.push(space + '</' + tag + '>');
        }
    }

    for (const n of children(currentPage, null)) {
        render(n, 2);
    }

    // Emit only the declarations that change, including resets when a parent leaves flex.
    for (const key of Object.keys(queries) as Breakpoint[]) {
        if (! currentPage.nodes.some((layer) => layer.responsive?.[key])) {
            continue;
        }

        const doc = atBreakpoint(currentPage, key);

        if (fluidPage) {
            rules.push('');
        }

        rules.push('@media ' + queries[key] + ' {');
        const start = rules.length;

        function delta(
            name: string,
            previous: Record<string, string>,
            next: Record<string, string>,
        ): void {
            const values: Record<string, string> = {};

            for (const prop of new Set([...Object.keys(previous), ...Object.keys(next)])) {
                if (previous[prop] !== next[prop]) {
                    values[prop] = next[prop] ?? 'initial';
                }
            }

            if (Object.keys(values).length) {
                rule(name, values);
            }
        }

        delta('page', wrapper(currentPage), wrapper(doc));
        doc.nodes.forEach((layer, i) =>
            delta(layer.id, css(currentPage, currentPage.nodes[i]), css(doc, layer)),
        );

        if (fluidPage) {
            for (let i = start; i < rules.length; i++) {
                if (rules[i]) {
                    rules[i] = '  ' + rules[i];
                }
            }
        }

        rules.push('}');
    }

    lines.push('  </div>', '</template>', '', '<style scoped>', ...rules, '</style>', '');

    return lines.join('\n');
}
