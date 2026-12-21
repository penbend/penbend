import { inject, type InjectionKey } from 'vue';

import { googleUrl } from '../../core/googleFonts';
import { family } from '../../core/typography';
import { sendFont } from './google';

import type { Ref } from 'vue';

export const chosenFonts: InjectionKey<Set<string>> = Symbol('chosenFonts');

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

            const weight = Math.round(Number(item.weight) / 100) * 100;
            const url = googleUrl(name, weight, item.italic === true);

            if (url) {
                void sendFont(target, name, url, item.text.slice(0, 2048), sent).catch(() => {
                    // Keep the CSS fallback when offline.
                });
            }
        }
    }

    return update;
}
