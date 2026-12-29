import { readFileSync } from 'node:fs';

// The package has this file at the same place as the checkout.
const manifest = new URL('../../package.json', import.meta.url);

export const version: string = JSON.parse(readFileSync(manifest, 'utf8')).version;
