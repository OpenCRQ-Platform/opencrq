import { ScrollText, TriangleAlert } from 'lucide-react';
import type { FunctionComponent } from 'react';
import type { DependencyGraphNode } from '../dependency-graph-utils';
import { assetDomain, assetDomainColor, categoryGlyph } from '../dependency-graph-utils';
import { TINT_ALPHA } from '../../../components/shared/column-graph-paint';
import { SCENARIO_INK_PROPERTY } from '../../risk-scenarios/graph/scenario-graph-paint';
import { AnyIcon } from '../../../components/ui/gap-icon';
import { useTheme } from '../../../providers/theme-provider';
import { REQUIREMENT_INK_PROPERTY } from '../../requirements/components/requirements-graph';
import { cn } from '../../../utils';

const ACCENT = 'var(--fds-color-filigran-brand-primary)';
const MUTED = 'var(--fds-text-default-secondary)';

type BadgeSize = 'md' | 'sm' | 'xs';

/** `xs` is OpenCTI's legend swatch: a 20 px disc, a 1.5 px ring and a 13 px icon. */
const SIDE: Record<BadgeSize, string> = { md: 'size-8', sm: 'size-[26px]', xs: 'size-5' };
const RING: Record<BadgeSize, string> = { md: 'border-2', sm: 'border-2', xs: 'border-[1.5px]' };
const GLYPH: Record<BadgeSize, string> = { md: 'size-4', sm: 'size-3.5', xs: 'size-[13px]' };
const SMALL_GLYPH: Record<BadgeSize, string> = { md: 'size-3.5', sm: 'size-3', xs: 'size-[11px]' };

export const DependencyGraphNodeBadge: FunctionComponent<{ node: DependencyGraphNode, size: BadgeSize }> = ({ node, size }) => {
  const { effectiveTheme } = useTheme();
  const tintPercent = TINT_ALPHA[effectiveTheme] * 100;
  const { asset } = node;
  if (node.kind === 'scenario') {
    const ink = `var(${SCENARIO_INK_PROPERTY})`;
    return (
      <span aria-hidden className={cn('relative flex shrink-0 items-center justify-center', SIDE[size])}>
        <span
          className="absolute size-[68%] rotate-45 rounded-[4px] border-2"
          style={{ borderColor: ink, backgroundColor: `color-mix(in srgb, ${ink} ${tintPercent}%, transparent)` }}
        />
        <TriangleAlert className={cn('relative', SMALL_GLYPH[size])} style={{ color: ink }} />
      </span>
    );
  }
  if (node.kind === 'requirement') {
    const ink = `var(${REQUIREMENT_INK_PROPERTY})`;
    return (
      <span
        aria-hidden
        className={cn('flex shrink-0 items-center justify-center rounded-[7px]', SIDE[size], RING[size])}
        style={{ borderColor: ink, backgroundColor: `color-mix(in srgb, ${ink} ${tintPercent}%, transparent)` }}
      >
        <ScrollText className={GLYPH[size]} style={{ color: ink }} />
      </span>
    );
  }
  const primary = node.kind === 'primary';
  const grouped = node.group?.by === 'type' ? node.group.categoryId : undefined;
  const categoryId = asset?.categoryId ?? grouped;
  const ring = primary ? ACCENT : assetDomainColor(categoryId === undefined ? 'to_classify' : assetDomain(categoryId));
  const glyph = primary ? 'building-2' : categoryId === undefined ? 'globe' : categoryGlyph(categoryId);
  const inventoried = primary || categoryId !== undefined;

  return (
    <span
      aria-hidden
      className={cn(
        'flex shrink-0 items-center justify-center',
        SIDE[size],
        RING[size],
        primary || (node.kind === 'group' && grouped === undefined) ? 'rounded-[7px]' : 'rounded-full',
      )}
      style={inventoried
        ? { borderColor: ring, color: ring, backgroundColor: `color-mix(in srgb, ${ring} ${tintPercent}%, transparent)` }
        : { borderColor: MUTED, color: MUTED, borderStyle: 'dashed' }}
    >
      <AnyIcon name={glyph} size={16} className={GLYPH[size]} />
    </span>
  );
};
