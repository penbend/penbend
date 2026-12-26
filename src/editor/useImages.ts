import { inject, type ShallowRef, shallowRef, watch } from 'vue';
import { useI18n } from 'vue-i18n';

import { imageLimit, imageTitle, imageTypes } from '../core/images';
import { type Layer, node } from '../core/model';
import { errorMessage } from '../core/utilities';
import { type Asset, fileKey } from './host';
import { localCatalog } from './preview/vite';
import { useWebImages } from './preview/webImages';

import type { Site } from '../frameworks/shared/nested';
import type { Step } from '../frameworks/shared/structure';
import type { DropTarget } from './canvas/templateDrag';
import type { Canvas } from './canvas/useCanvas';
import type { TemplateDrag, useTemplateEditing } from './useTemplateEditing';

type Place = Pick<TemplateDrag, 'frame' | 'replaced' | 'layerId' | 'target'>;

type Picture = Pick<Layer, 'image' | 'name' | 'w' | 'h'> & { image: string };

type Item = File | Asset;

export interface Images {
    available: boolean;
    library: ShallowRef<Asset[] | undefined>;
    load: () => Promise<void>;
    // The open dialog, and if its image replaces the selected image.
    picker: ShallowRef<{ replace: boolean } | undefined>;
    pick: (asset: Asset) => void;
    fromComputer: () => void;
    place: (asset: Asset, event?: PointerEvent) => void;
    over: (event: DragEvent) => void;
    leave: (event: DragEvent) => void;
    drop: (event: DragEvent) => boolean;
    paste: (event: ClipboardEvent) => boolean;
    choose: (replace?: boolean) => void;
}

// A drag names the type of its files before the drop, but not the files.
function imageItems(data: DataTransfer | null): DataTransferItem[] {
    return Array.from(data?.items ?? []).filter(
        (item) => item.kind === 'file' && item.type.startsWith('image/'),
    );
}

function pickFiles(multiple: boolean, picked: (files: File[]) => void): void {
    const input = document.createElement('input');
    input.type = 'file';
    input.multiple = multiple;
    input.accept = Object.values(imageTypes).join();
    input.addEventListener('change', () => picked(Array.from(input.files ?? [])));
    input.click();
}

async function sizeOf(url: string): Promise<{ w: number; h: number }> {
    const image = new Image();
    image.src = url;
    await image.decode();

    // An SVG can be without a size of its own.
    return { w: image.naturalWidth || 300, h: image.naturalHeight || 200 };
}

function hasPlace({ open, replaced, frame, target }: TemplateDrag): boolean {
    return !! (open || replaced || frame || target);
}

