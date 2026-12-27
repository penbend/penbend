<script setup lang="ts">
import { Diamond, MousePointer2, Waves } from '@lucide/vue';
import { computed, onBeforeUnmount, onMounted, reactive, ref, useTemplateRef } from 'vue';

import { InputControl } from '../controls';
import BrandTrace from './_BrandTrace.vue';
import { changed, classesOf, content, fills, original } from './demoCard';

const card = reactive({ ...original });
const before = classesOf(original);
const after = computed(() => classesOf(card));
const stage = useTemplateRef<HTMLElement>('stage');
const corner = useTemplateRef<HTMLElement>('corner');
const swatches = useTemplateRef<HTMLElement[]>('swatches');

// First the card shows how it works. After that, or as soon as a person touches it, it is theirs.
const pointer = reactive({ x: 0, y: 0, isPressed: false });
const isPlaying = ref(false);
const isTouched = ref(false);
let frame = 0;

function touch(): void {
    isTouched.value = true;
    isPlaying.value = false;
}

function placeOf(element: HTMLElement): { x: number; y: number } {
    const box = element.getBoundingClientRect();
    const outer = stage.value!.getBoundingClientRect();

    return { x: box.x - outer.x + box.width / 2, y: box.y - outer.y + box.height / 2 };
}

// Call a function on each frame with the part that is done. Stop when a person takes over.
function animate(duration: number, step: (part: number) => void): Promise<void> {
    return new Promise((done) => {
        const start = performance.now();

        function next(now: number): void {
            if (! isPlaying.value) {
                return;
            }

            const part = Math.min(1, (now - start) / duration);
            step(1 - (1 - part) ** 4);

            if (part === 1) {
                done();
            } else {
                frame = requestAnimationFrame(next);
            }
        }

        frame = requestAnimationFrame(next);
    });
}

function moveTo(target: () => HTMLElement, duration: number): Promise<void> {
    const { x, y } = pointer;

    return animate(duration, (part) => {
        const place = placeOf(target());
        pointer.x = x + (place.x - x) * part;
        pointer.y = y + (place.y - y) * part;
    });
}

function press(): Promise<void> {
    pointer.isPressed = true;

    return animate(180, () => {});
}

async function play(): Promise<void> {
    const { width, height } = stage.value!.getBoundingClientRect();
    isPlaying.value = true;
    Object.assign(pointer, { x: width * 0.9, y: height * 0.96 });

    // Wait for the artwork.
    await animate(1100, () => {});
    await moveTo(() => corner.value!, 900);
    await press();
    await animate(1000, (part) => {
        card.radius = Math.round(original.radius + (changed.radius - original.radius) * part);
        Object.assign(pointer, placeOf(corner.value!));
    });
    pointer.isPressed = false;
    const swatch = swatches.value![Object.keys(fills).indexOf(changed.fill)];
    await moveTo(() => swatch, 900);
    await press();
    card.fill = changed.fill;
    pointer.isPressed = false;
    await animate(500, () => {});
    isPlaying.value = false;
}

function dragCorner(event: PointerEvent): void {
    touch();
    const handle = event.currentTarget as HTMLElement;
    const { clientX, clientY } = event;
    const { radius } = card;
    handle.setPointerCapture(event.pointerId);

    function move({ clientX: x, clientY: y }: PointerEvent): void {
        const distance = clientX - x + (y - clientY);
        card.radius = Math.round(Math.min(48, Math.max(0, radius + distance)));
    }

    handle.addEventListener('pointermove', move);
    handle.addEventListener(
        'lostpointercapture',
        () => handle.removeEventListener('pointermove', move),
        { once: true },
    );
}

