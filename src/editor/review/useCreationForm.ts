import { computed, type ComputedRef, type Ref, ref, shallowRef, watch } from 'vue';

import { browserKey } from '../../core/browserStorage.ts';
import {
    type ComponentInputs,
    type Creation,
    creationKey,
    projectFolders,
    reactExtension,
} from '../../core/creation';
import { unusedNames } from '../../core/creationDrafts';
import { copy, type Layer, type Page } from '../../core/model';
import { errorMessage } from '../../core/utilities';
import { isReact } from '../../frameworks/adapter.ts';
import { isolate } from '../../frameworks/shared/export';
import { type Catalog, loadInputs } from '../preview/vite';
import { newCreationForm, restoreCreationForm } from './creationForm';
import { insertionFields, type PageInsertion, usePageInsertion } from './usePageInsertion';

export interface CreationContext {
    react?: boolean;
    catalog: Catalog;
    page: Page;
    selected?: Layer;
    canvasId: string;
    anchor?: Creation['insert'];
}

export interface CreationDraft {
    storageKey: string;
    baseKey: string;
    paths: string[];
    pages: string[];
    components: string[];
    available: Catalog['entries'];
    frames: Layer[];
    reactProject: boolean;
    form: Ref<ReturnType<typeof newCreationForm>>;
    extension: ComputedRef<string>;
    target: PageInsertion;
    inputs: Ref<ComponentInputs | undefined>;
    values: Ref<Record<string, string | boolean | number>>;
    slots: Ref<Record<string, string>>;
    restored: Ref<boolean>;
    snapshot: Ref<Page | undefined>;
    snapshotId: string;
    showingSnapshot: ComputedRef<boolean>;
    warning: Ref<string>;
    hasPage: ComputedRef<boolean>;
    hasComponent: ComputedRef<boolean>;
    frame: ComputedRef<Layer | undefined>;
    design: ComputedRef<Creation>;
    problem: ComputedRef<string>;
    saved: Ref<boolean>;
    reset: () => void;
    load: (creation: Creation) => void;
    toggleProp: (name: string, type: string, on: boolean) => void;
    setSlot: (name: string, value: string) => void;
    clearInputs: () => void;
}