// A drop, a paste and a choice are one function: find the place, save the files with the host, and
// put the images there.
export function useImages(canvas: Canvas, editing: ReturnType<typeof useTemplateEditing>): Images {
    const { t } = useI18n();
    const store = inject(fileKey, null)?.images;
    useWebImages(store?.download);
    const { layer, selected, toast } = canvas;
    const { busy, drag, insertion, site } = editing;

    const library = shallowRef<Asset[]>();
    const picker = shallowRef<{ replace: boolean }>();

    async function load(): Promise<void> {
        const project = localCatalog.value?.id;

        try {
            const next = await store!.list(project);

            if (project === localCatalog.value?.id) {
                library.value = next;
            }
        } catch (error) {
            toast(errorMessage(error));
        }
    }

    // A review can add images to the project.
    watch(canvas.modal, (open) => {
        if (! open && library.value) {
            void load();
        }
    });

    async function saveFile(file: File): Promise<Picture | undefined> {
        const url = URL.createObjectURL(file);

        try {
            const size = file.size <= imageLimit && (await sizeOf(url).catch(() => undefined));

            if (! size) {
                return void toast(t('imageTypes'));
            }

            const name = imageTitle(file.name) || t('image');

            return { image: await store!.add(file), name, ...size };
        } catch (error) {
            toast(errorMessage(error));
        } finally {
            URL.revokeObjectURL(url);
        }
    }

    async function save(item: Item, project?: string): Promise<Picture | undefined> {
        if (item instanceof File) {
            return saveFile(item);
        }

        try {
            const { path, url, address } = item;

            // A page uses the file of its own project.
            if (! address && (! item.project || item.project === project)) {
                return { image: path, name: imageTitle(path), ...(await sizeOf(url)) };
            }

            // A design has its own copy, so it also works without the project.
            const contents = await (await fetch(url)).blob();
            const { type } = contents;

            return await saveFile(new File([contents], path.split('/').at(-1)!, { type }));
        } catch {
            toast(t('imageMissing'));
        }
    }

    function inPage(site: Site, place: Pick<DropTarget, 'placement' | 'replace'>): Place {
        const marker = { x: 0, y: 0, w: 0, h: 0 };
        const { id, name } = site;

        return { layerId: selected.value, target: { id, name, marker, steps: [], ...place } };
    }

    // Without a pointer, use the selection in the same way as for a component.
    function here(): Place {
        const frame = canvas.componentFrame(selected.value);
        const anchor = insertion.value;

        if (frame) {
            return { frame };
        }

        return anchor ? inPage(anchor.site, { placement: anchor.placement }) : {};
    }

    function selectedPicture(): Place | undefined {
        if (site.value?.element?.image) {
            return inPage(site.value, { placement: 'inside', replace: true });
        }

        if (layer.value?.kind === 'image') {
            return {
                replaced: { id: selected.value, name: layer.value.name, marker: layer.value },
            };
        }
    }

    function insert(pictures: Picture[], { layerId, target }: Required<Place>): void {
        const source = node(canvas.page.value, layerId)?.source;
        const first = source?.structure?.steps.length ?? 0;
        const { id, slotKey, beforeLabel, replace } = target;
        const steps = pictures.map(({ image }, index): Step => {
            if (index) {
                return {
                    kind: 'image',
                    image,
                    id: 'n' + (first + index - 1),
                    placement: 'after',
                };
            }

            return {
                kind: 'image',
                image,
                id,
                placement: replace ? 'replace' : target.placement,
                ...(slotKey ? { slotKey, beforeLabel } : {}),
            };
        });
        canvas.tool();
        canvas.pick(layerId);
        void editing.run(steps);
    }

    async function add(items: Item[], place: Place, event?: MouseEvent): Promise<void> {
        const { clientX, clientY } = event ?? {};

        if (! items.length) {
            return toast(t('imageTypes'));
        }

        if (busy.value) {
            return toast(t('pageChangePending'));
        }

        if (canvas.focus.value?.saved && ! place.target) {
            return toast(t('selectFrameTarget'));
        }

        const { frame, replaced, target } = place;
        const project = target && node(canvas.page.value, place.layerId!)?.source?.vite;
        const saved = await Promise.all(items.map((item) => save(item, project)));
        const pictures = saved.filter((picture) => picture !== undefined);

        // A list that is open shows the new images too.
        if (library.value) {
            void load();
        }

        const id = replaced?.id ?? frame?.id ?? place.layerId;

        if (! pictures.length || ! canvas.stage.value?.isConnected) {
            return;
        }

        if (id && ! node(canvas.page.value, id)) {
            return toast(t('selectFrameTarget'));
        }

        if (replaced) {
            canvas.pick(replaced.id);

            return canvas.patch({ image: pictures[0].image });
        }

        if (target) {
            return insert(pictures, place as Required<Place>);
        }

        for (const [index, picture] of pictures.entries()) {
            // Show each image of a group.
            const shift = index * 24;

            if (frame) {
                const { x, y } = frame;
                canvas.addToFrame({ ...frame, x: x + shift, y: y + shift }, picture);
            } else {
                const point =
                    clientX === undefined || clientY === undefined
                        ? undefined
                        : { clientX: clientX + shift, clientY: clientY + shift };
                canvas.addCentered('image', point, picture);
            }
        }
    }

    function aim(event: MouseEvent, name: string, replace: boolean): void {
        const { clientX, clientY } = event;
        const hit = editing.aim(event, name, { replace }, (source) => !! source.vite);

        if (replace && hit?.kind === 'image') {
            const marker = canvas.measure(hit.id) ?? hit;
            drag.value = { ...drag.value!, replaced: { id: hit.id, name: hit.name, marker } };
        } else if (! hit?.source && ! drag.value!.frame) {
            const open = canvas.stage.value?.contains(document.elementFromPoint(clientX, clientY));
            drag.value = { ...drag.value!, open };
        }
    }

    function over(event: DragEvent): void {
        const count = imageItems(event.dataTransfer).length;

        if (store && count) {
            event.dataTransfer!.dropEffect = 'copy';
            aim(event, t('image'), count === 1);
        }
    }

    function leave(event: DragEvent): void {
        if (! (event.currentTarget as Node).contains(event.relatedTarget as Node | null)) {
            drag.value = undefined;
        }
    }

    function drop(event: DragEvent): boolean {
        if (! store || ! event.dataTransfer?.files.length) {
            return false;
        }

        // Use the last position of the pointer.
        over(event);
        const place = drag.value;
        drag.value = undefined;
        const files = imageItems(event.dataTransfer).flatMap((item) => item.getAsFile() ?? []);

        if (place && ! hasPlace(place)) {
            toast(t('selectFrameTarget'));
        } else {
            void add(files, place ?? {}, event);
        }

        return true;
    }

    // Move an image from the list to its place, or add it at the selection with a click.
    function place(asset: Asset, event?: PointerEvent): void {
        if (! event) {
            return void add([asset], here());
        }

        if (event.button !== 0 || busy.value) {
            return;
        }

        let last = event;
        canvas.capture(
            event,
            (move) => {
                const { clientX, clientY } = move;
                const distance = Math.hypot(clientX - event.clientX, clientY - event.clientY);

                if (drag.value || distance >= 4) {
                    last = move;
                    aim(move, imageTitle(asset.path), true);
                }
            },
            (abort) => {
                const active = drag.value;
                drag.value = undefined;

                if (abort) {
                    return;
                }

                if (last === event) {
                    void add([asset], here());
                } else if (active && hasPlace(active)) {
                    void add([asset], active, last);
                }
            },
        );
    }

    function paste(event: ClipboardEvent): boolean {
        const files = imageItems(event.clipboardData).flatMap((item) => item.getAsFile() ?? []);

        if (! store || ! files.length) {
            return false;
        }

        void add(files, here());

        return true;
    }

    function choose(replace = false): void {
        picker.value = { replace };
    }

    // The dialog keeps the selection, so its place is the place of the selection.
    function close(): Place | undefined {
        const place = picker.value?.replace ? selectedPicture() : undefined;
        picker.value = undefined;

        return place;
    }

    function pick(asset: Asset): void {
        void add([asset], close() ?? here());
    }

    function fromComputer(): void {
        const replaced = close();
        pickFiles(! replaced, (files) => void add(files, replaced ?? here()));
    }

    return {
        available: !! store,
        library,
        load,
        picker,
        pick,
        fromComputer,
        place,
        over,
        leave,
        drop,
        paste,
        choose,
    };
}