onMounted(() => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
        Object.assign(card, changed);
    } else {
        void play();
    }
});
onBeforeUnmount(() => {
    isPlaying.value = false;
    cancelAnimationFrame(frame);
});
</script>
<template>
  <section
    ref="stage"
    :aria-label="$t('welcomeDemo')"
    class="stage"
  >
    <BrandTrace class="trace" />
    <div class="demo">
      <div class="layer">
        <span class="name"><Diamond />{{ content.name }}</span>
        <div
          aria-hidden="true"
          class="card"
          :style="{
            borderRadius: card.radius + 'px',
            padding: card.padding + 'px',
            background: fills[card.fill].color,
            color: fills[card.fill].text,
          }"
        >
          <Waves
            class="waves"
            :size="180"
            :stroke-width="0.6"
          />
          <span
            class="time"
            :style="{ color: fills[card.fill].color }"
          ><i />{{ content.time }}</span>
          <p class="title">
            {{ content.title }}
          </p>
          <p class="details">
            <span>{{ content.host }}</span><span>{{ content.length }}</span>
          </p>
        </div>
        <i
          v-for="side in ['nw', 'ne', 'se', 'sw']"
          :key="side"
          :class="['handle', side]"
        />
        <span
          ref="corner"
          class="corner"
          :style="{ '--inset': 12 + card.radius * 0.3 + 'px' }"
          @pointerdown.prevent="dragCorner"
        >
          <span
            v-if="!isPlaying && !isTouched"
            class="hint"
          >{{ $t('welcomeDrag') }}</span>
        </span>
      </div>
      <div class="fields">
        <label>
          <span>{{ $t('radius') }}</span><b>{{ card.radius }}</b>
          <InputControl
            v-model.number="card.radius"
            :aria-label="$t('radius')"
            max="48"
            min="0"
            type="range"
            variant="bare"
            :style="{ '--part': card.radius / 48 }"
            @focus="touch"
            @pointerdown="touch"
          /></label>
        <label>
          <span>{{ $t('padding') }}</span><b>{{ card.padding }}</b>
          <InputControl
            v-model.number="card.padding"
            :aria-label="$t('padding')"
            max="40"
            min="12"
            step="4"
            type="range"
            variant="bare"
            :style="{ '--part': (card.padding - 12) / 28 }"
            @focus="touch"
            @pointerdown="touch"
          /></label>
        <div
          class="swatches"
          role="radiogroup"
          :aria-label="$t('fill')"
        >
          <InputControl
            v-for="(fill, name) in fills"
            :key="name"
            ref="swatches"
            v-model="card.fill"
            name="fill"
            type="radio"
            :value="name"
            variant="bare"
            :aria-label="name"
            :style="{ '--fill': fill.color }"
            @click="touch"
          />
        </div>
      </div>
      <div class="code">
        <p class="file">
          {{ content.name + '.vue' }}
        </p>
        <pre><code class="old">{{ '- <article class="' + before.join(' ') + '">' }}</code>
<code class="new">{{ '+ <article class="' }}<template
  v-for="(name, index) in after"
  :key="index"
        >{{ index ? ' ' : '' }}<span :class="{ changed: name !== before[index] }">{{ name }}</span></template>{{ '">' }}</code></pre>
      </div>
    </div>
    <MousePointer2
      v-if="isPlaying"
      aria-hidden="true"
      :class="['pointer', { pressed: pointer.isPressed }]"
      :style="{ translate: `${pointer.x}px ${pointer.y}px` }"
    />
  </section>
