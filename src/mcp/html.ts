import { type ElementNode, parse, type TemplateChildNode } from '@vue/compiler-dom';

import { layerPatch } from '../core/layerStyle.ts';
import { add, frameTags, type Layer, type Page, textTags } from '../core/model.ts';
import { check } from './canvas.ts';
import { type ElementCss, readCss, type TextCss } from './css.ts';
import { arrange } from './estimate.ts';

const deepest = 30;
const mostLayers = 300;
const mostReports = 40;

// These elements have no place in a drawing, and their contents are not text.
const dropped = new Set(
    (
        'base canvas embed frame frameset head iframe link meta noscript object script style ' +
        'template title'
    ).split(' '),
);

// A browser puts these elements in the line of the text.
const inlineTags = new Set(
    (
        'a abbr b bdi bdo br button cite code data del dfn em i img input ins kbd label mark meter ' +
        'output picture progress q s samp select small span strong sub sup svg textarea time u var ' +
        'video audio wbr'
    ).split(' '),
);
const frames = new Set<string>(frameTags);
const texts = new Set<string>(textTags.filter((tag) => tag !== 'div'));
// The elements that a person can use keep their own tag, also with only a text in them.
const controls = new Set(['a', 'button', 'label']);
const fields = new Set(['input', 'select', 'textarea']);
const pictures = new Set(['audio', 'img', 'picture', 'svg', 'video']);

interface Written {
    id: string;
    ids: string[];
    // What is different from the HTML.
    changed?: string[];
}

interface Built {
    layer: Layer;
    // A block takes the width of its parent. Other elements are as wide as their content.
    block: boolean;
    css: ElementCss;
}

function isElement(child: TemplateChildNode): child is ElementNode {
    return child.type === 1;
}

function isInline(child: TemplateChildNode): boolean {
    return ! isElement(child) || inlineTags.has(child.tag);
}

function attribute(element: ElementNode, name: string): string | undefined {
    for (const item of element.props) {
        if (item.type === 6 && item.name === name) {
            return item.value?.content ?? '';
        }
    }
}

// Only a text in one style fits in a text layer.
function holdsText(element: ElementNode): boolean {
    return element.children.every(
        (child) =>
            child.type === 2 ||
            child.type === 3 ||
            (isElement(child) &&
                (child.tag === 'br' ||
                    dropped.has(child.tag) ||
                    (inlineTags.has(child.tag) &&
                        ! pictures.has(child.tag) &&
                        ! fields.has(child.tag) &&
                        child.tag !== 'button' &&
                        child.tag !== 'label' &&
                        holdsText(child)))),
    );
}

