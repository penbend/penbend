<script setup lang="ts">
import {
    ChevronRight,
    Diamond,
    FileCode2,
    Link2,
    Palette,
    RotateCcw,
    Scan,
    Unlink,
} from '@lucide/vue';
import { computed, ref, watch } from 'vue';

import { ControlGroup, InputControl, SegmentedControl, SelectControl, ToolButton } from './design-system';

import type { Values } from '../../engine/types.ts';

const props = defineProps<{ id: string; values: Values; edits: Values; count: number }>();
const emit = defineEmits<{ edit: [key: string, value: string]; theme: []; reset: [key: string] }>();
const shared = ref(false);
watch(
    () => props.id,
    () => (shared.value = false),
);
const name = (field: string) => props.id + '.' + field;
const value = (field: string) => props.values[name(field)];
const photos: Record<string, string> = {
    '6': 'Cinque Terre',
    '4': 'Kyoto',
    '7': 'Zion',
    '0': 'Dolomites',
    '9': 'Lake Braies',
};
const bindings = computed(() => (shared.value ? 'card.--image-radius' : name('radius')));
const linked = computed(() => ['auto', 'var(--card-radius)'].includes(props.values[bindings.value]));
const imageRadius = computed(() => {
    const raw = props.values[bindings.value];
    const radius = raw === 'auto' ? props.values['card.--image-radius'] : raw;
    return parseInt(radius === 'var(--card-radius)' ? props.values['theme.--card-radius'] : radius);
});
function change(key: string, e: Event, min?: number, max = 999, suffix = '') {
    const input = e.target as HTMLInputElement;
    const raw = input.value.trim();
    const next =
        min === undefined ? raw : String(Math.min(max, Math.max(min, Math.round(Number(raw))))) + suffix;
    if (raw && next !== props.values[key]) emit('edit', key, next);
    input.value = (raw ? next : props.values[key]).replace(suffix ? /px$/ : /$/, '');
}
</script>

<template>
  <div
    v-if="id"
    :key="id"
  >
    <section>
      <div class="row">
        <Diamond class="pink" /><b>{{ $t('placeCard') }}</b>
      </div>
      <div class="row muted">
        <FileCode2 />{{ shared ? 'example/PlaceCard.vue' : 'example/Discover.vue' }}
      </div>
      <SegmentedControl>
        <ToolButton
          :active="!shared"
          @click="shared = false"
        >
          {{ $t('instance') }}
        </ToolButton>
        <ToolButton
          :active="shared"
          @click="shared = true"
        >
          {{ $t('component') }}
        </ToolButton>
      </SegmentedControl>
    </section>
    <template v-if="!shared">
      <section>
        <h4>{{ $t('layout') }}</h4>
        <div class="grid grid-cols-2 gap-2">
          <ControlGroup
            v-for="(label, k) in { x: 'X', y: 'Y', width: 'W', height: 'H' }"
            :key="k"
          >
            {{ label
            }}<InputControl
              variant="bare"
              type="number"
              :aria-label="k"
              :value="value(k)"
              @change="
                change(name(k), $event, label === 'X' || label === 'Y' ? -999 : 90, 3000)
              "
            />
          </ControlGroup>
        </div>
      </section>
      <section>
        <h4>{{ $t('props') }}</h4>
        <label
          v-for="(label, k) in { title: 'Name', country: 'Country' }"
          :key="k"
          class="prop"
        >
          {{ label
          }}<InputControl
            :value="value(k)"
            maxlength="80"
            @change="change(name(k), $event)"
            @keydown.enter="($event.target as HTMLInputElement).blur()"
          />
        </label>
        <label class="prop">{{ $t('image') }}
          <SelectControl
            :value="value('photo')"
            @change="change(name('photo'), $event)"
          >
            <option
              v-for="(title, n) in photos"
              :key="n"
              :value="n"
            >{{ title }}</option>
          </SelectControl>
        </label>
        <label class="row"><InputControl
          variant="bare"
          type="checkbox"
          :checked="value('bookmark') === 'yes'"
          @change="
            emit('edit', name('bookmark'), value('bookmark') === 'yes' ? 'no' : 'yes')
          "
        />{{ $t('showBookmark') }}</label>
      </section>
    </template>
    <section v-if="! (!shared)">
      <h4>{{ $t('sharedStyles') }}</h4>
      <p class="muted">
        {{ $t('appliesTo') }} {{ count }} {{ $t('cardsInThisDraftLocalRadiusOverridesStay') }}
      </p>
      <label
        v-for="(label, k) in {
          'card.--label-size': 'Title size',
          'card.--label-gap': 'Image gap',
        }"
        :key="k"
        class="prop"
      >
        {{ label }}
        <ControlGroup as="span"><InputControl
          variant="bare"
          type="number"
          :value="parseInt(values[k])"
          @change="change(k, $event, k.endsWith('size') ? 10 : 0, 60, 'px')"
        />{{ $t('px') }}</ControlGroup>
      </label>
    </section>
    <section>
      <div class="row justify-between">
        <h4>{{ $t('imageRadius') }}</h4>
        <ToolButton
          v-if="edits[bindings]"
          variant="icon"
          :tooltip="$t('resetRadius')"
          @click="emit('reset', bindings)"
        >
          <RotateCcw />
        </ToolButton>
      </div>
      <div class="grid grid-cols-2 gap-2">
        <ControlGroup>
          <Scan /><InputControl
            variant="bare"
            :aria-label="$t('imageRadius')"
            type="number"
            :value="imageRadius"
            @change="change(bindings, $event, 0, 180, 'px')"
          />
        </ControlGroup>
        <ToolButton
          class="control"
          :tooltip="linked ? 'Detach value' : 'Restore inherited radius'"
          @click="
            emit(
              'edit',
              bindings,
              linked ? imageRadius + 'px' : shared ? 'var(--card-radius)' : 'auto',
            )
          "
        >
          <component :is="linked ? Link2 : Unlink" />{{
            linked ? (shared ? 'card' : 'Shared') : 'Relink'
          }}
        </ToolButton>
      </div>
    </section>
    <section>
      <ToolButton
        class="row justify-start"
        @click="emit('theme')"
      >
        <Palette />{{ $t('themeTokens') }} <ChevronRight class="ml-auto" />
      </ToolButton>
    </section>
  </div>
  <section v-if="! (id)">
    <h4>{{ $t('discover2') }}</h4>
    <p class="muted">
      {{ $t('selectADestinationCardToEditItsProps') }}
    </p>
  </section>
</template>
