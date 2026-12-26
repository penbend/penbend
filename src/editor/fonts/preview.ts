import { inject, type InjectionKey } from 'vue';

import { googleUrl } from '../../core/googleFonts';
import { family } from '../../core/typography';
import { sendFont } from './google';

import type { Ref } from 'vue';

// The fonts that a preview can ask for, with the addresses that a project uses for them.
export const chosenFonts: InjectionKey<Map<string, string[]>> = Symbol('chosenFonts');

export function usePreviewFonts(
    frame: Ref<HTMLIFrameElement | undefined>,
): (message: MessageEvent['data']) => void {
    const allowed = inject(chosenFonts);
    const sent = new Set<string>();

    function update(message: MessageEvent['data']): void {
        if (Array.isArray(message.fields)) {
            sent.clear();
        }

        const target = frame.value?.contentWindow;

        if (! target || ! allowed?.size || ! Array.isArray(message.fonts)) {
            return;
        }

        for (const item of message.fonts.slice(0, 100)) {
            if (
                typeof item?.family !== 'string' ||
                item.family.length > 240 ||
                typeof item.weight !== 'string' ||
                typeof item.text !== 'string'
            ) {
                continue;
            }

            const name = family(item.family);

            if (! allowed.has(name)) {
                continue;
            }

            const weight = Number(item.weight);
            const italic = item.italic === true;
            const wanted = { name, weight, italic, text: item.text.slice(0, 2048) };
            // The project can use another version of a font than the one that the editor offers.
            const own = allowed.get(name)!;
            const urls = own.length
                ? own
                : [googleUrl(name, Math.round(weight / 100) * 100, italic)];

            for (const url of urls) {
                if (url) {
                    void sendFont(target, url, wanted, sent).catch(() => {
                        // Keep the CSS fallback when offline.
                    });
                }
            }
        }
    }

    return update;
}
