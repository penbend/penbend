import { readFileSync } from 'node:fs';

// The response to each address with ?penbend-frame. It gives a preview an origin of its own,
// also outside the frame of the editor.
export const frame = {
    headers: {
        'Content-Type': 'text/html; charset=utf-8',
        'Content-Security-Policy': 'sandbox allow-scripts; frame-ancestors \'self\'',
    },
    body: readFileSync(new URL('./frame.html', import.meta.url), 'utf8'),
};
