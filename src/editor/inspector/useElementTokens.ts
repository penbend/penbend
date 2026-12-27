import { provide } from 'vue';

import { type DesignToken, fitsStyle } from '../../core/theme';
import { lengthOf, plainName } from '../../core/utilities';
import { fieldTokens, type TokenChoice } from '../controls';
import { isToken, type StyleChanges } from './styleEdits';

import type { PropValue } from '../../core/model';
import type { Utility } from '../../core/utilities';

interface ElementTokens {
    // The tokens of the project that are not a color.
    tokens: () => Record<string, DesignToken>;
    // The classes that can set this style at the current breakpoint.
    fieldOf: (property: string) => Utility | undefined;
    // The style as the code or the design writes it.
    sourceOf: (property: string) => string | undefined;
    values: () => Record<string, PropValue>;
    spacing: () => number | undefined;
    save: (changes?: StyleChanges, preview?: boolean) => void;
    saveClass: (changes?: StyleChanges, preview?: boolean) => void;
}

const classPrefix = 'class:';

// One field can set all sides.
function edges(property: string): string[] {
    return property === 'padding' || property === 'margin'
        ? ['top', 'right', 'bottom', 'left'].map((side) => property + '-' + side)
        : [property];
}

// Give each field of an element the tokens that fit it: first those of the project, and in a search
// also the steps of Tailwind.
export function useElementTokens(element: ElementTokens): void {
    function own(property: string): TokenChoice[] {
        return Object.entries(element.tokens())
            .filter(([name]) => fitsStyle(name, property))
            .map(([name, { shown }]) => ({
                name: name.slice(2),
                value: 'var(' + name + ')',
                // The parts of a shadow say nothing in a list.
                shown: shown.length > 16 ? '' : shown,
            }))
            .sort((first, second) => parseFloat(first.shown) - parseFloat(second.shown) || 0);
    }

    function more(property: string): TokenChoice[] {
        const field = property === 'opacity' ? undefined : element.fieldOf(property);

        return (field?.choices ?? []).flatMap((choice) => {
            const name = plainName(choice);
            const compiled = field!.compiled?.[name];
            const token = field!.tokens?.[name]?.slice(4, -1);

            if (! compiled || choice.endsWith('!') || (token && token in element.tokens())) {
                return [];
            }

            const size = lengthOf(compiled, { rem: field!.rootSize, step: element.spacing() });
            const isPlain = /^[\d.]+$/.test(compiled);

            if (! Number.isFinite(size) && ! isPlain) {
                return [];
            }

            const shown = isPlain ? compiled : Number(size.toFixed(2)) + 'px';

            return [{ name, value: classPrefix + choice, shown }];
        });
    }

    function link(property: string): string | undefined {
        const source = element.sourceOf(edges(property)[0]);

        if (isToken(source)) {
            return source;
        }

        const field = element.fieldOf(property);
        const current = field && String(element.values()[field.key] ?? field.current);

        return current && (field.tokens?.[plainName(current)] ?? classPrefix + current);
    }

    function changes(property: string, value: string): StyleChanges {
        const own = edges(property).filter((side) => side in element.values());
        const field = element.fieldOf(property)!;

        return {
            ...Object.fromEntries(own.map((side) => [side, undefined])),
            [field.key]: value.slice(classPrefix.length),
        };
    }

    function set(property: string, value: string, preview: boolean): void {
        if (value.startsWith(classPrefix)) {
            element.saveClass(changes(property, value), preview);
        } else {
            element.save(Object.fromEntries(edges(property).map((side) => [side, value])), preview);
        }
    }

    provide(fieldTokens, {
        own,
        more,
        link,
        choose: (property, value) => set(property, value, false),
        preview: (property, value) =>
            value === undefined ? element.save(undefined, true) : set(property, value, true),
    });
}
