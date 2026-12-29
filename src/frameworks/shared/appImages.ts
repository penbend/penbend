import type { Plugin } from 'vite';

interface AppImages {
    plugin: Plugin;
    // Put the images back in the script. The component has all images that it can reach.
    restore: (script: string, isReached: (id: string) => boolean) => string;
}

const smallest = 20_000;
const mostTogether = 2_000_000;
const nothing = 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==';
const inlined = /^export default "(data:[^",]+;base64,[^"]+)";?\s*$/;

// A preview is one file, so it holds each image that the application imports, for example a gallery
// on another page. That can be more than ten times the code. Keep the images of the component, and
// of the others the small ones, such as a logo in the layout of a page.
export function appImages(): AppImages {
    const images: { id: string; data: string }[] = [];

    return {
        plugin: {
            name: 'penbend-app-images',
            enforce: 'post',
            transform(code, id): string | undefined {
                if (code.length < smallest || ! code.startsWith('export default "data:')) {
                    return;
                }

                const data = inlined.exec(code)?.[1];

                if (data) {
                    images.push({ id, data });

                    return 'export default "penbend-image:' + (images.length - 1) + ':"';
                }
            },
        },
        restore(script, isReached) {
            const kept = new Set(images.filter(({ id }) => isReached(id)));
            let size = 0;

            for (const image of images.toSorted((a, b) => a.data.length - b.data.length)) {
                size += kept.has(image) ? 0 : image.data.length;

                if (size <= mostTogether) {
                    kept.add(image);
                }
            }

            return script.replace(/penbend-image:(\d+):/g, (_, index: string) => {
                const image = images[Number(index)];

                return kept.has(image) ? image.data : nothing;
            });
        },
    };
}
