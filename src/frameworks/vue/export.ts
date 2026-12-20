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

export const variables = (d: Page) => ({
    ...Object.fromEntries(Object.entries(d.tokens).map(([name, value]) => ['--' + name, value])),
    ...metricVars(d),
});
const px = (n: number) => n + 'px';
export function styleFor(d: Page, n: Layer, origin: Point = { x: 0, y: 0 }): Record<string, string> {
    const parent = node(d, n.parent);
    const flow = parent && parent.layout !== 'free';
    const style: Record<string, string> = {
        position: flow ? 'relative' : 'absolute',
        width: px(n.w),
        height: px(n.h),
        'box-sizing': 'border-box',
    };
    if (n.widthMode === 'hug') style.width = 'max-content';
    if (n.heightMode === 'hug') style.height = 'max-content';
    if (n.widthMode === 'fill') style.width = '100%';
    if (n.heightMode === 'fill') style.height = '100%';
    if (parent?.source && n.slotName) {
        style.position = 'relative';
        style.display = 'inline-block';
        style['vertical-align'] = 'middle';
        style.flex = 'none';
    } else if (flow && parent.layout === 'grid') {
        style['grid-column'] = 'span ' + Math.min(parent.columns ?? 2, n.columnSpan ?? 1);
        style['grid-row'] = 'span ' + (n.rowSpan ?? 1);
        // Fill needs a content contribution when the track itself is sized by its children.
        if (n.widthMode === 'fill') style['min-width'] = parent.widthMode === 'hug' ? px(n.w) : '0';
        if (n.heightMode === 'fill')
            style['min-height'] = parent.heightMode === 'hug' || ! parent.rows ? px(n.h) : '0';
    } else if (flow) {
        const row = parent.layout === 'row';
        const fill = (row ? n.widthMode : n.heightMode) === 'fill';
        style.flex = fill ? '1 1 0%' : 'none';
        // A hugging container needs a size contribution even from children
        // filling the available space. Keep the child's last definite extent.
        if (fill)
            style[row ? 'min-width' : 'min-height'] =
                (row ? parent.widthMode : parent.heightMode) === 'hug' ? px(row ? n.w : n.h) : '0';
        if (
            (row ? n.heightMode : n.widthMode) === 'fill' &&
            (row ? parent.heightMode : parent.widthMode) === 'hug'
        )
            style[row ? 'min-height' : 'min-width'] = px(row ? n.h : n.w);
        if (
            (row ? n.heightMode : n.widthMode) === 'fill' ||
            (parent.items === 'stretch' && ! (row ? n.heightMode : n.widthMode))
        ) {
            // Stretch aligns a capped item to the start in flexbox. When Fill
            // has a maximum, preserve the parent's chosen cross-axis alignment.
            if (
                (row ? n.maxHeight : n.maxWidth) == null ||
                (row ? n.heightMode : n.widthMode) !== 'fill'
            ) {
                style['align-self'] = 'stretch';
                style[row ? 'height' : 'width'] = 'auto';
            }
        }
    } else {
        style.left = px(n.x - (parent ? 0 : origin.x));
        style.top = px(n.y - (parent ? 0 : origin.y));
    }
    for (const key of limits) {
        const value = n[key];
        if (value != null) style[key.replace(/[WH]/, (c) => '-' + c.toLowerCase())] = px(value);
    }
    if (n.opacity !== 100) style.opacity = String(n.opacity / 100);
    if (n.stroke) style['box-shadow'] = 'inset 0 0 0 ' + px(n.stroke) + ' ' + n.border;
    if (n.kind === 'circle') style['border-radius'] = '50%';
    else if (n.corners) style['border-radius'] = n.corners.map(px).join(' ');
    else if (n.radius) style['border-radius'] = px(n.radius);
    if (n.kind === 'frame' && n.layout !== 'free') {
        if (n.layout === 'grid') {
            style.display = 'grid';
            const tracks = (count: number) => 'repeat(' + count + ', minmax(0, 1fr))';
            style['grid-template-columns'] = tracks(n.columns ?? 2);
            if (n.rows) style['grid-template-rows'] = tracks(n.rows);
        } else {
            style.display = 'flex';
            style['flex-direction'] = n.layout;
            if (n.wrap) {
                style['flex-wrap'] = 'wrap';
                style['align-content'] = 'flex-start';
            }
            style['align-items'] = n.items ?? 'flex-start';
            style['justify-content'] = n.justify ?? 'flex-start';
        }
        style.padding = n.insets?.map(px).join(' ') ?? px(n.padding);
        style.gap = (n.layout === 'grid' && n.rowGap != null ? px(n.rowGap) + ' ' : '') + px(n.gap);
    }
    if (n.kind === 'text') {
        Object.assign(style, {
            ...(n.textTag ? { margin: '0' } : {}),
            color: n.fill,
            ...textStyle(n),
            'white-space': 'pre-wrap',
            'overflow-wrap': 'anywhere',
            overflow: 'hidden',
        });
    } else if (n.kind === 'card') {
        style.color = 'var(--ink)';
        style['font'] = '14px Arial';
        style['--card-radius'] = px(n.radius);
        style['--image-radius'] = px(n.radius);
    } else if (n.kind === 'vue') {
        style.overflow = 'hidden';
        if (n.source?.vite) Object.assign(style, d.viteTokens?.[n.source.vite]);
    } else if (n.kind === 'image') style.background = 'url(' + photoUrl(n.photo) + ') center / cover';
    else style.background = n.fill;
    applyMetrics(d, n, style);
    return style;
}
function attrs(values: Record<string, string>) {
    return Object.entries(values)
        .map(([key, v]) => key + '="' + encode(v) + '"')
        .join(' ');
}
export function isolate(d: Page, id?: string): Page {
    const frame = node(d, id ?? null);
    if (! frame || frame.kind !== 'frame') return d;
    const root = { ...frame, parent: null, x: 0, y: 0 };
    if (frame.responsive) {
        root.responsive = copy(frame.responsive);
        for (const styles of Object.values(root.responsive ?? {})) {
            delete styles.x;
            delete styles.y;
        }
    }
    return { ...d, nodes: [root, ...descendants(d, frame.id)] };
}

