<script setup lang="ts">
import { ArrowDown, ArrowUp, Plus, Trash2 } from '@lucide/vue';
import { computed, ref, resolveComponent } from 'vue';

import { accepts, emptyValue, type PropShape } from '../../core/propShape';
import { InputControl, SelectControl, ToolButton } from '../controls';

import type { PropObject, PropValue } from '../../core/model';

defineOptions({ name: 'StructuredProp' });
const StructuredProp = resolveComponent('StructuredProp');
const props = defineProps<{ shape: PropShape; value?: PropValue; label: string }>();
const emit = defineEmits<{ edit: [value: PropValue] }>();
const items = computed(() => (Array.isArray(props.value) ? props.value : []));
const record = computed<PropObject>(() =>
    typeof props.value === 'object' && ! Array.isArray(props.value) ? props.value : {},
);
const invalid = ref(false);

function commit(value: PropValue): void {
    invalid.value = ! accepts(props.shape, value);

    if (! invalid.value) {
        emit('edit', value);
    }
}

function update(name: string, value: PropValue): void {
    const initial = emptyValue(props.shape) as PropObject;
    commit({ ...initial, ...record.value, [name]: value });
}

function change(index: number, value: PropValue): void {
    const next = items.value.slice();
    next[index] = value;
    commit(next);
}

function move(index: number, to?: number): void {
    const next = items.value.slice();
    const [item] = next.splice(index, 1);

    if (to !== undefined) {
        next.splice(to, 0, item);
    }

    commit(next);
}

function input(event: Event): void {
    const control = event.target as HTMLInputElement;

    if (props.shape.kind === 'boolean') {
        commit(control.checked);
    } else if (props.shape.kind === 'number') {
        commit(props.shape.options ? Number(control.value) : control.valueAsNumber);
    } else {
        commit(control.value);
    }
}
</script>
<template>
  <div class="grid min-w-0 gap-1">
    <template v-if="shape.kind === 'array' && shape.item">
      <div
        v-for="(item,index) in items"
        :key="index"
        class="grid min-w-0 gap-1"
      >
        <div class="row">
          <span class="muted grow">{{ $t('listItem', { index: index + 1 }) }}</span>
          <ToolButton
            variant="icon"
            :disabled="!index"
            :tooltip="$t('earlierItem')"
            @click="move(index,index-1)"
          >
            <ArrowUp />
          </ToolButton>
          <ToolButton
            variant="icon"
            :disabled="index === items.length - 1"
            :tooltip="$t('laterItem')"
            @click="move(index,index+1)"
          >
            <ArrowDown />
          </ToolButton>
          <ToolButton
            variant="icon"
            :tooltip="$t('removeListItem')"
            @click="move(index)"
          >
            <Trash2 />
          </ToolButton>
        </div>
        <StructuredProp
          :shape="shape.item"
          :value="item"
          :label="label + ' ' + (index + 1)"
          @edit="change(index,$event)"
        />
      </div>
      <ToolButton
        :disabled="items.length >= 100"
        @click="change(items.length,emptyValue(shape.item))"
      >
        <Plus />{{ $t('addListItem') }}
      </ToolButton>
    </template>
    <template v-if="shape.kind === 'object'">
      <div
        v-for="(member,key) in shape.members"
        :key="key"
        class="min-w-0"
      >
        <strong v-if="member.kind === 'object' || member.kind === 'array'">{{ key }}</strong>
        <StructuredProp
          :label="String(key)"
          :shape="member"
          :value="record[key]"
          @edit="update(String(key),$event)"
        />
      </div>
    </template>
    <label
      v-if="['string','number','boolean'].includes(shape.kind)"
      class="prop min-w-0"
    >
      <span class="truncate">{{ label }}</span>
      <SelectControl
        v-if="shape.options"
        :value="String(value ?? '')"
        @change="input"
      >
        <option
          v-if="value === undefined"
          value=""
          disabled
        >{{ $t('default') }}</option>
        <option
          v-for="option in shape.options"
          :key="option"
          :value="option"
        >{{ option }}</option>
      </SelectControl>
      <InputControl
        v-if="!shape.options && shape.kind !== 'boolean'"
        :type="shape.kind === 'number' ? 'number' : 'text'"
        :value="String(value ?? '')"
        :aria-label="label"
        @change="input"
      />
      <InputControl
        v-if="shape.kind === 'boolean'"
        variant="bare"
        type="checkbox"
        :checked="!!value"
        @change="input"
      />
    </label>
    <p
      v-if="invalid"
      role="alert"
      class="error"
    >
      {{ $t('invalidInput') }}
    </p>
  </div>
</template>
