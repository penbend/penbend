import { computed, type ComputedRef, ref } from 'vue';

interface ReviewFrames {
    allReady: ComputedRef<boolean>;
    waiting: ComputedRef<string>;
    failed: ComputedRef<string>;
    report: (index: number, done: boolean, error: string) => void;
    reset: () => void;
}

// Follow the preview of each file in a review. A preview can fail for a reason outside the
// change, so a failure gives a warning and never stops the review.
export function useReviewFrames(paths: () => string[] | undefined): ReviewFrames {
    const frames = ref<Record<number, { done: boolean; error: string }>>({});

    function names(select: (index: number) => unknown): string {
        return (paths() ?? [])
            .filter((_, index) => select(index))
            .map((path) => path.split('/').at(-1))
            .join(', ');
    }

    const waiting = computed(() => names((index) => ! frames.value[index]?.done));

    return {
        waiting,
        allReady: computed(() => !! paths() && ! waiting.value),
        failed: computed(() => names((index) => frames.value[index]?.error)),
        report(index, done, error) {
            frames.value[index] = { done, error };
        },
        reset() {
            frames.value = {};
        },
    };
}