export function textProps(d: Page, reserved: string[] = []) {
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
    for (const n of d.nodes.filter((n) => n.kind === 'text')) {
        const words = n.name.match(/[a-zA-Z0-9]+/g) ?? [];
        const label = words
            .map((word, index) =>
                index ? word[0].toUpperCase() + word.slice(1) : word[0].toLowerCase() + word.slice(1),
            )
            .join('');
        const base = /^[a-z]/.test(label) && ! /^on[A-Z]/.test(label) ? label : 'text';
        let name = base;
        for (let i = 2; used.has(name); i ++) name = base + i;
        used.add(name);
        result.set(n.id, name);
    }
    return result;
}

export function exportPath(layer: Layer) {
    const src = layer.source;
    if (! src) return '';
    if (! src.structure && ! Object.keys(src.nested ?? {}).length) return src.path;
    return src.path.replace(/\.(vue|[jt]sx)$/i, (_, ext) => 'Draft' + layer.id.replace(/^layer/, '') + '.' + ext);
}

export function exportVue(page: Page, frameId?: string, projectImport?: (path: string) => string) {
    page = forExport(page);
    const d = isolate(page, frameId);
    if (d.nodes.some(n => n.source && isReact(n.source.path)))
        throw Error('A React preview cannot be exported as a Vue component.');
    const region = frameId && d !== page ? d.nodes[0] : bounds(d);
    const props = d === page ? new Map<string, string>() : textProps(d);
    const fluidPage =
        ! projectImport && d !== page && d.nodes[0].tag === 'main' && d.nodes[0].widthMode === 'fill';
    // Prefix readable selectors to avoid collisions with project utility classes.
    const classes = new Map<string, string>();
    if (fluidPage) {
        const used = new Set<string>();
        for (const n of d.nodes) {
            const base =
                'ui-' +
                (n.name
                    .toLowerCase()
                    .match(/[a-z0-9]+/g)
                    ?.join('-') || 'item');
            let name = base;
            for (let i = 2; used.has(name); i ++) name = base + '-' + i;
            used.add(name);
            classes.set(n.id, name);
        }
    }
    const selector = (id: string) => classes.get(id) ?? id;
    const usesCard = d.nodes.some((n) => n.kind === 'card');
    const linked = new Map<string, string>();
    for (const n of d.nodes) {
        if (n.source && ! linked.has(exportPath(n))) {
            const name = n.source.path
                .split('/')
                .at(- 1)!
                .slice(0, - 4)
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
                for (let i = 2; taken.has(alias); i ++) alias = name + i;
            }
            linked.set(exportPath(n), alias);
        }
    }
    const lines: string[] = [];
    if (usesCard || props.size || linked.size) {
        lines.push('<script setup lang="ts">');
        for (const css of new Set(d.nodes.map((n) => n.source?.stylesheet))) {
            if (css) lines.push('import ' + JSON.stringify('./' + css).replaceAll('<', '\\u003c'));
        }
        for (const [path, name] of linked) {
            const relative = projectImport
                ? projectImport(path)
                : './' + path.split('/').slice(1).join('/');
            lines.push('import ' + name + ' from ' + JSON.stringify(relative).replaceAll('<', '\\u003c'));
        }
        if (usesCard) lines.push('import PlaceCard from \'./PlaceCard.vue\'', '');
        if (props.size) {
            lines.push('const props = withDefaults(defineProps<{');
            for (const name of props.values()) lines.push('  ' + name + '?: string');
            lines.push('}>(), {');
            for (const [id, name] of props) {
                const literal = JSON.stringify(node(d, id)!.text).replaceAll('<', '\\u003c');
                lines.push('  ' + name + ': ' + literal + ',');
            }
            lines.push('})');
        }
        lines.push('</script>', '');
    }
    const rules: string[] = [];
    function rule(name: string, styles: Record<string, string>) {
        if (fluidPage && rules.at(- 1) === '}') rules.push('');
        rules.push(
            '.' + selector(name) + ' {',
            ...Object.entries(styles).map(([k, v]) => '  ' + k + ': ' + v + ';'),
            '}',
        );
    }
    lines.push('<template>', '  <div class="page">');
    const wrapper = (doc: Page) => {
        const root = frameId ? node(doc, frameId) : undefined;
        const size = (mode?: string, n = 0) =>
            mode === 'fill' ? '100%' : mode === 'hug' ? 'max-content' : px(n);
        return {
            position: 'relative',
            width: size(root?.widthMode, root?.w ?? region.w),
            height: size(root?.heightMode, root?.h ?? region.h),
            ...(root
                ? Object.fromEntries(
                      Object.entries(styleFor(doc, root)).filter(([k]) =>
                          /^(min|max)-(width|height)$/.test(k),
                      ),
                  )
                : {}),
            ...variables(d),
        };
    };
    function css(doc: Page, n: Layer) {
        const result = styleFor(doc, n, region);
        if (frameId === n.id && (n.widthMode === 'hug' || n.heightMode === 'hug'))
            result.position = 'relative';
        return result;
    }
    rule('page', wrapper(d));
    // Extract common declarations once per layer type. Keep responsive deltas
    // specific to the named layer so changes never spill over to siblings.
    const shared = new Map<string, { name: string; styles: Record<string, string> }>();
    if (fluidPage) {
        const groups = new Map<string, Layer[]>();
        for (const n of d.nodes) {
            const name =
                'layout-' + (n.kind === 'frame' ? n.layout : n.kind === 'vue' ? 'control' : n.kind);
            if (! groups.has(name)) groups.set(name, []);
            groups.get(name)!.push(n);
        }
        for (const [name, nodes] of groups) {
            if (nodes.length < 2) continue;
            const [first, ...rest] = nodes.map((n) => css(d, n));
            const styles = Object.fromEntries(
                Object.entries(first).filter(([k, v]) => rest.every((other) => other[k] === v)),
            );
            if (Object.keys(styles).length < 2) continue;
            rule(name, styles);
            for (const item of nodes) shared.set(item.id, { name, styles });
        }
    }
    function render(n: Layer, depth: number) {
        const space = '  '.repeat(depth);
        const group = shared.get(n.id);
        const className = selector(n.id) + (group ? ' ' + group.name : '');
        const styles = css(d, n);
        if (group) for (const key of Object.keys(group.styles)) delete styles[key];
        if (Object.keys(styles).length) rule(n.id, styles);
        if (n.source) {
            if (n.widthMode === 'fill' || n.heightMode === 'fill') {
                const fill: Record<string, string> = {};
                if (n.widthMode === 'fill') fill.width = '100%';
                if (n.heightMode === 'fill') fill.height = '100%';
                rule(selector(n.id) + ' > :only-child', fill);
            }
            const bindings = Object.entries(n.source.values)
                .filter(([key]) => /^[a-zA-Z][\w-]*$/.test(key))
                .map(([key, v]) =>
                    fluidPage && typeof v === 'string' && ! /[\r\n]/.test(v)
                        ? ' ' + key + '="' + encode(v) + '"'
                        : ' :' + key + '="' + encode(JSON.stringify(v)) + '"',
                )
                .join('');
            const component = linked.get(exportPath(n))!;
            const items = children(d, n.id);
            const labels = n.source.slots ?? {};
            const names = [
                ...new Set([...Object.keys(labels), ...items.map((item) => item.slotName ?? '')]),
            ].filter(validSlotName);
            const opening = space + '  <' + component + bindings;
            lines.push(space + '<div class="' + className + '">');
            const slotText = (value: string) =>
                encode(value).replaceAll('{', '&#123;').replaceAll('}', '&#125;');
            if (! names.length) lines.push(opening + ' />');
            else if (! items.length && names.length === 1 && names[0] === 'default')
                lines.push(opening + '>' + slotText(labels.default) + '</' + component + '>');
            else {
                lines.push(opening + '>');
                for (const name of names) {
                    const layers = items.filter((item) => item.slotName === name);
                    const start = space + '    <template #' + name + '>';
                    const label = slotText(labels[name] ?? '');
                    if (! layers.length) lines.push(start + label + '</template>');
                    else {
                        lines.push(start);
                        for (const item of layers) if (item.beforeText) render(item, depth + 3);
                        if (label) lines.push(space + '      ' + label);
                        for (const item of layers) if (! item.beforeText) render(item, depth + 3);
                        lines.push(space + '    </template>');
                    }
                }
                lines.push(space + '  </' + component + '>');
            }
            lines.push(space + '</div>');
            return;
        }
        if (n.kind === 'card') {
            lines.push(
                space + '<div class="' + className + '">',
                space +
                    '  <PlaceCard ' +
                    attrs({
                        title: n.text,
                        country: n.country,
                        photo: n.photo,
                        x: '0',
                        y: '0',
                        width: String(n.w),
                        height: String(n.h),
                        radius: px(n.radius),
                        bookmark: 'yes',
                    }) +
                    ' />',
                space + '</div>',
            );
            return;
        }
        const cls = 'class="' + className + '"';
        if (n.kind === 'text') {
            const content = props.has(n.id) ? 'props.' + props.get(n.id) : encode(JSON.stringify(n.text));
            const textTag = n.textTag && textTags.includes(n.textTag) ? n.textTag : undefined;
            if (textTag && props.has(n.id))
                lines.push(
                    space + '<' + textTag + ' ' + cls + '>{{ ' + content + ' }}</' + textTag + '>',
                );
            else if (textTag)
                lines.push(space + '<' + textTag + ' ' + cls + ' v-text="' + content + '" />');
            else if ((fluidPage || projectImport) && props.has(n.id))
                lines.push(space + '<div ' + cls + '>{{ ' + content + ' }}</div>');
            else lines.push(space + '<div ' + cls + ' v-text="' + content + '" />');
            return;
        }
        const nodes = children(d, n.id);
        const tag = frameTag(n);
        if (! nodes.length) lines.push(space + '<' + tag + ' ' + cls + ' />');
        else {
            lines.push(space + '<' + tag + ' ' + cls + '>');
            for (const child of nodes) render(child, depth + 1);
            lines.push(space + '</' + tag + '>');
        }
    }
    for (const n of children(d, null)) render(n, 2);
    // Emit only the declarations that change, including resets when a parent leaves flex.
    for (const key of Object.keys(queries) as Breakpoint[]) {
        if (! d.nodes.some((n) => n.responsive?.[key])) continue;
        const doc = atBreakpoint(d, key);
        if (fluidPage) rules.push('');
        rules.push('@media ' + queries[key] + ' {');
        const start = rules.length;
        function delta(name: string, a: Record<string, string>, b: Record<string, string>) {
            const values: Record<string, string> = {};
            for (const prop of new Set([...Object.keys(a), ...Object.keys(b)])) {
                if (a[prop] !== b[prop]) values[prop] = b[prop] ?? 'initial';
            }
            if (Object.keys(values).length) rule(name, values);
        }
        delta('page', wrapper(d), wrapper(doc));
        doc.nodes.forEach((n, i) => delta(n.id, css(d, d.nodes[i]), css(doc, n)));
        if (fluidPage)
            for (let i = start; i < rules.length; i ++) if (rules[i]) rules[i] = '  ' + rules[i];
        rules.push('}');
    }
    lines.push('  </div>', '</template>', '', '<style scoped>', ...rules, '</style>', '');
    return lines.join('\n');
}
