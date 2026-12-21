import { computed, reactive, ref } from 'vue';

export interface ImpactCamera {
    hand: boolean;
    scale: number;
    fitScale: number;
    maxScale: number;
    transform: string;
    events: {
        wheel: (event: WheelEvent) => void;
        pointerdown: (event: PointerEvent) => void;
        pointermove: (event: PointerEvent) => void;
        keydown: (event: KeyboardEvent) => void;
    };
    resize: (width: number, height: number, pageWidth: number, pageHeight: number) => void;
    zoom: (target: number, anchorX?: number, anchorY?: number) => void;
    fit: () => void;
}

export function useImpactCamera(): ImpactCamera {
    const viewport = ref({ width: 1, height: 1 });
    const page = ref({ width: 1, height: 1 });
    const fitScale = computed(() =>
        Math.min(
            1,
            viewport.value.width / page.value.width,
            viewport.value.height / page.value.height,
        ),
    );
    const hand = ref(true);
    const scale = ref(1);
    const x = ref(0);
    const y = ref(0);
    const maxScale = 4;

    function fit(): void {
        scale.value = fitScale.value;
        y.value = 0;
        x.value = 0;
    }

    function resize(width: number, height: number, pageWidth: number, pageHeight: number): void {
        if (! width || ! height) {
            return;
        }

        viewport.value = { width, height };
        page.value = { width: pageWidth, height: pageHeight };
        fit();
    }

    // Both panes share the offset from the center, in screen pixels.
    function move(deltaX: number, deltaY: number): void {
        function clamp(value: number, extent: number): number {
            const limit = Math.max(0, extent / 2);

            return Math.max(-limit, Math.min(limit, value));
        }

        x.value = clamp(x.value + deltaX, page.value.width * scale.value - viewport.value.width);
        y.value = clamp(y.value + deltaY, page.value.height * scale.value - viewport.value.height);
    }

    function zoom(target: number, anchorX = 0, anchorY = 0): void {
        const next = Math.max(fitScale.value, Math.min(maxScale, target));
        const ratio = next / scale.value;
        scale.value = next;
        move((anchorX - x.value) * (1 - ratio), (anchorY - y.value) * (1 - ratio));
    }

    function wheel(event: WheelEvent): void {
        event.preventDefault();
        event.stopPropagation();
        const bounds = (event.currentTarget as HTMLElement).getBoundingClientRect();
        let unit;

        if (event.deltaMode === 1) {
            unit = 16;
        } else if (event.deltaMode === 2) {
            unit = bounds.height;
        } else {
            unit = 1;
        }

        const factor = Math.exp(-event.deltaY * unit * (event.ctrlKey ? 0.009 : 0.0016));
        zoom(
            scale.value * factor,
            event.clientX - bounds.x - bounds.width / 2,
            event.clientY - bounds.y - bounds.height / 2,
        );
    }

    let lastX = 0;
    let lastY = 0;

    function pointerdown(event: PointerEvent): void {
        if (! event.isPrimary || event.button !== 0) {
            return;
        }

        const element = event.currentTarget as HTMLElement;
        element.setPointerCapture(event.pointerId);
        lastX = event.clientX;
        lastY = event.clientY;
    }

    function pointermove(event: PointerEvent): void {
        if (
            ! event.isPrimary ||
            ! (event.currentTarget as HTMLElement).hasPointerCapture(event.pointerId)
        ) {
            return;
        }

        move(event.clientX - lastX, event.clientY - lastY);
        lastX = event.clientX;
        lastY = event.clientY;
    }

    function keydown(event: KeyboardEvent): void {
        if (event.ctrlKey || event.metaKey || event.altKey) {
            return;
        }

        const delta = event.shiftKey ? 120 : 40;

        switch (event.key) {
            case 'ArrowLeft':
                move(delta, 0);
                break;
            case 'ArrowRight':
                move(-delta, 0);
                break;
            case 'ArrowUp':
                move(0, delta);
                break;
            case 'ArrowDown':
                move(0, -delta);
                break;
            case '+':
            case '=':
                zoom(scale.value * 1.25);
                break;
            case '-':
                zoom(scale.value / 1.25);
                break;
            case '0':
                fit();
                break;
            default:
                return;
        }

        event.preventDefault();
        event.stopPropagation();
    }

    const transform = computed(() => {
        const left = x.value - (page.value.width * scale.value) / 2;
        const top = y.value - (page.value.height * scale.value) / 2;

        return `translate(${left}px, ${top}px) scale(${scale.value})`;
    });
    const events = { wheel, pointerdown, pointermove, keydown };

    return reactive({ hand, scale, fitScale, maxScale, transform, events, resize, zoom, fit });
}
