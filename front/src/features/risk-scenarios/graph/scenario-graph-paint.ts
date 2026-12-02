import type { GlyphPrimitive } from '../../../components/shared/column-graph-paint';

/* eslint-disable lingui/no-unlocalized-strings -- SVG path data and a CSS property name, not copy */
/** Lucide's `triangle-alert`, on its own 24x24 box (`lucide-react`, ISC). */
export const SCENARIO_GLYPH: Array<GlyphPrimitive> = [
  { shape: 'path', d: 'm21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3' },
  { shape: 'path', d: 'M12 9v4' },
  { shape: 'path', d: 'M12 17h.01' },
];
/** The alert colour: the scenario node and the lines that break a requirement are drawn in it. */
export const SCENARIO_INK_PROPERTY = '--fds-color-feedback-error-primary';
/* eslint-enable lingui/no-unlocalized-strings */

export const SCENARIO_LINK_WIDTH = 1.4;
