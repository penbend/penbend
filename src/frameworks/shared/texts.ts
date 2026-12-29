import { encode } from '../../core/encode.ts';

import type { ClassEdit, ClassPlace } from '../../core/utilities.ts';
import type { Site } from './nested.ts';

// One place in the code that holds a fixed text, without its quotes and outer spaces.
export interface TextPlace {
    // Another file of the project. A place in the component itself has no path.
    path?: string;
    start: number;
    end: number;
    value: string;
    // The quote of a script string. Markup has none.
    quote?: string;
    // A script string inside a Vue template also needs HTML entities.
    encoded?: boolean;
    // Translations have their own syntax for values and plurals.
    translation?: boolean;
}

// One part of a visible text: a fixed text or one expression. An expression can
// have several places, for example one for each branch of a choice.
export interface SiteText {
    // $text is the content, $slot-name a named slot and $attr-name an attribute.
    key: string;
    start: number;
    end: number;
    // The component's own prop that supplies this text.
    prop?: string;
    places: TextPlace[];
}

export interface FileEdit {
    path?: string;
    start: number;
    end: number;
    text: string;
}

export function validText(value: unknown): value is string {
    return (
        typeof value === 'string' &&
        value.length <= 2000 &&
        !! value.trim() &&
        ! /[\0\n\r]/.test(value)
    );
}

// The value loses its outer spaces, so the place must leave them in the code too.
// Markup can write a space as an entity, and a script string as an escape.
const markupSpace = String.raw`(?:\s|&(?:nbsp|ensp|emsp|thinsp|#160|#[xX][aA]0);)+`;
const scriptSpace = String.raw`(?:\s|(?<!\\)\\(?:[nrt]|x[aA]0|u00[aA]0))+`;

export function textPlace(
    source: string,
    start: number,
    end: number,
    value: string,
    details: Partial<TextPlace> = {},
): TextPlace {
    const raw = source.slice(start, end);
    const space = details.quote ? scriptSpace : markupSpace;
    const [before, after] = ['^' + space, space + '$'].map(
        (pattern) => raw.match(pattern)?.[0].length ?? 0,
    );

    return {
        ...details,
        start: start + before,
        end: end - after,
        value: value.trim(),
    };
}

// Number the parts of one text: $text, $text.1, $text.2.
// The places of texts that belong to another layer now.
const reserved = new WeakMap<Site, Map<string, number>>();

export function reserveTexts(site: Site, prefix: string, count: number): void {
    const counts = reserved.get(site) ?? new Map<string, number>();
    counts.set(prefix, (counts.get(prefix) ?? 0) + count);
    reserved.set(site, counts);
}

export function addText(site: Site, prefix: string, text: Omit<SiteText, 'key'>): SiteText {
    site.texts ??= [];
    const count =
        site.texts.filter(({ key }) => key.split('.')[0] === prefix).length +
        (reserved.get(site)?.get(prefix) ?? 0);
    const added = { ...text, key: prefix + (count ? '.' + count : '') };
    site.texts.push(added);

    return added;
}

export function placeFor(site: Site, key: string): TextPlace | undefined {
    const [name, index = '0'] = key.split(':');

    return site.texts?.find((text) => text.key === name)?.places[Number(index)];
}

// A template change can remove a text that still has a draft.
export function keepsTexts(site: Site | undefined, edits: Record<string, unknown> = {}): boolean {
    return Object.keys(edits).every((key) => {
        return ! key.startsWith('$') || (!! site && !! placeFor(site, key));
    });
}

// Two layers can show the same text from one place in the code.
export function placeAddress({ path = '', start }: TextPlace): string {
    return path + ':' + start;
}

// Text that stands in the markup itself, so a layer can move next to it.
export function markupText(site: Site, key = '$text'): TextPlace | undefined {
    const text = site.texts?.find((item) => item.key === key);
    const place = text?.places[0];

    return place && ! place.path && text.start <= place.start && place.end <= text.end
        ? place
        : undefined;
}

// Find the one place that holds the shown text. A second place with the same
// text makes the choice unsafe, so the edit then stays in the design.
export function placeKey(
    text: SiteText,
    shown: string,
    edits: Record<string, unknown> = {},
): string | undefined {
    const options = text.places.map(({ value }, index) => ({
        key: text.key + (index ? ':' + index : ''),
        value,
    }));
    const original = options.filter((option) => option.value === shown);
    const matches = original.length
        ? original
        : options.filter((option) => edits[option.key] === shown);

    return matches.length === 1 ? matches[0].key : undefined;
}

function scriptText(value: string, quote: string): string {
    const text = JSON.stringify(value)
        .slice(1, -1)
        .replaceAll('\\"', '"')
        .replaceAll(quote, '\\' + quote)
        .replaceAll('</', '<\\/');

    return quote === '`' ? text.replaceAll('${', '\\${') : text;
}

export function writeText(place: TextPlace, value: string): FileEdit {
    const { path, start, end, quote, encoded, translation } = place;

    if (translation && /[{}@|]/.test(value)) {
        throw new Error('A translation cannot contain the characters { } @ and |.');
    }

    let text = value;

    if (quote) {
        text = scriptText(value, quote);
    }

    if (encoded) {
        text = encode(text.replaceAll('}}', '}\\u007d'));
    } else if (! quote) {
        text = encode(text).replaceAll('{', '&#123;').replaceAll('}', '&#125;');
    }

    return { path, start, end, text };
}

// Change the classes of one place. The other ones keep their code, also with an escaped character.
export function writeClasses(
    source: string,
    { path, start, end, quote, encoded, isNew }: ClassPlace,
    edits: Pick<ClassEdit, 'from' | 'to'>[],
    attribute: string,
): FileEdit {
    const write = quote && ! encoded ? (name: string) => name : encode;
    const replaced = new Map(edits.map(({ from, to }) => [from, write(to)]));
    const names = source.slice(start, end);

    if (edits.some(({ from }) => from && ! names.split(/\s+/).includes(from))) {
        throw new Error('Unsupported Tailwind utility. Reset the draft or refresh previews.');
    }

    const added = edits.filter(({ from }) => ! from).map(({ to }) => write(to));
    const kept = names.replace(/\S+/g, (name) => replaced.get(name) ?? name);
    const text = added.length ? [kept.trimEnd(), ...added].filter(Boolean).join(' ') : kept;

    return { path, start, end, text: isNew ? ` ${attribute}="${text}"` : text };
}

export function applyEdits(source: string, edits: FileEdit[]): string {
    let code = source;

    for (const edit of [...edits].sort((first, second) => second.start - first.start)) {
        code = code.slice(0, edit.start) + edit.text + code.slice(edit.end);
    }

    return code;
}
