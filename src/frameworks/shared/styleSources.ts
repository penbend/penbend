import { parse } from '@vue/compiler-sfc';
import postcss from 'postcss';

import { colorLiteral, type StyleSource, supportedDeclaration } from '../../core/styleSource.ts';
import { hash } from './project.ts';

interface Located extends StyleSource {
    start: number;
}

interface Sheet {
    content: string;
    offset: number;
    scope: string;
}

function sheets(path: string, text: string): Sheet[] {
    if (path.endsWith('.css')) {
        return [
            { content: text, offset: 0, scope: path.endsWith('.module.css') ? 'CSS Module' : '' },
        ];
    }

    return parse(text, { filename: path })
        .descriptor.styles.filter((block) => ! block.src && (! block.lang || block.lang === 'css'))
        .map((block) => ({
            content: block.content,
            offset: block.loc.start.offset,
            scope: [block.scoped && 'scoped', block.module && 'CSS Module']
                .filter(Boolean)
                .join(' · '),
        }));
}

// Use a preview-only marker so compiled selectors can be traced through
// Vue scope attributes and hashed CSS Module names without guessing.
function locate(
    path: string,
    text: string,
    styles: Sheet[],
    markers?: Map<number, string>,
): Located[] {
    const version = hash(text);
    const declarations: Located[] = [];
    let index = 0;

    for (const sheet of styles) {
        const root = postcss.parse(sheet.content);
        const offset = sheet.offset + Number(sheet.content.startsWith('\uFEFF'));
        const precedingLines = text.slice(0, offset).split('\n').length - 1;

        root.walk((rule) => {
            if (rule.type !== 'rule' && ! (rule.type === 'atrule' && rule.name === 'theme')) {
                return;
            }

            const origin = 'pb' + hash(path + ':' + index).slice(0, 20);
            index++;
            const end = rule.source?.end?.offset;
            const selector =
                rule.type === 'rule' ? rule.selector : ('@theme ' + rule.params).trim();
            const scopes = [sheet.scope];
            let parent = rule.parent;

            while (parent?.type === 'atrule') {
                scopes.push('@' + parent.name + ' ' + parent.params);
                parent = parent.parent;
            }

            if (parent?.type !== 'root' || scopes.some((scope) => scope.includes('keyframes'))) {
                return;
            }

            const nodes = rule.nodes?.filter((node) => node.type === 'decl') ?? [];

            if (rule.type === 'rule' && nodes.length && end && text[offset + end - 1] === '}') {
                markers?.set(offset + end - 1, ';--penbend-rule:' + origin + ';');
            }

            for (const node of nodes) {
                if (! node.source || node.prop.startsWith('--penbend-')) {
                    continue;
                }

                const start =
                    offset +
                    node.source.start!.offset +
                    node.prop.length +
                    (node.raws.between?.length ?? 0);
                const token = node.prop.startsWith('--');
                let reason: string | undefined;

                if (nodes.filter((other) => other.prop === node.prop).length !== 1) {
                    reason = 'ambiguousToken';
                } else if (node.raws.value || ! text.startsWith(node.value, start)) {
                    reason = 'complexSource';
                } else if (
                    token &&
                    (scopes.some(Boolean) ||
                        ! /^(?:@theme(?: .*)?|:root|[.][\w-]+|\[data-theme=["']?[\w-]+["']?\])$/.test(
                            selector,
                        ))
                ) {
                    reason = 'complexScope';
                } else if (
                    ! supportedDeclaration(node.prop, node.value) &&
                    ! (token && /^var\(\s*--[\w-]+\s*\)$/.test(node.value))
                ) {
                    reason = 'complexSource';
                }

                declarations.push({
                    origin,
                    path,
                    version,
                    selector,
                    start,
                    reason,
                    scope: scopes.filter(Boolean).join(' · '),
                    line: precedingLines + node.source.start!.line,
                    property: node.prop,
                    value: node.value,
                });
            }
        });
    }

    return declarations;
}

export function markStyles(
    path: string,
    raw: string,
    transformed: string,
    sources: StyleSource[],
): string {
    const markers = new Map<number, string>();
    const styles = sheets(path, raw);
    const declarations = locate(path, raw, styles, markers);
    const insertions = new Map<number, string>();

    for (const sheet of styles) {
        const position = transformed === raw ? sheet.offset : transformed.indexOf(sheet.content);

        if (
            position === -1 ||
            (transformed !== raw && transformed.lastIndexOf(sheet.content) !== position)
        ) {
            continue;
        }

        for (const [offset, marker] of markers) {
            if (offset >= sheet.offset && offset < sheet.offset + sheet.content.length) {
                insertions.set(position + offset - sheet.offset, marker);
            }
        }
    }

    for (const item of declarations) {
        sources.push(item);
    }

    if (! insertions.size) {
        return transformed;
    }

    // Copy each span once, even when a stylesheet has thousands of rules.
    const parts: string[] = [];
    let cursor = 0;

    for (const [offset, marker] of [...insertions].sort(([first], [second]) => first - second)) {
        parts.push(transformed.slice(cursor, offset), marker);
        cursor = offset;
    }

    parts.push(transformed.slice(cursor));

    return parts.join('');
}

export function patchDeclaration(source: StyleSource, text: string, value: string): string {
    const match = locate(source.path, text, sheets(source.path, text)).find(
        (item) =>
            item.origin === source.origin &&
            item.property === source.property &&
            item.version === source.version,
    );

    if (
        ! match ||
        match.reason ||
        ! supportedDeclaration(match.property, match.value) ||
        ! supportedDeclaration(match.property, value) ||
        (match.property.startsWith('--') && colorLiteral(match.value) !== colorLiteral(value)) ||
        match.value === value
    ) {
        throw new Error('Expected a unique, editable CSS literal and a new value.');
    }

    return text.slice(0, match.start) + value + text.slice(match.start + match.value.length);
}
