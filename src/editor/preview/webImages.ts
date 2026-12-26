import { addressesIn } from '../../core/webAddresses';

// A preview shows the images of other websites that its project names. The host downloads them,
// because the frame has no network.
type Download = (addresses: string[]) => Promise<Record<string, string | null>>;

let download: Download | undefined;
const images = new Map<string, Promise<string | null>>();

export function useWebImages(host: Download | undefined): void {
    download = host;
}

let last: { html: string; addresses: Set<string> } | undefined;

// The code in a frame can ask for each address, also for one with private data in it. Only give an
// image when the document has that exact address.
export async function answerImages(
    html: string,
    asked: unknown[],
): Promise<Record<string, string | null>> {
    if (last?.html !== html) {
        last = { html, addresses: addressesIn(html) };
    }

    const { addresses } = last;
    const texts = asked.slice(0, 100).filter((address) => typeof address === 'string');
    const next = texts.filter((address) => addresses.has(address) && ! images.has(address));

    if (download && next.length) {
        const answer = download(next).catch((): Record<string, null> => ({}));

        for (const address of next) {
            images.set(
                address,
                answer.then((result) => {
                    const image = result[address] ?? null;

                    // The website can answer the next time.
                    if (! image) {
                        images.delete(address);
                    }

                    return image;
                }),
            );
        }
    }

    const answers = texts.map(async (address) => {
        return [address, (addresses.has(address) && (await images.get(address))) || null] as const;
    });

    return Object.fromEntries(await Promise.all(answers));
}
