import { encode } from '../../core/encode.ts';
import { googleImport, isGoogleFont } from '../../core/googleFonts.ts';
import { imagePath } from '../../core/images.ts';
import { borderWidths, visibleStyles } from '../../core/layerStyle.ts';
import { applyMetrics, metricVars } from '../../core/metrics.ts';
import {
    copy,
    descendants,
    frameTag,
    type Layer,
    limits,
    node,
    type Page,
    photoUrl,
    type Point,
    themeKey,
} from '../../core/model.ts';
import { family, textStyle } from '../../core/typography.ts';

export function fontImports(page: Page): string[] {
    const imports = new Set<string>();

    for (const layer of page.nodes) {
        if (layer.kind !== 'text') {
            continue;
        }

        for (const value of [
            layer.font,
            layer.responsive?.mobile?.font,
            layer.responsive?.tablet?.font,
        ]) {
            if (value && ! value.includes(',') && isGoogleFont(family(value))) {
                imports.add(googleImport(family(value)));
            }
        }
    }

    return [...imports];
}

export function variables(page: Page): { [x: string]: string } {
    return {
        ...Object.fromEntries(
            Object.entries(page.tokens).map(([name, value]) => ['--' + name, value]),
        ),
        ...metricVars(page),
    };
}

export function sourceAttribute(address: string): string {
    return 'src="' + encode(address) + '"';
}

// The code of a layer with an image of the user, for both Vue and React.
export function imageTag(
    layer: Layer,
    className: string,
    images?: ReadonlyMap<string, string>,
): string | undefined {
    if (layer.kind !== 'image' || ! layer.image) {
        return;
    }

    const attribute = images?.get(layer.image) ?? sourceAttribute(imagePath(layer.image));

    return '<img ' + className + ' ' + attribute + ' alt="' + encode(layer.alt ?? '') + '" />';
}

// The start of an element. A button without a type sends the form around it.
export function startTag(tag: string): string {
    return '<' + (tag === 'button' ? 'button type="button"' : tag);
}

// A browser gives these elements a look of their own. A drawing has only the look of its layers.
const resets: Partial<Record<ReturnType<typeof frameTag>, Record<string, string>>> = {
    button: { appearance: 'none', margin: '0', border: '0', padding: '0' },
    a: { color: 'inherit', 'text-decoration': 'none' },
};

export function px(pixels: number): string {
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
        ...resets[frameTag(layer)],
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
        // CSS measures from the inside of a border, but a design measures from its outside.
        const [top, , , left] = parent ? borderWidths(parent) : [origin.y, 0, 0, origin.x];
        style.left = px(layer.x - left);
        style.top = px(layer.y - top);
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
        style.border = px(layer.stroke) + ' solid ' + layer.border;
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
            Object.assign(style, page.viteTokens?.[themeKey(layer.source)]);
        }
    } else if (layer.kind === 'image' && layer.image) {
        style['object-fit'] = 'cover';
    } else if (layer.kind === 'image') {
        style.background = 'url(' + photoUrl(layer.photo) + ') center / cover';
    } else {
        style['background-color'] = layer.fill;
    }

    Object.assign(style, visibleStyles(layer));
    applyMetrics(page, layer, style);

    return style;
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
