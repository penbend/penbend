import { Circle, Diamond, Image, Scan, Square, Type } from '@lucide/vue';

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
