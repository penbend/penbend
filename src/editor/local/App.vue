<script setup lang="ts">
import { Bug, Check, Folder, Save, SaveAll } from '@lucide/vue';
import {
    defineAsyncComponent,
    h,
    onBeforeUnmount,
    provide,
    ref,
    shallowRef,
    type VNode,
} from 'vue';
import { useI18n } from 'vue-i18n';

import { add } from '../../core/model';
import { Splash, typingField } from '../controls';
import { fileKey } from '../host';
import { previewErrors } from '../preview/session';
import { clearProject, selectedRoot, selectProject } from '../project';
import AgentPanel from './_AgentPanel.vue';
import FilePicker from './_FilePicker.vue';
import { blank, images, type Info, localFile, type Opened, request } from './files';
import Home from './Home.vue';
import { reportAddress } from './report';
import { useAgents } from './useAgents';

const Editor = defineAsyncComponent({
    loader: () => import('../index').then(({ Editor }) => Editor),
    loadingComponent: Splash,
    delay: 0,
});
const loading = ref(true);
const info = shallowRef<Info>();
const picker = ref<InstanceType<typeof FilePicker>>();
const issue = ref('');
const session = ref(0);
const { t } = useI18n();
const holder = shallowRef<ReturnType<typeof localFile>>();

function host(): ReturnType<typeof localFile> {
    return holder.value!;
}

function choose(): void | undefined {
    const name = host().file.name;

    return picker.value?.show(host().conflict.value ? t('localCopyName', { name }) : name);
}

const sourceKey = 'penbend.source';

function switchSource(id: string): void {
    if (selectedRoot.value === id) {
        return;
    }

    sessionStorage.setItem(sourceKey, id);
    selectProject(id);
}

// The home page has no design. A design without a file has an empty path.
const agents = useAgents(
    () => (holder.value ? holder.value.path.value : null),
    () => selectedRoot.value,
);

function agentPanel(): VNode {
    return h(AgentPanel, {
        isSaved: host().path.value !== '',
        onSave: () => void host().save(),
    });
}

provide(fileKey, {
    get file() {
        return host().file;
    },
    get store() {
        return host().store;
    },
    get revision() {
        return host().revision;
    },
    get status() {
        return host().status;
    },
    get conflict() {
        return host().conflict;
    },
    get error() {
        return host().error;
    },
    images,
    slots: { rail: agentPanel },
    agents,
    openDesign: (path) => void openInstead(path),
    leave: () => void host().leave(),
    retry: () => host().retry(),
    saveCopy: choose,
    actions: () => [
        { label: t('localSubmit'), icon: Save, action: () => void host().save() },
        { label: t('localCopy'), icon: SaveAll, action: choose },
        ...info.value!.projects.map(({ id, name }) => ({
            label: name,
            icon: selectedRoot.value === id ? Check : Folder,
            action: () => void switchSource(id),
        })),
        {
            label: t('reportProblem'),
            icon: Bug,
            separator: true,
            action: () => {
                const address = reportAddress({ ...info.value!, errors: previewErrors() });
                window.open(address, '_blank', 'noopener');
            },
        },
    ],
});
const browseProject = ref(false);

function updated(data: Info): void {
    info.value = data;
    clearProject();

    if (! data.projects.some((project) => project.id === selectedRoot.value)) {
        switchSource(data.projects[0]?.id ?? '');
    }
}

function start(id: string): void {
    const source = info.value!.projects.find((project) => project.id === id)!;
    switchSource(id);
    const file = blank();

    if (source.example) {
        const canvas = file.document.canvases[0];
        canvas.name = 'Atlas';
        const layer = add(canvas.page, 'vue', 0, 0);
        Object.assign(layer, {
            name: 'Board',
            w: 1440,
            h: 960,
            source: {
                vite: id,
                path: source.name + '/src/components/Board.vue',
                stylesheet: source.css,
                values: {},
            },
        });
    }

    browseProject.value = ! source.example;
    edit(file);
}

function edit(file: Opened, key?: string): void {
    const root = info.value!.root;

    if (file.path) {
        history.replaceState(null, '', '#file=' + encodeURIComponent(file.path));
    }

    holder.value = localFile(file, root, choose, info.value!.projects, key);
}

async function open(path: string): Promise<void> {
    try {
        edit(await request<Opened>('open', { path }));
    } catch (error) {
        issue.value = (error as Error).message;
    }
}

// The person goes to the design where the agent works.
async function openInstead(path: string): Promise<void> {
    const file = host();

    if (file.path.value && ! (await file.save())) {
        return;
    }

    await open(path);
    session.value++;
}

function recover(key: string): void {
    const { document } = JSON.parse(localStorage.getItem(key)!);
    edit({ ...blank(), document }, key);
}

async function saveAs(path: string): Promise<void> {
    if (await host().save(path)) {
        picker.value?.close();
    } else {
        picker.value?.fail(host().error.value);
    }
}

function shortcut(event: KeyboardEvent): void {
    if (! holder.value || ! (event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== 's') {
        return;
    }

    event.preventDefault();
    event.stopImmediatePropagation();

    if (event.shiftKey) {
        choose();
    } else {
        void host().save();
    }
}

function guard(event: BeforeUnloadEvent): void {
    if (holder.value?.unsaved()) {
        event.preventDefault();
        event.returnValue = true;
    }
}

function refreshFile(): void {
    const file = holder.value;

    function paused(): boolean {
        return (
            file !== holder.value ||
            document.hidden ||
            document.querySelector(':active') !== null ||
            !! typingField()
        );
    }

    void file?.refresh(paused);
}

const refreshTimer = window.setInterval(refreshFile, 1000);
document.addEventListener('visibilitychange', refreshFile);
window.addEventListener('keydown', shortcut, true);
window.addEventListener('beforeunload', guard);
onBeforeUnmount(() => {
    window.clearInterval(refreshTimer);
    document.removeEventListener('visibilitychange', refreshFile);
    holder.value = undefined;
    window.removeEventListener('keydown', shortcut, true);
    window.removeEventListener('beforeunload', guard);
});
request<Info>('info')
    .then(async (data) => {
        info.value = data;
        const current = sessionStorage.getItem(sourceKey);
        selectProject(
            data.projects.find((project) => project.id === current)?.id ??
                data.projects[0]?.id ??
                '',
        );

        if (location.hash.startsWith('#file=')) {
            await open(decodeURIComponent(location.hash.slice(6)));
        }
    })
    .catch((error) => (issue.value = error.message))
    .finally(() => (loading.value = false));
</script>
<template>
  <Splash v-if="loading" />
  <div
    v-if="!loading && !info"
    role="status"
    class="m-auto text-muted"
  >
    {{ issue }}
  </div>
  <Home
    v-if="!loading && info && !holder"
    :info="info"
    :error="issue"
    @update="updated"
    @start="start"
    @create="edit(blank())"
    @open="open"
    @browse="picker?.show()"
    @recover="recover"
  />
  <Editor
    v-if="holder"
    :key="session"
    :browse-project="browseProject"
    @reopen="session++"
  />
  <FilePicker
    v-if="info"
    ref="picker"
    :root="info.root"
    @open="open"
    @save="saveAs"
  />
</template>
