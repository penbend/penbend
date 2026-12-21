import {
    Circle,
    Diamond,
    Image,
    Monitor,
    Scan,
    Smartphone,
    Square,
    Tablet,
    Type,
} from '@lucide/vue';

export const icons = {
    frame: Scan,
    rect: Square,
    circle: Circle,
    image: Image,
    text: Type,
    card: Diamond,
    vue: Diamond,
};
export const shortcuts = { frame: 'F', rect: 'R', circle: 'O', text: 'T', image: 'I' };
export const options = Object.keys(shortcuts) as (keyof typeof shortcuts)[];

export function viewportIcon(width: number): typeof Monitor {
    if (width >= 1024) {
        return Monitor;
    }

    return width >= 600 ? Tablet : Smartphone;
}