export function writeHtml(
    page: Page,
    html: string,
    parent: string | null,
    x: number,
    y: number,
): Written {
    const ids: string[] = [];
    const reports = new Map<string, string[]>();
    // These texts never get more lines, also when they do not fit.
    const oneLine = new Set<Layer>();

    function report(text: string, id?: string): void {
        const layers = reports.get(text) ?? [];
        reports.set(text, id && ! layers.includes(id) ? [...layers, id] : layers);
    }

    function reported(): string[] {
        const lines = Array.from(reports, ([text, layers]) =>
            layers.length ? text + ' on ' + layers.join(', ') : text,
        );

        return lines.length > mostReports
            ? [...lines.slice(0, mostReports), 'and ' + (lines.length - mostReports) + ' more']
            : lines;
    }

    function create(kind: 'frame' | 'text' | 'image', owner: string | null, name: string): Layer {
        check(
            ids.length < mostLayers,
            'HTML makes more than ' + mostLayers + ' layers. Write it in parts.',
        );
        const layer = add(page, kind, 0, 0, owner);
        layer.name = name;
        ids.push(layer.id);

        return layer;
    }

    function textOf(nodes: TemplateChildNode[], id: string): string {
        return nodes
            .map((child) => {
                if (child.type === 2) {
                    return child.content.replace(/\s+/g, ' ');
                }

                if (! isElement(child)) {
                    return '';
                }

                if (child.tag === 'br') {
                    return '\n';
                }

                if (dropped.has(child.tag)) {
                    report(child.tag + ' was left out');

                    return '';
                }

                if (child.tag !== 'span' || child.props.length) {
                    report(child.tag + ' became plain text', id);
                }

                return textOf(child.children, id);
            })
            .join('');
    }

    function clean(text: string): string {
        return text.replace(/ *\n */g, '\n').trim();
    }

    function applyCss(layer: Layer, css: ElementCss): void {
        Object.assign(layer, css.fields);
        Object.assign(layer, layerPatch(layer, css.styles));

        if (css.display === 'none') {
            layer.hidden = true;
        }

        for (const text of css.left) {
            report(text + ' was left out', layer.id);
        }

        for (const text of css.changed) {
            report(text, layer.id);
        }
    }

    function applyText(layer: Layer, text: TextCss): void {
        const { color, lineHeight, ...others } = text;
        Object.assign(layer, { weight: 400 }, others);

        if (color) {
            layer.fill = color;
        }

        if (lineHeight) {
            const factor = lineHeight.relative ? text.size : 1;
            layer.lineHeight = Math.round(lineHeight.value * factor * 100) / 100;
        }
    }

    function writeText(text: string, owner: string | null, tag: string, css: ElementCss): Layer {
        const layer = create('text', owner, tag);
        layer.text = text;
        applyText(layer, css.text);

        if (texts.has(tag)) {
            layer.textTag = tag as Layer['textTag'];
        }

        return layer;
    }

    // Everything that a layer cannot keep is absent from the design.
    function readAttributes(element: ElementNode, layer: Layer): void {
        const known = new Set(['alt', 'data-name', 'height', 'hidden', 'style', 'width']);

        if (attribute(element, 'hidden') !== undefined) {
            layer.hidden = true;
        }

        for (const item of element.props) {
            const name = item.type === 6 ? item.name : (item.rawName ?? item.name);
            const isUsed =
                known.has(name) ||
                (fields.has(element.tag) && (name === 'placeholder' || name === 'value'));

            if (! isUsed) {
                report(name + ' was left out', layer.id);
            }
        }
    }

    function writeElement(
        element: ElementNode,
        owner: string | null,
        depth: number,
        inherited: TextCss,
    ): Built | undefined {
        const { tag } = element;

        if (dropped.has(tag) || tag === 'br' || tag === 'wbr') {
            if (dropped.has(tag)) {
                report(tag + ' was left out');
            }

            return;
        }

        check(depth < deepest, 'HTML has more than ' + deepest + ' levels.');
        const css = readCss(page, attribute(element, 'style') ?? '', inherited);
        const name = attribute(element, 'data-name')?.trim().slice(0, 100) || tag;
        const block = css.display ? css.display !== 'inline' : ! inlineTags.has(tag);
        const hasBox =
            Object.keys(css.styles).length > 0 ||
            css.fields.fill !== undefined ||
            css.fields.padding !== undefined ||
            css.fields.h !== undefined ||
            (css.display !== undefined && ! ['none', 'inline', 'block'].includes(css.display));

        if (
            ! hasBox &&
            ! controls.has(tag) &&
            ! fields.has(tag) &&
            ! pictures.has(tag) &&
            holdsText(element)
        ) {
            const layer = writeText('', owner, tag, css);
            layer.text = clean(textOf(element.children, layer.id));
            layer.name = name;

            if (layer.text) {
                if (! texts.has(tag) && tag !== 'div') {
                    report(tag + ' became ' + (block ? 'div' : 'span'), layer.id);
                    layer.textTag = block ? undefined : 'span';
                }

                applyCss(layer, css);
                readAttributes(element, layer);

                return { layer, block, css };
            }

            // An element without a text is an empty box.
            page.nodes.splice(page.nodes.indexOf(layer), 1);
            ids.pop();
        }

        const isPicture = tag === 'img';
        const layer = create(isPicture ? 'image' : 'frame', owner, name);

        if (isPicture) {
            layer.alt = attribute(element, 'alt')?.slice(0, 2000);
        } else {
            layer.tag = frames.has(tag) ? (tag as Layer['tag']) : 'div';
            Object.assign(layer, { padding: 0, gap: 0, fill: '#00000000' });

            if (! frames.has(tag) && ! texts.has(tag)) {
                report(tag + ' became div', layer.id);
            }
        }

        for (const [key, side] of [
            ['width', 'w'],
            ['height', 'h'],
        ] as const) {
            const size = parseFloat(attribute(element, key) ?? '');

            if (size >= 1 && size <= 10000 && css.fields[side] === undefined) {
                css.fields[side] = size;
                css.fields[(key + 'Mode') as 'widthMode' | 'heightMode'] = 'fixed';
            }
        }

        applyCss(layer, css);
        readAttributes(element, layer);

        if (! isPicture) {
            fillFrame(element, layer, css, depth);
        }

        return { layer, block, css };
    }

    function fillFrame(element: ElementNode, layer: Layer, css: ElementCss, depth: number): void {
        const { tag } = element;
        const align = { left: 'flex-start', center: 'center', right: 'flex-end' } as const;
        const side = align[css.text.align ?? 'left'];
        const contents = element.children.filter(
            (child) => isElement(child) || (child.type === 2 && child.content.trim()),
        );
        const isLine = contents.length > 0 && contents.every(isInline);

        if (css.display === 'row' || css.display === 'column' || css.display === 'grid') {
            layer.layout = css.display;
            layer.items ??= 'stretch';
        } else if (tag === 'button') {
            Object.assign(layer, { layout: 'row', items: 'center', justify: 'center' });
        } else if (isLine) {
            // A browser puts these beside each other, with a space between them.
            const gap = contents.length > 1 ? Math.round(css.text.size / 4) : 0;
            Object.assign(layer, {
                layout: 'row',
                wrap: true,
                items: 'center',
                justify: side,
                gap,
            });
        } else {
            Object.assign(layer, {
                layout: 'column',
                items: side === 'flex-start' ? 'stretch' : side,
            });
        }

        if (fields.has(tag)) {
            const text = attribute(element, 'value') || attribute(element, 'placeholder');

            if (text) {
                const color = attribute(element, 'value') ? css.text.color : '#757575';
                writeText(text, layer.id, 'span', readCss(page, '', { ...css.text, color }));
            }

            return;
        }

        if (pictures.has(tag)) {
            return;
        }

        for (const child of contents) {
            const built = writeNode(child, layer.id, depth + 1, css.text);

            if (built) {
                // In a flex or grid element, every child is a block.
                const isFlex = ['row', 'column', 'grid'].includes(css.display ?? '');
                fit({ ...built, block: built.block || isFlex }, layer, isFlex);
            }
        }
    }

    function writeNode(
        child: TemplateChildNode,
        owner: string | null,
        depth: number,
        inherited: TextCss,
    ): Built | undefined {
        if (isElement(child)) {
            return writeElement(child, owner, depth, inherited);
        }

        const text = child.type === 2 ? clean(child.content.replace(/\s+/g, ' ')) : '';

        if (text) {
            const css = readCss(page, '', inherited);

            return { layer: writeText(text, owner, 'span', css), block: false, css };
        }
    }

    // Without a size of its own, a layer follows its content or its parent.
    function fit({ layer, block, css }: Built, owner?: Layer, isFlex = false): void {
        const isImage = layer.kind === 'image';
        const isRow = owner?.layout === 'row';
        const isGrid = owner?.layout === 'grid';
        const inFlow = owner && owner.layout !== 'free';
        // A parent that follows this layer cannot give it a size. It can only stretch it.
        const ownWidth = owner?.widthMode === 'fixed' || owner?.widthMode === 'fill';
        const stretches = inFlow && owner.items === 'stretch';
        // A normal element gives its width to each block. A flex column only does that if it stretches.
        const fills = stretches ? ownWidth : ! isFlex;
        const takesWidth = isGrid || (inFlow && ! isRow && block && fills);

        if (! layer.widthMode && ! isImage) {
            if (css.nowrap || ! inFlow) {
                layer.widthMode = 'hug';

                if (css.nowrap) {
                    oneLine.add(layer);
                }
            } else if (takesWidth || (isRow && css.grows)) {
                layer.widthMode = 'fill';
            } else if (isRow || ! block || ! stretches) {
                layer.widthMode = 'hug';
            }
        }

        if (! layer.heightMode && ! isImage) {
            if (inFlow && ! isRow && ! isGrid && css.grows) {
                layer.heightMode = 'fill';
            } else if (isGrid && stretches && layer.kind === 'frame') {
                layer.heightMode = 'fill';
            } else if (! isRow || ! stretches || layer.kind === 'text') {
                layer.heightMode = 'hug';
            }
        }
    }

    const nodes = parse(html, {
        parseMode: 'html',
        comments: false,
        // The text of a page can have braces.
        delimiters: ['\0{', '}\0'],
        // Like a browser, continue after a tag without an end.
        onError: () => {},
    }).children;
    const owner = parent ? page.nodes.find((layer) => layer.id === parent) : undefined;
    let offset = 0;

    for (const child of nodes) {
        const built = writeNode(child, parent, 0, { size: 16 });

        if (! built) {
            continue;
        }

        fit(built, owner);
        arrange(page, built.layer, owner, oneLine);
        Object.assign(built.layer, { x, y: y + offset });
        offset += built.layer.h + 16;
    }

    const changed = reported();
    check(ids.length, ['Provide HTML with a visible element.', ...changed].join(' '));

    return { id: ids[0], ids, ...(changed.length ? { changed } : {}) };
}
