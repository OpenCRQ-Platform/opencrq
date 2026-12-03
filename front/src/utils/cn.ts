import { clsx } from 'clsx';
import type { ClassValue } from 'clsx';
import { extendTailwindMerge } from 'tailwind-merge';

/*
 * The design system's own `cn` registers its Named Style sizes as `font-size` and its semantic colours as
 * `text-color`; without them tailwind-merge reads `text-content-compact` as a colour and drops it from any
 * element that also carries a colour class. Keep both lists in line with
 * `@filigran/design-system/dist/lib/cn.mjs` when the design system moves.
 */
const twMerge = extendTailwindMerge({
  extend: {
    classGroups: {
      'font-size': [
        {
          text: [
            '1', '2', '3', '4', '5', '6',
            '7', '8', '9', '10', '11', '12',
            'title-2xl', 'title-jumbo', 'title-xl', 'title-lg', 'title-md', 'title-sm',
            'title-xs', 'content-base', 'content-base-bold', 'content-base-medium', 'content-base-link', 'content-compact',
            'content-compact-bold', 'content-compact-medium', 'content-compact-link', 'content-caption', 'content-highlight', 'content-button',
            'content-code',
          ],
        },
      ],
      'text-color': [
        {
          text: [
            'default-primary', 'default-secondary', 'default-disabled', 'negative-primary', 'negative-secondary', 'negative-disabled',
            'input-value', 'input-placeholder', 'input-label', 'input-helper', 'input-disabled', 'input-error',
            'input-required', 'alert', 'gradient-focus', 'gradient-warning', 'gradient-ia', 'gradient-default',
            'gradient-success', 'gradient-error',
          ],
        },
      ],
    },
  },
});

export const cn = (...inputs: Array<ClassValue>) => twMerge(clsx(inputs));
