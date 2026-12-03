import type { GlyphPrimitive } from './column-graph-paint';
import type { GraphColor, GraphEntityNode } from './graph-entity-types';
import type { AnyIconName } from '../ui/gap-icon';

/** Resolved from the theme by the painter, so a badge reads in both themes. */
export type GraphBadgeTone = 'neutral' | 'info' | 'success' | 'warning' | 'error' | 'accent';

export interface GraphBadge {
  /** Stable among the badges of its provider; `badgesOfNode` prefixes it with the provider id. */
  key: string,
  /** In the DOM: the hover card and the legend. */
  icon?: AnyIconName,
  /** The same glyph on the canvas; a badge with neither glyph nor value is drawn as a dot. */
  glyph?: ReadonlyArray<GlyphPrimitive>,
  tone: GraphBadgeTone,
  /** Only a colour the data itself carries, such as a severity band's: the tone otherwise. */
  color?: GraphColor,
  /** Translated, read by the hover card, the accessible list and the export. */
  label: string,
  /** The legend entry's name, when the label is the node's own. */
  legendLabel?: string,
  /** Short text drawn in a pill, such as a count. */
  value?: string | number,
}

export interface GraphBadgeProvider {
  /** Registering the same id again replaces the provider. */
  id: string,
  /** Among badges of the same tone, lower is drawn first. */
  order?: number,
  /** The entity types it reads; every type when left out. */
  appliesTo?: ReadonlyArray<string>,
  /**
   * Reads its own fields from `node.data` and returns `[]` when they are absent. Never throws, never
   * fetches. At most one badge per node: of several, the most severe is kept.
   */
  badgesFor: (node: GraphEntityNode) => ReadonlyArray<GraphBadge>,
}

/** Drawn on a node at most; the others are counted in a "+N" marker and listed in the hover card. */
export const MAX_DRAWN_BADGES = 3;

/** Most severe first, so that a failed or blocking state is never the badge left out. */
const TONE_SEVERITY: Record<GraphBadgeTone, number> = { error: 0, warning: 1, accent: 2, info: 3, success: 4, neutral: 5 };

export const BADGE_TONE_COLOR: Record<GraphBadgeTone, GraphColor> = {
  neutral: { property: '--fds-icon-default', fallback: '#0b0b0b' },
  info: { property: '--fds-color-feedback-info-primary', fallback: '#0079a8' },
  success: { property: '--fds-color-feedback-success-primary', fallback: '#17ab1f' },
  warning: { property: '--fds-color-feedback-warning-primary', fallback: '#e6700f' },
  error: { property: '--fds-color-feedback-error-primary', fallback: '#e51e10' },
  accent: { property: '--fds-color-filigran-brand-primary', fallback: '#0079a8' },
};

const providers = new Map<string, GraphBadgeProvider>();

/** Adds a badge provider to every graph; returns the function that removes it. */
export const registerGraphBadgeProvider = (provider: GraphBadgeProvider): (() => void) => {
  providers.set(provider.id, provider);
  return () => {
    if (providers.get(provider.id) === provider) {
      providers.delete(provider.id);
    }
  };
};

const bySeverity = (first: GraphBadge, second: GraphBadge): number => TONE_SEVERITY[first.tone] - TONE_SEVERITY[second.tone];

/**
 * Every badge of a node, one per provider, the most severe first and in provider order within a
 * tone, its key prefixed with the provider id. A provider that throws is skipped for that node
 * rather than breaking the drawing of the whole graph.
 */
export const badgesOfNode = (node: GraphEntityNode): Array<GraphBadge> => [...providers.values()]
  .filter((provider) => provider.appliesTo === undefined || provider.appliesTo.includes(node.type))
  .sort((first, second) => (first.order ?? 100) - (second.order ?? 100) || first.id.localeCompare(second.id))
  .flatMap((provider) => {
    try {
      const [mostSevere] = [...provider.badgesFor(node)].sort(bySeverity);
      return mostSevere === undefined ? [] : [{ ...mostSevere, key: `${provider.id}:${mostSevere.key}` }];
    } catch {
      return [];
    }
  })
  .sort(bySeverity);

/** The badges drawn on the canvas and the number left for the "+N" marker. */
export const drawnBadges = (badges: ReadonlyArray<GraphBadge>): { drawn: Array<GraphBadge>, more: number } => ({
  drawn: badges.slice(0, MAX_DRAWN_BADGES),
  more: Math.max(0, badges.length - MAX_DRAWN_BADGES),
});

export const badgeColor = (badge: GraphBadge): GraphColor => badge.color ?? BADGE_TONE_COLOR[badge.tone];
