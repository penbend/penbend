import { computed, type ComputedRef, type Ref, ref, watch } from 'vue';

import { mostCanvases } from '../core/canvasFiles';
import { localCatalog } from './preview/vite';

export interface PageImport {
    isOpen: Ref<boolean>;
    hasPages: ComputedRef<boolean>;
    // How many canvases the design can still get.
    room: ComputedRef<number>;
}

// A project that a person just connected starts with a choice of its pages. A design in use does
// not ask for it.
export function usePageImport(isNew: () => boolean, used: () => number): PageImport {
    const isOpen = ref(false);
    let isOffered = false;
    const hasPages = computed(
        () => localCatalog.value?.entries.some(({ type }) => type === 'page') ?? false,
    );
    watch(
        hasPages,
        (found) => {
            if (found && ! isOffered && isNew()) {
                isOffered = true;
                isOpen.value = true;
            }
        },
        { immediate: true, flush: 'post' },
    );

    const room = computed(() => mostCanvases - used());

    return { isOpen, hasPages, room };
}
