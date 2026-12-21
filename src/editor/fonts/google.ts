import { googleUrl } from '../../core/googleFonts';

interface Face {
    url: string;
    descriptors: FontFaceDescriptors;
}

const sheets = new Map<string, Promise<Face[]>>();

async function stylesheet(url: string): Promise<Face[]> {
    const response = await fetch(url, { credentials: 'omit', referrerPolicy: 'no-referrer' });

    if (! response.ok) {
        throw new Error('Font stylesheet unavailable');
    }

    const sheet = new CSSStyleSheet();
    sheet.replaceSync(await response.text());
    const faces: Face[] = [];

    for (const rule of sheet.cssRules) {
        if (! (rule instanceof CSSFontFaceRule)) {
            continue;
        }

        const style = rule.style;
        const file = /url\(["']?(https:\/\/fonts\.gstatic\.com\/[^"')\s]+)/.exec(
            style.getPropertyValue('src'),
        )?.[1];

        if (file) {
            faces.push({
                url: file,
                descriptors: {
                    weight: style.fontWeight,
                    style: style.fontStyle,
                    unicodeRange: style.getPropertyValue('unicode-range') || 'U+0-10FFFF',
                    display: 'swap',
                },
            });
        }
    }

    if (! faces.length) {
        throw new Error('No matching font files');
    }

    return faces;
}

function googleFaces(url: string): Promise<Face[]> {
    const existing = sheets.get(url);

    if (existing) {
        return existing;
    }

    const request = stylesheet(url).catch((error) => {
        sheets.delete(url);
        throw error;
    });
    sheets.set(url, request);

    return request;
}

const registered = new Set<string>();

// The browser chooses the subsets it needs as samples scroll into view.
export function showFont(name: string, weight: number, italic: boolean): void {
    const url = googleUrl(name, weight, italic);

    if (! url || registered.has(url)) {
        return;
    }

    registered.add(url);
    void googleFaces(url)
        .then((faces) => {
            for (const { url: file, descriptors } of faces) {
                const face = new FontFace(name, 'url("' + file + '")', descriptors);
                document.fonts.add(face);
                face.loaded.catch(() => {
                    document.fonts.delete(face);
                    registered.delete(url);
                });
            }
        })
        .catch(() => registered.delete(url));
}

function containsText(range: string, text: string): boolean {
    const characters = [...new Set(text)].map((character) => character.codePointAt(0)!);

    return range.split(',').some((part) => {
        const [start, end = start] = part.trim().slice(2).split('-');
        const min = parseInt(start, 16);
        const max = parseInt(end, 16);

        return characters.some((code) => code >= min && code <= max);
    });
}

const files = new Map<string, Promise<ArrayBuffer>>();

async function download(url: string): Promise<ArrayBuffer> {
    const response = await fetch(url, { credentials: 'omit', referrerPolicy: 'no-referrer' });

    if (! response.ok) {
        throw new Error('Font unavailable');
    }

    return response.arrayBuffer();
}

// Sandboxed projects have no network access. Only the editor fetches files
// from the catalogue. Project text stays here and is never part of a URL.
export async function sendFont(
    target: Window,
    name: string,
    url: string,
    text: string,
    sent: Set<string>,
): Promise<void> {
    const faces = await googleFaces(url);

    for (const face of faces) {
        const key = url + face.url;

        if (
            sent.has(key) ||
            ! containsText(face.descriptors.unicodeRange ?? 'U+0-10FFFF', text || ' ')
        ) {
            continue;
        }

        sent.add(key);

        try {
            const data = files.get(face.url) ?? download(face.url);
            files.set(face.url, data);
            target.postMessage(
                { action: 'font', name, data: await data, descriptors: face.descriptors },
                '*',
            );
        } catch {
            files.delete(face.url);
            sent.delete(key);
        }
    }
}
