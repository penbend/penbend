import { parse, type TemplateChildNode } from '@vue/compiler-dom';
import { parse as parseSfc } from '@vue/compiler-sfc';

import {
    type EntrySource,
    type NestedValues,
    patchEntry,
    type Site,
    targets,
} from '../resources/ts/preview/nested.ts';
import { declaredProps } from './props.ts';

// Never accept a file body or a JS expression from the editor. Only lift plain markup
// and direct references to declared props from the current, version-checked template.
export function extractComponent(entry: EntrySource, site: Site, edits: NestedValues, name: string) {
    const { source } = entry;
    if (! site.element || ! site.tree || site.tree.parent < 0 || site.tree.duplicateBlocked || site.slot)
        throw Error('Choose a nested element without IDs, keys or refs.');
    const end = site.tree.end;
    const group = targets(entry).filter((s) => s.start >= site.start && s.start < end);
    if (
        group.some((s) => ! s.element) ||
        Object.keys(edits).some((id) => ! group.some((s) => s.id === id))
    )
        throw Error('Choose a group of HTML elements without component children.');
    const { descriptor } = parseSfc(source);
    const styles = descriptor.styles.filter((s) => s.scoped);
    if (styles.some((s) => s.src || s.lang || s.module || /url\(|@import|v-bind\(/i.test(s.content)))
        throw Error('This scoped stylesheet depends on the page.');
    const updated = patchEntry(entry, edits).code;
    let body = updated.slice(site.start, end + updated.length - source.length);
    const declared = declaredProps(source);
    const pass = new Set<string>();
    const defaults = new Map<string, string>();
    const replacements: { start: number; end: number; text: string }[] = [];
    function check(n: TemplateChildNode) {
        if (n.type === 5) {
            const prop = n.content.loc.source.trim();
            if (
                ! Object.hasOwn(declared, prop) ||
                ! group.some((s) => s.element?.text?.kind === 'prop' && s.element.text.key === prop)
            )
                throw Error('Only direct page prop bindings can move into a component.');
            pass.add(prop);
        } else if (n.type === 1) {
            if (
                n.tagType !== 0 ||
                ! /^[a-z][a-z0-9]*$/.test(n.tag) ||
                /^(script|style|template|slot|textarea|pre|input|select|option)$/.test(n.tag) ||
                n.props.some(
                    (p) =>
                        p.type !== 6 ||
                        /^(?:on|ref|key$|id$|v-)/i.test(p.name) ||
                        (/^(?:src|srcset|poster)$/i.test(p.name) &&
                            ! /^https?:/.test(p.value?.content ?? '')),
                )
            )
                throw Error('Choose static HTML without directives, local assets or nested components.');
            const text = n.children[0];
            if (n.children.length === 1 && text.type === 2 && text.content.trim()) {
                const stem = /^h[1-6]$/.test(n.tag) ? 'title' : n.tag === 'p' ? 'description' : 'label';
                let key: string = stem;
                for (let i = 2; defaults.has(key) || Object.hasOwn(declared, key); i ++) key = stem + i;
                defaults.set(key, text.content);
                replacements.push({
                    start: text.loc.start.offset,
                    end: text.loc.end.offset,
                    text: '{{ ' + key + ' }}',
                });
            }
            n.children.forEach(check);
        }
    }
    const nodes = parse(body).children;
    if (nodes.length !== 1 || nodes[0].type !== 1) throw Error('Select one complete HTML element.');
    check(nodes[0]);
    for (const r of replacements.reverse()) body = body.slice(0, r.start) + r.text + body.slice(r.end);
    const fields = [
        ...[...pass].map((k) => k + '?: ' + declared[k]),
        ...[...defaults.keys()].map((k) => k + '?: string'),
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
    const css = styles.map((s) => '\n<style scoped>' + s.content + '</style>\n').join('');
    const code = setup + '<template>\n    ' + body + '\n</template>\n' + css;
    const tag = '<' + name + [...pass].map((k) => ' :' + k + '="' + k + '"').join('') + ' />';
    return { code, tag };
}
