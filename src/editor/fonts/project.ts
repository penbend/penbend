import { computed, type ComputedRef, type InjectionKey, provide, watchEffect } from 'vue';

import { googleFonts, isGoogleFont } from '../../core/googleFonts';
import { family, validFont } from '../../core/typography';
import { sandboxStyles } from '../preview/document';
import { childViews, type Preview, previewFor } from '../preview/session';
import { showFont } from './google';
import { chosenFonts } from './preview';

import type { Instance, Layer, Page } from '../../core/model';

export interface FontOption {
    name: string;
    value: string;
    sample: string;
    embedded?: boolean;
}

export const projectFonts: InjectionKey<ComputedRef<FontOption[]>> = Symbol('projectFonts');

function fontValue(name: string): string {
    return validFont(name) ? name : '\'' + name + '\'';
}

const generic = ['system-ui', 'sans-serif', 'serif', 'monospace'];
const catalogue = [...generic, ...googleFonts].map((name) => {
    const value = fontValue(name);

    return { name, value, sample: value };
});

export function choices(project: FontOption[]): FontOption[] {
    const local = new Set(project.map((font) => font.name.toLowerCase()));

    return project.concat(catalogue.filter((item) => ! local.has(item.name.toLowerCase())));
}

export function newFonts(source?: Instance): string[] {
    if (! source?.nested) {
        return [];
    }

    const styles = fontsFor(source);
    const names = new Set<string>();

    for (const edit of Object.values(source.nested)) {
        const value = edit['font-family'];

        if (typeof value !== 'string' || value.includes(',')) {
            continue;
        }

        const name = family(value);

        if (isGoogleFont(name) && ! styles?.google.has(name) && ! styles?.names.has(name)) {
            names.add(name);
        }
    }

    return [...names];
}

export function useProjectFonts(
    selected: ComputedRef<Layer | undefined>,
    page: ComputedRef<Page>,
): void {
    const chosen = new Map<string, string[]>();
    provide(chosenFonts, chosen);

    const styles = computed((previous?: ProjectStyles[]) => {
        const sources = new Map<string, ProjectStyles>();

        for (const layer of page.value.nodes) {
            const source = layer.source;
            const css = source && previewFor(source)?.fontStyles;

            if (source && css && ! sources.has(css)) {
                const fonts = fontsFor(source);

                if (fonts) {
                    sources.set(css, fonts);
                }
            }
        }

        const next = [...sources.values()];

        if (
            previous?.length === next.length &&
            previous.every((item, index) => next[index] === item)
        ) {
            return previous;
        }

        return next;
    });

    watchEffect((cleanup) => {
        for (const style of styles.value) {
            for (const [name, urls] of style.imported) {
                chosen.set(name, [...new Set([...(chosen.get(name) ?? []), ...urls])]);
            }
        }

        const embedded = styles.value.flatMap((style) => style.faces);

        for (const face of embedded) {
            document.fonts.add(face);
        }

        cleanup(() => {
            for (const face of embedded) {
                document.fonts.delete(face);
            }
        });
    });

    watchEffect(() => {
        const current = page.value;

        for (const layer of [...current.nodes, ...(current.definitions ?? [])]) {
            if (layer.kind === 'text') {
                const name = family(layer.font);

                if (
                    ! layer.font.includes(',') &&
                    ! styles.value.some((style) => style.names.has(name))
                ) {
                    showFont(name, layer.weight, !! layer.italic);
                }
            }

            for (const edits of Object.values(layer.source?.nested ?? {})) {
                const value = edits['font-family'];

                if (typeof value === 'string' && isGoogleFont(family(value))) {
                    const name = family(value);
                    chosen.set(name, chosen.get(name) ?? []);
                }
            }
        }
    });

    provide(
        projectFonts,
        computed(() => {
            const options = new Map<string, FontOption>();
            const source = selected.value?.source;
            const layers = source ? [selected.value!] : page.value.nodes;

            function add(value: string, token?: string): void {
                const name = family(value);

                if (! name || ! validFont(value) || /^(inherit|initial|revert|unset)$/.test(name)) {
                    return;
                }

                const key = token ?? name.toLowerCase();

                if (! options.has(key)) {
                    options.set(key, {
                        name: token ?? name,
                        value: token ? 'var(' + token + ')' : value,
                        sample: value,
                        embedded: styles.value.some((style) => style.names.has(name)),
                    });
                }
            }

            const selectedStyles = source && fontsFor(source);

            for (const style of selectedStyles ? [selectedStyles] : styles.value) {
                for (const name of style.google) {
                    add(fontValue(name));
                }

                for (const name of style.names) {
                    add(fontValue(name));
                }

                for (const [name, value] of style.tokens) {
                    add(value, source ? name : undefined);
                }
            }

            for (const layer of layers) {
                if (layer.kind === 'text') {
                    add(layer.font);
                }

                if (! layer.source) {
                    continue;
                }

                const preview = previewFor(layer.source);

                for (const [name, token] of Object.entries(preview?.theme?.design ?? {})) {
                    if (/^--font-(?!size-|weight-)/.test(name)) {
                        add(token.value, source ? name : undefined);
                    }
                }

                for (const child of childViews.get(layer.id) ?? []) {
                    const font = child.element?.style['font-family'];

                    if (font) {
                        add(font);
                    }
                }
            }

            return [...options.values()];
        }),
    );
}

interface ProjectStyles {
    google: Set<string>;
    // The fonts that the project gets from Google, with the addresses in its styles.
    imported: Map<string, string[]>;
    names: Set<string>;
    tokens: Map<string, string>;
    faces: FontFace[];
}

const parsed = new WeakMap<Preview, ProjectStyles>();

function fontsFor(source: Instance): ProjectStyles | undefined {
    const preview = previewFor(source);

    if (! preview?.fontStyles) {
        return;
    }

    const cached = parsed.get(preview);

    if (cached) {
        return cached;
    }

    const styles = readFonts(preview.fontStyles);
    parsed.set(preview, styles);

    return styles;
}

// Inspect detached CSS. Only embedded font data may cross into the host.
function readFonts(css: string): ProjectStyles {
    const sheet = new CSSStyleSheet();
    const imported = new Map<string, string[]>();
    sheet.replaceSync(sandboxStyles(css, imported));
    const google = new Set([...imported.keys()].filter(isGoogleFont));
    const names = new Set<string>();
    const tokens = new Map<string, string>();
    const faces: FontFace[] = [];

    function visit(rules: CSSRuleList): void {
        for (const rule of rules) {
            if (rule instanceof CSSGroupingRule) {
                visit(rule.cssRules);
            }

            if (rule instanceof CSSFontFaceRule) {
                const style = rule.style;
                const name = family(style.fontFamily);
                names.add(name);
                const data = /^url\("?(data:[\w/+.-]+;base64,[a-zA-Z0-9+/=]+)"?\)/.exec(
                    style.getPropertyValue('src'),
                );

                if (data && validFont(fontValue(name))) {
                    faces.push(
                        new FontFace(name, 'url("' + data[1] + '")', {
                            weight: style.fontWeight || 'normal',
                            style: style.fontStyle || 'normal',
                            unicodeRange: style.getPropertyValue('unicode-range') || 'U+0-10FFFF',
                        }),
                    );
                }
            }

            if (rule instanceof CSSStyleRule) {
                for (const property of rule.style) {
                    if (/^--font-(?!size-|weight-)/.test(property)) {
                        tokens.set(property, rule.style.getPropertyValue(property).trim());
                    }
                }
            }
        }
    }

    visit(sheet.cssRules);

    return { names, tokens, faces, google, imported };
}
