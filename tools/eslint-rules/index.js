import iconOnlyButtonHasAName from './rules/icon-only-button-has-a-name.js';
import lucideIconsOnly from './rules/lucide-icons-only.js';
import noEmDash from './rules/no-em-dash.js';
import noTextXs from './rules/no-text-xs.js';

import useDesignSystem from './rules/use-design-system.js';

export default {
  meta: { name: 'ui' },
  rules: {
    'icon-only-button-has-a-name': iconOnlyButtonHasAName,
    'lucide-icons-only': lucideIconsOnly,
    'no-em-dash': noEmDash,
    'use-design-system': useDesignSystem,
    'no-text-xs': noTextXs,
  },
};
