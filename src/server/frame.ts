import { readFileSync } from 'node:fs';

// The editor only talks to its own server, and to Google for fonts. A design or a project can come
// from another person, so it must not make the editor, or a preview in it, open another address.
// A preview without a page of its own gets this policy too, and its scripts are in the document.
export const pagePolicy = [
    'default-src \'none\'',
    'script-src \'self\' \'unsafe-inline\'',
    'style-src \'self\' \'unsafe-inline\'',
    'img-src \'self\' data: blob:',
    'font-src \'self\' data: https://fonts.gstatic.com',
    'connect-src \'self\' data: blob: https://fonts.googleapis.com https://fonts.gstatic.com',
    'frame-src \'self\'',
    'base-uri \'none\'',
    'form-action \'none\'',
    'frame-ancestors \'none\'',
].join('; ');

// The response to each address with ?penbend-frame. It gives a preview an origin of its own,
// also outside the frame of the editor.
export const frame = {
    headers: {
        'Content-Type': 'text/html; charset=utf-8',
        'Content-Security-Policy': 'sandbox allow-scripts; frame-ancestors \'self\'',
    },
    body: readFileSync(new URL('./frame.html', import.meta.url), 'utf8'),
};
