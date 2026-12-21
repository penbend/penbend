import { sandboxBoot } from '../../frameworks/adapter';
import shared from '../../frameworks/shared/boot.js?raw';
import { type Bundle, previewDocument } from './compile';

export async function browserDocument(bundle: Bundle): Promise<string> {
    const [{ default: runtime }, { default: boot }] = await (bundle.react
        ? Promise.all([
              import('virtual:penbend-react-runtime?raw'),
              import('../../frameworks/react/boot.js?raw'),
          ])
        : Promise.all([
              import('vue/dist/vue.runtime.global.prod.js?raw'),
              import('../../frameworks/vue/boot.js?raw'),
          ]));

    return previewDocument(bundle, runtime, sandboxBoot(shared, boot));
}

export { bundlePreview } from './compile';
