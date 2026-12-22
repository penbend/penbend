import { onMounted, onUnmounted, type Ref, ref, watch } from 'vue';

import { pendingViews } from './preview/session';

const longestWait = 10_000;
const opening = ref(true);

function open(): void {
    opening.value = false;
}

// The logo covers the editor until the first previews are complete, once for each
// page load. A preview that does not answer must not keep the editor closed.
export function useOpening(): Ref<boolean> {
    const timer = window.setTimeout(open, longestWait);

    onMounted(() => {
        watch(
            () => pendingViews.size,
            (size) => {
                if (! size) {
                    open();
                }
            },
            { immediate: true, flush: 'post' },
        );
    });
    onUnmounted(() => clearTimeout(timer));

    return opening;
}
