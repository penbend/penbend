import { computed, type ComputedRef, type Ref, ref, shallowRef, watch } from 'vue';

import { browserKey } from '../../core/browserStorage.ts';
import { componentFolders, type Creation, creationKey, reactExtension } from '../../core/creation';
import { unusedName } from '../../core/creationDrafts';
import { copy, type Layer, type Page } from '../../core/model';
import { isReact } from '../../frameworks/adapter.ts';
import { isolate } from '../../frameworks/shared/export';
import { newCreationForm, restoreCreationForm } from './creationForm';

import type { Catalog } from '../preview/vite';

export interface CreationContext {
    react?: boolean;
    catalog: Catalog;
    page: Page;
    selected?: Layer;
    canvasId: string;
}

export interface CreationDraft {
    storageKey: string;
    baseKey: string;
    paths: string[];
    components: string[];
    frames: Layer[];
    reactProject: boolean;
    form: Ref<ReturnType<typeof newCreationForm>>;
    extension: ComputedRef<string>;
    restored: Ref<boolean>;
    snapshot: Ref<Page | undefined>;
    snapshotId: string;
    showingSnapshot: ComputedRef<boolean>;
    warning: Ref<string>;
    frame: ComputedRef<Layer | undefined>;
    design: ComputedRef<Creation>;
    problem: ComputedRef<string>;
    saved: Ref<boolean>;
    reset: () => void;
    load: (creation: Creation) => void;
}

export function useCreationForm(props: CreationContext, failure: Ref<string>): CreationDraft {
    const project = props.catalog;
    const components = componentFolders(project.folders);
    const paths = project.entries.map((entry) => entry.path.slice(project.name.length + 1));
    const reactProject =
        props.react ||
        (! paths.some((path) => path.endsWith('.vue')) &&
            (paths.some(isReact) || !! project.stack?.includes('React')));
    const initialExtension = reactProject ? reactExtension(paths) : '.vue';
    const frames = props.page.nodes.filter((layer) => layer.kind === 'frame');
    const chosen = props.selected?.kind === 'frame' ? props.selected : undefined;
    const baseKey = browserKey('creation.') + project.id + (reactProject ? '.react' : '');
    const storageKey = baseKey + (props.canvasId === 'playground' ? '' : '.' + props.canvasId);
    const defaults = { components, paths, initialExtension, chosen };
    const form = ref(newCreationForm(defaults));
    const extension = computed(() => {
        if (reactProject) {
            if (form.value.extension === '.jsx') {
                return '.jsx';
            }

            return '.tsx';
        }

        return '.vue';
    });
    const restored = ref(false);
    const snapshot = shallowRef<Page>();
    const snapshotId = 'saved-frame';
    const showingSnapshot = computed(() => form.value.frame === snapshotId && !! snapshot.value);
    const warning = ref('');

    function load(creation: Creation): void {
        const spec = unusedName(creation, paths);
        warning.value =
            spec.component !== creation.component
                ? 'This name was taken. A new name is shown below.'
                : '';
        snapshot.value = spec.frame;
        form.value = restoreCreationForm(spec, defaults, snapshotId);
        restored.value = false;
    }

    try {
        const raw = localStorage.getItem(storageKey);

        if (raw) {
            const { snapshot: frame, ...saved } = JSON.parse(raw);
            const fields = Object.keys(form.value) as (keyof typeof form.value)[];

            if (fields.every((key) => typeof saved[key] === 'string')) {
                if (saved.frame === snapshotId && frame?.nodes?.[0]) {
                    snapshot.value = frame;
                }

                for (const key of fields) {
                    form.value[key] = saved[key];
                }

                restored.value = true;
            }
        }
    } catch {
        /* Browser storage is optional. */
    }

    const frame = computed(() => frames.find((layer) => layer.id === form.value.frame));

    function drawing(): Page | undefined {
        if (showingSnapshot.value) {
            return copy(snapshot.value!);
        }

        if (! frame.value) {
            return;
        }

        const { serial, nodes, tokens, metrics } = isolate(props.page, frame.value.id);
        const canvas = copy({ serial, nodes, tokens, metrics });

        for (const { source } of canvas.nodes) {
            if (source) {
                delete source.stylesheet;
                delete source.app;
            }
        }

        return canvas;
    }

    const design = computed<Creation>(() => {
        const { title, description, accent, componentFolder, component } = form.value;

        return {
            title,
            description,
            accent,
            component: componentFolder + '/' + component.trim() + extension.value,
            frame: drawing(),
        };
    });
    const problem = computed(() => {
        const { componentFolder, component, frame: selected } = form.value;

        if (! components.includes(componentFolder)) {
            return components.length
                ? 'Choose an existing project folder.'
                : 'This project needs a Components folder for new components.';
        }

        if (selected && ! showingSnapshot.value && ! frame.value) {
            return 'The original frame is missing. Choose another frame.';
        }

        if (! /^[A-Z][a-zA-Z0-9]*$/.test(component.trim())) {
            return 'Use a name like WelcomeCard, without the ' + extension.value + ' extension.';
        }

        const path = design.value.component;

        return paths.some((other) => creationKey(path) === creationKey(other))
            ? path + ' already exists. Choose another name.'
            : '';
    });
    const saved = ref(true);

    function reset(): void {
        snapshot.value = undefined;
        warning.value = '';
        form.value = newCreationForm(defaults);
        restored.value = false;
        failure.value = '';
    }

    watch(
        form,
        () => {
            failure.value = '';

            try {
                localStorage.setItem(
                    storageKey,
                    JSON.stringify({
                        ...form.value,
                        snapshot: showingSnapshot.value ? snapshot.value : undefined,
                    }),
                );
                saved.value = true;
            } catch {
                saved.value = false;
            }
        },
        { deep: true },
    );

    return {
        storageKey,
        baseKey,
        paths,
        components,
        frames,
        reactProject,
        form,
        extension,
        restored,
        snapshot,
        snapshotId,
        showingSnapshot,
        warning,
        frame,
        design,
        problem,
        saved,
        reset,
        load,
    };
}
