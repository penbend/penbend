import { computed, type ComputedRef, provide } from 'vue';

import { compatible, keys, type MetricKey, metricStyles } from '../../core/metrics';
import { type Layer, type Page, themeKey } from '../../core/model';
import { fieldTokens } from '../controls';
import { previewFor } from '../preview/session';

interface DrawingTokens {
    // The colors of the design and of each project on this canvas.
    colors: ComputedRef<Record<string, string>>;
    // The project colors in these changes that the design does not have yet.
    newColors: (changes: Partial<Layer>) => Record<string, string>;
    // The same changes with the color itself, for a preview.
    withColors: (changes: Partial<Layer>) => Partial<Layer>;
}

// A drawn layer is not a part of a project yet. It takes a copy of a token, so that the design also
// works without the project.
export function useDrawingTokens(
    page: () => Page,
    layer: () => Layer,
    // A token holds for each width.
    isBase: () => boolean,
    bind: (key: MetricKey, name: string, value?: number) => void,
): DrawingTokens {
    const sizes = computed(() => {
        const values: Record<string, number> = { ...page().metrics };

        for (const { source } of page().nodes) {
            if (! source?.vite) {
                continue;
            }

            const changed = page().viteTokens?.[themeKey(source)];

            for (const [name, { shown }] of Object.entries(previewFor(source)?.measures ?? {})) {
                const size = /^(\d+(?:\.\d+)?)px$/.exec(changed?.[name] ?? shown);

                if (size && Number(size[1]) <= 9999) {
                    values[name.slice(2)] ??= Number(size[1]);
                }
            }
        }

        return values;
    });
    const projectColors = computed(() => {
        const values: Record<string, string> = {};

        for (const { source } of page().nodes) {
            const colors = source?.vite ? previewFor(source)?.colors : undefined;
            const changed = source && page().viteTokens?.[themeKey(source)];

            for (const [name, color] of Object.entries({ ...colors, ...changed })) {
                // An exported component takes a solid color.
                if (/^#[\da-f]{6}$/i.test(color)) {
                    values[name] ??= color;
                }
            }
        }

        return values;
    });
    const own = computed(() =>
        Object.fromEntries(
            Object.entries(page().tokens).map(([name, value]) => ['--' + name, value]),
        ),
    );
    const colors = computed(() => ({ ...projectColors.value, ...own.value }));

    function newColors(changes: Partial<Layer>): Record<string, string> {
        const names = JSON.stringify(changes).matchAll(/var\((--[\w-]+)\)/g);

        return Object.fromEntries(
            Array.from(names, ([, name]) => name)
                .filter((name) => ! (name in own.value) && name in projectColors.value)
                .map((name) => [name.slice(2), projectColors.value[name]]),
        );
    }

    function withColors(changes: Partial<Layer>): Partial<Layer> {
        let text = JSON.stringify(changes);

        for (const [name, color] of Object.entries(newColors(changes))) {
            text = text.replaceAll('var(--' + name + ')', color);
        }

        return JSON.parse(text);
    }

    function keyOf(property: string): MetricKey | undefined {
        return keys.find((key) => metricStyles[key] === property);
    }

    provide(fieldTokens, {
        own(property) {
            const key = keyOf(property);

            return Object.entries(sizes.value)
                .filter(([name]) => key && isBase() && compatible(key, name))
                .sort(([, first], [, second]) => first - second)
                .map(([name, size]) => ({
                    name,
                    value: 'var(--' + name + ')',
                    shown: size + 'px',
                }));
        },
        more: () => [],
        link(property) {
            const key = keyOf(property);
            const name = key && layer().metricLinks?.[key];

            return name && 'var(--' + name + ')';
        },
        choose(property, value) {
            const name = value.slice(6, -1);
            bind(keyOf(property)!, name, sizes.value[name]);
        },
        // The value goes in one step, so there is nothing to show before it.
        preview: () => undefined,
    });

    return { colors, newColors, withColors };
}