export function useCreationForm(props: CreationContext, failure: Ref<string>): CreationDraft {
    const project = props.catalog;
    const pages = projectFolders(project.folders, 'page');
    const components = projectFolders(project.folders, 'component');
    const paths = project.entries.map((entry) => entry.path.slice(project.name.length + 1));
    const reactProject = props.anchor
        ? isReact(props.anchor.path)
        : props.react ||
          (! paths.some((path) => path.endsWith('.vue')) &&
              (paths.some(isReact) || !! project.stack?.includes('React')));
    const initialExtension = reactProject
        ? (props.anchor?.path.slice(-4) ?? reactExtension(paths))
        : '.vue';
    const available = project.entries.filter(
        (entry) =>
            entry.type === 'component' &&
            (reactProject
                ? isReact(entry.path)
                : entry.path.endsWith('.vue') && /(^|\/)components\//i.test(entry.path)),
    );
    const frames = props.page.nodes.filter((layer) => layer.kind === 'frame');
    const chosen = props.selected?.kind === 'frame' ? props.selected : undefined;
    const baseKey = browserKey('creation.') + project.id + (reactProject ? '.react' : '');
    const storageKey =
        baseKey +
        (props.canvasId === 'playground' ? '' : '.' + props.canvasId) +
        (props.anchor ? '.insertion' : '');
    const defaults = { pages, components, paths, initialExtension, chosen };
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
    const target = usePageInsertion(project, props.page, form, reactProject);
    const { insertion, problem: insertionProblem } = target;
    const inputs = shallowRef<ComponentInputs>();
    const inputError = ref('');
    const values = ref<Record<string, string | boolean | number>>({});
    const slots = ref<Record<string, string>>({});

    function toggleProp(name: string, type: string, on: boolean): void {
        if (! on) {
            delete values.value[name];
        } else {
            const fallback = type === 'number' ? 0 : false;
            values.value[name] = type === 'string' ? '' : fallback;
        }
    }

    function setSlot(name: string, value: string): void {
        if (value) {
            slots.value[name] = value;
        } else {
            delete slots.value[name];
        }
    }

    function clearInputs(): void {
        values.value = {};
        slots.value = {};
    }

    const restored = ref(false);
    const snapshot = shallowRef<Page>();
    const snapshotId = 'saved-frame';
    const showingSnapshot = computed(() => form.value.frame === snapshotId && !! snapshot.value);
    const warning = ref('');

    function load(creation: Creation): void {
        const spec = unusedNames(creation, paths);
        warning.value =
            spec.page !== creation.page || spec.component !== creation.component
                ? 'Some names were taken. Suggested new filenames are shown below.'
                : '';
        values.value = copy(spec.values ?? {});
        slots.value = copy(spec.slots ?? {});
        snapshot.value = spec.frame;
        form.value = restoreCreationForm(spec, defaults, snapshotId);
        restored.value = false;
    }

    try {
        const raw = localStorage.getItem(storageKey);

        if (raw) {
            const saved = { ...insertionFields(), extension: initialExtension, ...JSON.parse(raw) };

            if (
                Object.keys(form.value).every((key) => typeof saved[key] === 'string') &&
                ['Both', 'Page', 'Component'].includes(saved.mode)
            ) {
                if (saved.frame === snapshotId && saved.snapshot?.nodes?.[0]) {
                    snapshot.value = saved.snapshot;
                }

                values.value = saved.values ?? {};
                slots.value = saved.slots ?? {};
                delete saved.slots;
                delete saved.values;
                delete saved.snapshot;
                form.value = saved;
                restored.value = true;
            }
        }
    } catch {
        /* Browser storage is optional. */
    }

    if (props.anchor) {
        const same =
            props.anchor.path === form.value.intoPage &&
            props.anchor.id === form.value.intoLayer &&
            props.anchor.version === form.value.intoVersion;
        form.value.mode = 'Component';

        if (! same) {
            Object.assign(form.value, insertionFields(props.anchor));
        }
    }

    const hasPage = computed(() => form.value.mode !== 'Component');
    const hasComponent = computed(() => form.value.mode !== 'Page');
    watch(
        () => form.value.include,
        async (path, _, cleanup) => {
            inputs.value = undefined;
            inputError.value = '';

            if (! path) {
                return;
            }

            let stale = false;
            cleanup(() => (stale = true));

            try {
                const result = await loadInputs(project, path);

                if (! stale) {
                    inputs.value = result;
                }
            } catch (error) {
                if (! stale) {
                    inputError.value = errorMessage(error);
                }
            }
        },
        { immediate: true },
    );
    const frame = computed(() =>
        hasComponent.value && form.value.frame
            ? frames.find((layer) => layer.id === form.value.frame)
            : undefined,
    );
    const design = computed<Creation>(() => {
        const {
            heading,
            title,
            description,
            accent,
            pageFolder,
            componentFolder,
            page,
            component,
            include,
        } = form.value;
        const selected = frame.value && isolate(props.page, frame.value.id);
        const canvas =
            hasComponent.value && showingSnapshot.value
                ? copy(snapshot.value!)
                : selected &&
                  copy({
                      serial: selected.serial,
                      nodes: selected.nodes,
                      tokens: selected.tokens,
                      metrics: selected.metrics,
                  });

        if (canvas) {
            for (const layer of canvas.nodes) {
                if (layer.source) {
                    delete layer.source.stylesheet;
                }
            }
        }

        return {
            heading,
            title,
            description,
            accent,
            page: hasPage.value ? pageFolder + '/' + page.trim() + extension.value : undefined,
            component: hasComponent.value
                ? componentFolder + '/' + component.trim() + extension.value
                : undefined,
            include: hasPage.value && include ? include : undefined,
            values:
                hasPage.value && include && Object.keys(values.value).length
                    ? values.value
                    : undefined,
            slots:
                hasPage.value && include && Object.keys(slots.value).length
                    ? slots.value
                    : undefined,
            frame: canvas,
            insert: insertion.value,
        };
    });
    const problem = computed(() => {
        const formValues = form.value;

        if (insertionProblem.value) {
            return insertionProblem.value;
        }

        if (
            (hasPage.value && ! pages.includes(formValues.pageFolder)) ||
            (hasComponent.value && ! components.includes(formValues.componentFolder))
        ) {
            return 'Choose an existing project folder for each file.';
        }

        if (hasPage.value && formValues.include) {
            if (inputError.value) {
                return inputError.value;
            }

            if (! inputs.value) {
                return 'Reading component inputs…';
            }

            const missing = inputs.value.required.find((key) => ! (key in values.value));

            if (missing) {
                return Object.hasOwn(inputs.value.props, missing)
                    ? 'Set the required ' + missing + ' prop.'
                    : 'Required prop ' +
                          missing +
                          ' needs an unsupported value. Choose a different component.';
            }
        }

        if (hasComponent.value && formValues.frame && ! showingSnapshot.value && ! frame.value) {
            return 'The original frame is missing. Choose another frame.';
        }

        for (const name of [
            hasPage.value && formValues.page,
            hasComponent.value && formValues.component,
        ]) {
            if (name !== false && ! /^[A-Z][a-zA-Z0-9]*$/.test(name.trim())) {
                return (
                    'Use a name like StudioGuide, without the ' + extension.value + ' extension.'
                );
            }
        }

        for (const path of [design.value.page, design.value.component]) {
            if (
                path &&
                paths.some((currentPath) => creationKey(path) === creationKey(currentPath))
            ) {
                return path + ' already exists. Choose another name.';
            }
        }

        return '';
    });
    const saved = ref(true);

    function reset(): void {
        clearInputs();
        snapshot.value = undefined;
        warning.value = '';
        form.value = newCreationForm(defaults);
        restored.value = false;
        failure.value = '';
    }

    watch(
        [form, values, slots],
        () => {
            failure.value = '';

            try {
                localStorage.setItem(
                    storageKey,
                    JSON.stringify({
                        ...form.value,
                        values: values.value,
                        slots: slots.value,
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
        pages,
        components,
        available,
        frames,
        reactProject,
        form,
        extension,
        target,
        inputs,
        values,
        slots,
        restored,
        snapshot,
        snapshotId,
        showingSnapshot,
        warning,
        hasPage,
        hasComponent,
        frame,
        design,
        problem,
        saved,
        reset,
        load,
        toggleProp,
        setSlot,
        clearInputs,
    };
}
