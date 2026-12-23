import { isValidIdentifier } from '@babel/types';

import { imageTitle } from '../../core/images.ts';
import { unusedName } from './componentImports.ts';
import { sourceAttribute } from './export.ts';

type Addresses = ReadonlyMap<string, string>;

// Vue compiles a relative address in the template into an import.
export function vuePictures(addresses: Addresses): Map<string, string> {
    return new Map(Array.from(addresses, ([image, address]) => [image, sourceAttribute(address)]));
}

function pictureName(address: string): string {
    const name = imageTitle(address)
        .split(/[^A-Za-z0-9]+/)
        .filter(Boolean)
        .map(
            (word, index) =>
                (index ? word[0].toUpperCase() : word[0].toLowerCase()) + word.slice(1),
        )
        .join('');

    return isValidIdentifier(name) ? name : 'image';
}

// React needs an import for an image outside the public folder. Use the import that the file has.
export function reactPictures(
    addresses: Addresses,
    source = '',
    names: Iterable<string> = [],
    known: (address: string) => string | undefined = () => undefined,
): { images: Map<string, string>; imports: Map<string, string> } {
    const images = new Map<string, string>();
    const imports = new Map<string, string>();
    const variables = new Map<string, string>();

    for (const [image, address] of addresses) {
        if (address.startsWith('/')) {
            images.set(image, sourceAttribute(address));
            continue;
        }

        let name = variables.get(address) ?? known(address);

        if (! name) {
            name = unusedName(pictureName(address), source, [...names, ...imports.keys()]);
            imports.set(name, 'import ' + name + ' from ' + JSON.stringify(address) + ';');
        }

        variables.set(address, name);
        images.set(image, 'src={' + name + '}');
    }

    return { images, imports };
}