</template>
<style scoped>
.stage {
    position: relative;
    isolation: isolate;
    display: grid;
    align-items: end;
    justify-items: center;
    overflow: hidden;
    min-height: 640px;
    border-radius: 16px;
    padding: 48px;
    background: var(--color-violet);
}
.trace {
    position: absolute;
    z-index: -1;
    top: -4%;
    right: 3%;
    width: min(94%, 92vh);
}
.demo {
    display: grid;
    grid-template-columns: minmax(0, 340px) 196px;
    align-items: end;
    gap: 20px;
}
.layer {
    position: relative;
    outline: 1.5px solid var(--color-ink);
}
.name {
    position: absolute;
    bottom: calc(100% + 9px);
    left: -1px;
    display: flex;
    align-items: center;
    gap: 6px;
    border-radius: 6px;
    padding: 4px 9px 4px 7px;
    background: var(--color-canvas);
    color: var(--color-accent);
    font-size: 12px;
    font-weight: 500;
}
.name svg {
    width: 13px;
    height: 13px;
}
.card {
    position: relative;
    overflow: hidden;
    transition:
        background-color 0.45s cubic-bezier(0.16, 1, 0.3, 1),
        color 0.45s cubic-bezier(0.16, 1, 0.3, 1);
}
.waves {
    position: absolute;
    top: -48px;
    right: -46px;
    opacity: 0.2;
    transform: rotate(-18deg);
}
.time {
    position: relative;
    isolation: isolate;
    display: inline-block;
    padding: 4px 12px;
    font-size: 13px;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
}
.time i {
    position: absolute;
    z-index: -1;
    inset: 0;
    border-radius: 99px;
    background: #1b302e;
}
.title {
    margin-top: 40px;
    font-family: Georgia, serif;
    font-size: 32px;
    line-height: 1.2;
    letter-spacing: -0.02em;
}
.details {
    display: flex;
    justify-content: space-between;
    margin-top: 20px;
    border-top: 1px solid color-mix(in srgb, currentColor 22%, transparent);
    padding-top: 16px;
    font-size: 14px;
}
.handle {
    position: absolute;
    width: 9px;
    height: 9px;
    border: 1.5px solid var(--color-violet);
    border-radius: 2px;
    background: var(--color-ink);
    translate: -50% -50%;
}
.nw,
.sw {
    left: 0;
}
.ne,
.se {
    left: 100%;
}
.nw,
.ne {
    top: 0;
}
.sw,
.se {
    top: 100%;
}
.corner {
    position: absolute;
    top: var(--inset);
    right: var(--inset);
    width: 15px;
    height: 15px;
    border: 3.5px solid var(--color-ink);
    border-radius: 50%;
    background: var(--color-violet);
    box-shadow: 0 2px 8px rgb(20 10 70 / 35%);
    cursor: nesw-resize;
    touch-action: none;
}
/* A larger place to grab. */
.corner::before {
    position: absolute;
    inset: -14px;
    content: '';
}
.hint {
    position: absolute;
    bottom: calc(100% + 14px);
    left: 50%;
    border-radius: 8px;
    padding: 6px 11px;
    background: var(--color-ink);
    color: var(--color-canvas);
    font-size: 13px;
    font-weight: 500;
    white-space: nowrap;
    translate: -50% 0;
    pointer-events: none;
}
.fields {
    display: grid;
    gap: 16px;
    border-radius: 14px;
    padding: 18px;
    background: var(--color-canvas);
    color: var(--color-ink);
    font-size: 13px;
    box-shadow: 0 18px 40px -12px rgb(20 10 70 / 55%);
}
.fields label {
    display: grid;
    grid-template-columns: 1fr auto;
    gap: 9px;
}
.fields label span {
    color: var(--color-muted);
}
label b {
    font-weight: 400;
    font-variant-numeric: tabular-nums;
}
input[type='range'] {
    appearance: none;
    grid-column: 1 / -1;
    width: 100%;
    height: 16px;
    background: linear-gradient(
            to right,
            var(--color-accent) calc(var(--part) * 100%),
            var(--color-line) 0
        )
        center / 100% 4px no-repeat;
    cursor: ew-resize;
}
input::-webkit-slider-thumb {
    appearance: none;
    width: 16px;
    height: 16px;
    border: 0;
    border-radius: 50%;
    background: var(--color-ink);
}
input::-moz-range-thumb {
    width: 16px;
    height: 16px;
    border: 0;
    border-radius: 50%;
    background: var(--color-ink);
}
.swatches {
    display: flex;
    justify-content: space-between;
}
.swatches input {
    appearance: none;
    width: 30px;
    height: 30px;
    margin: 0;
    background: var(--fill);
    cursor: pointer;
    border-radius: 50%;
    outline: 2px solid transparent;
    outline-offset: 3px;
    box-shadow: inset 0 0 0 1px rgb(255 255 255 / 14%);
    transition: outline-color 0.2s;
}
.swatches input:checked {
    outline-color: var(--color-accent);
}
.code {
    grid-column: 1 / -1;
    overflow: hidden;
    border-radius: 14px;
    background: var(--color-canvas);
    box-shadow: 0 18px 40px -12px rgb(20 10 70 / 55%);
}
.file {
    border-bottom: 1px solid var(--color-divider);
    padding: 10px 18px;
    color: var(--color-muted);
    font-size: 12px;
}
pre {
    overflow: auto;
    padding: 14px 18px 16px;
    font-family: ui-monospace, Menlo, Consolas, monospace;
    font-size: 13px;
    line-height: 1.75;
}
.old {
    color: var(--color-quiet);
}
.new {
    color: var(--color-ink);
}
.changed {
    border-radius: 4px;
    padding: 2px;
    margin: 0 -2px;
    background: color-mix(in srgb, var(--color-violet) 70%, transparent);
    color: #fff;
}
.pointer {
    position: absolute;
    top: -3px;
    left: -3px;
    width: 26px;
    height: 26px;
    fill: var(--color-canvas);
    stroke: #fff;
    stroke-width: 1.6;
    filter: drop-shadow(0 3px 6px rgb(20 10 70 / 40%));
    pointer-events: none;
    transform-origin: 3px 3px;
    transition: scale 0.15s;
}
.pointer.pressed {
    scale: 0.82;
}
@media (min-width: 1700px) and (min-height: 960px) {
    .demo {
        zoom: 1.25;
    }
}
@media (max-width: 1240px) {
    .stage {
        padding: 32px;
    }
    .demo {
        grid-template-columns: minmax(0, 300px) 176px;
    }
}
@media (max-width: 640px) {
    .demo {
        grid-template-columns: minmax(0, 1fr);
    }
    .code {
        min-width: 0;
    }
}
</style>
