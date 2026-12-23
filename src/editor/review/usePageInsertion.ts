import { computed, type ComputedRef, ref, type Ref, shallowRef, watch } from 'vue';

import { errorMessage } from '../../core/utilities';
import { isReact } from '../../frameworks/adapter.ts';
import { type Catalog, loadTargets } from '../preview/vite';

import type { Creation } from '../../core/creation';
import type { Page } from '../../core/model';

type Insertion = NonNullable<Creation['insert']>;

export function insertionFields(insert?: Insertion): {
    intoPage: string;
    intoLayer: string;
    intoVersion: string;
    placement: 'inside' | 'after' | 'before';
} {
    return {
        intoPage: insert?.path ?? '',
        intoLayer: insert?.id ?? '',
        intoVersion: insert?.version ?? '',
        placement: insert?.placement ?? 'inside',
    };
}

function insertionConflict(
    canvas: Page,
    projectId: string,
    target: string,
):
    | ''
    | 'This page has source edits on the canvas. Apply or reset those edits before inserting a new component.' {
    const dirty = canvas.nodes.some(
        ({ source }) =>
            source?.vite === projectId &&
            source.path === target &&
            (source.structure || Object.keys(source.nested ?? {}).length),
    );

    return dirty
        ? 'This page has source edits on the canvas. Apply or reset those edits before inserting a new component.'
        : '';
}

export interface PageInsertion {
    insertion: ComputedRef<
        | { path: string; version: string; id: string; placement: 'inside' | 'before' | 'after' }
        | undefined
    >;
    layer: ComputedRef<
        { id: string; name: string; line: number; inside: boolean; sibling: boolean } | undefined
    >;
    layers: ComputedRef<
        { id: string; name: string; line: number; inside: boolean; sibling: boolean }[]
    >;
    pagePaths: string[];
    chooseLayer: (id: string) => void;
    choosePage: (value: string) => void;
    problem: ComputedRef<string>;
    draftProblem: (
        target: string,
    ) =>
        | ''
        | 'This page has source edits on the canvas. Apply or reset those edits before inserting a new component.';
}

export function usePageInsertion(
    project: Catalog,
    canvas: Page,
    form: Ref<ReturnType<typeof insertionFields> & { mode: string }>,
    react = false,
): PageInsertion {
    const pagePaths = project.entries
        .filter((entry) => entry.type === 'page' && isReact(entry.path) === react)
        .map((entry) => entry.path.slice(project.name.length + 1));
    const path = computed(() => (form.value.mode === 'Component' ? form.value.intoPage : ''));
    const targets = shallowRef<Awaited<ReturnType<typeof loadTargets>>>();
    const error = ref('');
    const layers = computed(() => targets.value?.layers ?? []);

    function choosePage(value: string): void {
        Object.assign(form.value, insertionFields(), { intoPage: value });
    }

    function chooseLayer(id: string): void {
        const layer = layers.value.find((layer) => layer.id === id);
        form.value.intoLayer = id;
        form.value.intoVersion = targets.value?.version ?? '';
        form.value.placement = layer?.inside ? 'inside' : 'after';
    }

    function draftProblem(
        target: string,
    ):
        | ''
        | 'This page has source edits on the canvas. Apply or reset those edits before inserting a new component.' {
        return insertionConflict(canvas, project.id, project.name + '/' + target);
    }

    watch(
        path,
        async (value, _, cleanup) => {
            targets.value = undefined;
            error.value = '';

            if (! value) {
                return;
            }

            let stale = false;
            cleanup(() => (stale = true));

            try {
                const result = await loadTargets(project, value);

                if (! stale) {
                    targets.value = result;
                }
            } catch (currentError) {
                if (! stale) {
                    error.value = errorMessage(currentError);
                }
            }
        },
        { immediate: true },
    );
    const stale = computed(
        () =>
            !! targets.value &&
            !! form.value.intoVersion &&
            form.value.intoVersion !== targets.value.version,
    );
    const layer = computed(() =>
        stale.value ? undefined : layers.value.find((layer) => layer.id === form.value.intoLayer),
    );
    const problem = computed(() => {
        if (! path.value) {
            return '';
        }

        if (! pagePaths.includes(path.value)) {
            return 'The saved page is unavailable. Choose a different page.';
        }

        if (error.value) {
            return error.value;
        }

        if (! targets.value) {
            return 'Reading page layers…';
        }

        if (draftProblem(path.value)) {
            return draftProblem(path.value);
        }

        if (! layers.value.length) {
            return 'This page has no supported insertion points.';
        }

        if (stale.value) {
            return 'The page changed. Select a layer again to review the latest version.';
        }

        if (! layer.value) {
            return 'Choose a layer on the existing page.';
        }

        if (! (form.value.placement === 'inside' ? layer.value.inside : layer.value.sibling)) {
            return 'Choose a valid position.';
        }

        return '';
    });
    const insertion = computed<Insertion | undefined>(() =>
        path.value
            ? {
                  path: path.value,
                  version: form.value.intoVersion,
                  id: form.value.intoLayer,
                  placement: form.value.placement,
              }
            : undefined,
    );

    return {
        insertion,
        layer,
        layers,
        pagePaths,
        chooseLayer,
        choosePage,
        problem,
        draftProblem,
    };
}
