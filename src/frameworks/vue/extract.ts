import { parse, type TemplateChildNode } from '@vue/compiler-dom';
import { parse as parseSfc } from '@vue/compiler-sfc';

import {
    type EntrySource,
    type NestedValues,
    patchEntry,
    type Site,
    targets,
} from '../shared/nested.ts';
import { declaredProps } from './props.ts';

// Never accept a file body or a JS expression from the editor. Only lift plain markup
// and direct references to declared props from the current, version-checked template.
export function extractComponent(
    entry: EntrySource,
    site: Site,
    edits: NestedValues,
    name: string,
): { code: string; tag: string } {
    const { source } = entry;

    if (
        ! site.element ||
        ! site.tree ||
        site.tree.parent < 0 ||
        site.tree.duplicateBlocked ||
        site.slot
    ) {
        throw new Error('Choose a nested element without IDs, keys or refs.');
    }

    const end = site.tree.end;
    const group = targets(entry).filter(
        (currentSite) => currentSite.start >= site.start && currentSite.start < end,
    );

    if (
        group.some((site) => ! site.element || site.element.forwarded) ||
        Object.keys(edits).some((id) => ! group.some((site) => site.id === id))
    ) {
        throw new Error('Choose a group of HTML elements without component children.');
    }

    const { descriptor } = parseSfc(source);
    const styles = descriptor.styles.filter((style) => style.scoped);

    if (
        styles.some(
            (style) =>
                style.src ||
                style.lang ||
                style.module ||
                /url\(|@import|v-bind\(/i.test(style.content),
        )
    ) {
        throw new Error('This scoped stylesheet depends on the page.');
    }

    const updated = patchEntry(entry, edits).code;
    let body = updated.slice(site.start, end + updated.length - source.length);
    const declared = declaredProps(source);
    const pass = new Set<string>();
    const defaults = new Map<string, string>();
    const replacements: { start: number; end: number; text: string }[] = [];

    function check(child: TemplateChildNode): void {
        if (child.type === 5) {
            const prop = child.content.loc.source.trim();

            if (
                ! Object.hasOwn(declared, prop) ||
                ! group.some(
                    (site) => site.element?.text?.kind === 'prop' && site.element.text.key === prop,
                )
            ) {
                throw new Error('Only direct page prop bindings can move into a component.');
            }

            pass.add(prop);
        } else if (child.type === 1) {
            if (
                child.tagType !== 0 ||
                ! /^[a-z][a-z0-9]*$/.test(child.tag) ||
                /^(script|style|template|slot|textarea|pre|input|select|option)$/.test(child.tag) ||
                child.props.some(
                    (attribute) =>
                        attribute.type !== 6 ||
                        /^(?:on|ref|key$|id$|v-)/i.test(attribute.name) ||
                        (/^(?:src|srcset|poster)$/i.test(attribute.name) &&
                            ! /^https?:/.test(attribute.value?.content ?? '')),
                )
            ) {
                throw new Error(
                    'Choose static HTML without directives, local assets or nested components.',
                );
            }

            const text = child.children[0];

            if (child.children.length === 1 && text.type === 2 && text.content.trim()) {
                let stem;

                if (/^h[1-6]$/.test(child.tag)) {
                    stem = 'title';
                } else if (child.tag === 'p') {
                    stem = 'description';
                } else {
                    stem = 'label';
                }

                let key: string = stem;

                for (let index = 2; defaults.has(key) || Object.hasOwn(declared, key); index++) {
                    key = stem + index;
                }

                defaults.set(key, text.content);
                replacements.push({
                    start: text.loc.start.offset,
                    end: text.loc.end.offset,
                    text: '{{ ' + key + ' }}',
                });
            }

            child.children.forEach(check);
        }
    }

    const nodes = parse(body).children;

    if (nodes.length !== 1 || nodes[0].type !== 1) {
        throw new Error('Select one complete HTML element.');
    }

    check(nodes[0]);

    for (const replacement of replacements.reverse()) {
        body = body.slice(0, replacement.start) + replacement.text + body.slice(replacement.end);
    }

    const fields = [
        ...[...pass].map((key) => key + '?: ' + declared[key]),
        ...[...defaults.keys()].map((key) => key + '?: string'),
    ];
    const props = 'defineProps<{ ' + fields.join('; ') + ' }>()';
    const script = defaults.size
        ? 'withDefaults(' +
          props +
          ', ' +
          JSON.stringify(Object.fromEntries(defaults)).replaceAll('<', '\\u003c') +
          ')'
        : props;
    const setup = fields.length ? '<script setup lang="ts">\n' + script + '\n</script>\n\n' : '';
    const css = styles
        .map((currentStyle) => '\n<style scoped>' + currentStyle.content + '</style>\n')
        .join('');
    const code = setup + '<template>\n    ' + body + '\n</template>\n' + css;
    const tag = '<' + name + [...pass].map((key) => ' :' + key + '="' + key + '"').join('') + ' />';

    return { code, tag };
}
