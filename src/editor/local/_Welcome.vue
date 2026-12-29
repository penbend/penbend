<script setup lang="ts">
import { ArrowUpRight, FolderOpen, Laptop } from '@lucide/vue';
import { computed, onBeforeUnmount, ref } from 'vue';

import { Alert, Button, Wordmark } from '../controls';
import About from './_About.vue';
import ConnectForm from './_ConnectForm.vue';
import WelcomeStage from './_WelcomeStage.vue';
import { chooseFolder, connectFolder, type Info } from './files';

// The first screen of a person who has no project and no design yet.
const props = defineProps<{ info: Info }>();
const emit = defineEmits<{ update: [info: Info]; start: [id: string]; create: [] }>();
const example = computed(() => props.info.projects.find((project) => project.example));
const isTyping = ref(false);
const isChoosing = ref(false);
const isConnecting = ref(false);
const problem = ref(props.info.problem ?? '');
const controller = new AbortController();

async function connect(): Promise<void> {
    problem.value = '';
    isChoosing.value = true;

    try {
        const path = await chooseFolder(controller.signal);
        isChoosing.value = false;

        if (! path) {
            return;
        }

        isConnecting.value = true;
        const { next, added } = await connectFolder(props.info, path);
        emit('update', next);

        if (added) {
            emit('start', added.id);
        }
    } catch (error) {
        problem.value = (error as Error).message;
        // Not each system has a folder window, so a person can always type the path.
        isTyping.value ||= isChoosing.value;
    } finally {
        isChoosing.value = false;
        isConnecting.value = false;
    }
}

onBeforeUnmount(() => controller.abort());
</script>
<template>
  <main class="welcome bg-canvas text-ink scheme-dark">
    <div class="invitation">
      <header class="flex items-center justify-between gap-4">
        <Wordmark class="text-[28px]" />
        <Button
          v-if="info.cloud"
          :href="info.cloud"
          variant="ghost"
        >
          {{ $t('localCloud') }} <ArrowUpRight />
        </Button>
      </header>
      <div class="message">
        <h1>{{ $t('welcomeTitle') }}</h1>
        <p class="help mt-6 max-w-[42ch] text-muted">
          {{ $t('welcomeHelp') }}
        </p>
        <div
          v-if="!isTyping"
          class="mt-10 flex flex-wrap gap-3"
        >
          <Button
            class="main-action"
            size="lg"
            :loading="isChoosing || isConnecting"
            @click="connect"
          >
            <FolderOpen />{{ $t('welcomeConnect') }}
          </Button>
          <Button
            v-if="example"
            class="main-action"
            size="lg"
            variant="secondary"
            @click="emit('start', example.id)"
          >
            {{ $t('welcomeExample') }}
          </Button>
        </div>
        <Alert
          v-if="problem"
          class="mt-5"
        >
          {{ problem }}
        </Alert>
        <ConnectForm
          v-if="isTyping"
          class="mt-8 max-w-[440px]"
          :info="info"
          :label="$t('welcomeConnect')"
          @update="emit('update', $event)"
          @start="emit('start', $event)"
        >
          <Button
            variant="ghost"
            @click="isTyping = false"
          >
            {{ $t('cancel') }}
          </Button>
        </ConnectForm>
        <p
          v-if="!isTyping"
          class="mt-5 max-w-[52ch] text-caption text-muted"
          role="status"
        >
          {{ isChoosing ? $t('folderWindowOpen') : $t('localTrust') }}
          <Button
            v-if="!isChoosing"
            class="h-auto!"
            size="sm"
            variant="link"
            @click="isTyping = true"
          >
            {{ $t('welcomeType') }}
          </Button>
        </p>
      </div>
      <footer class="flex flex-wrap items-center gap-x-6 gap-y-2 text-muted">
        <span class="flex items-center gap-2"><Laptop class="size-4" />{{ $t('welcomeLocal') }}</span>
        <Button
          size="sm"
          variant="link"
          @click="emit('create')"
        >
          {{ $t('welcomeEmpty') }}
        </Button>
        <About
          :info="info"
          :error="problem"
        />
      </footer>
    </div>
    <WelcomeStage />
  </main>
</template>
<style scoped>
.welcome {
    display: grid;
    grid-template-columns: minmax(480px, 6fr) minmax(0, 7fr);
    width: 100%;
    height: 100%;
    overflow-y: auto;
    padding: 16px;
}
.invitation {
    display: flex;
    flex-direction: column;
    min-width: 0;
    padding: 18px clamp(24px, 4vw, 64px) 14px 24px;
}
.message {
    margin-block: auto;
    padding-block: 48px;
}
h1 {
    max-width: 9em;
    font-size: clamp(44px, 4.7vw, 92px);
    font-weight: 600;
    line-height: 1.02;
    letter-spacing: -0.04em;
    text-wrap: balance;
}
.help {
    font-size: clamp(18px, 1.2vw, 23px);
    line-height: 1.5;
}
.main-action {
    height: 52px;
    padding-inline: 22px;
    border-radius: 12px;
    font-size: 16px;
}
@media (max-width: 1080px) {
    .welcome {
        grid-template-columns: minmax(0, 1fr);
    }
}
</style>
