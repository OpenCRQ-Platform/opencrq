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

export const DependencyGraphNodeBadge: FunctionComponent<{ node: DependencyGraphNode, size: 'md' | 'sm' }> = ({ node, size }) => {
  const { effectiveTheme } = useTheme();
  const tintPercent = TINT_ALPHA[effectiveTheme] * 100;
  const { asset } = node;
  if (node.kind === 'scenario') {
    const ink = `var(${SCENARIO_INK_PROPERTY})`;
    return (
      <span aria-hidden className={cn('relative flex shrink-0 items-center justify-center', size === 'md' ? 'size-8' : 'size-[26px]')}>
        <span
          className="absolute size-[68%] rotate-45 rounded-[4px] border-2"
          style={{ borderColor: ink, backgroundColor: `color-mix(in srgb, ${ink} ${tintPercent}%, transparent)` }}
        />
        <TriangleAlert className={size === 'md' ? 'relative size-3.5' : 'relative size-3'} style={{ color: ink }} />
      </span>
    );
  }
  if (node.kind === 'requirement') {
    const ink = `var(${REQUIREMENT_INK_PROPERTY})`;
    return (
      <span
        aria-hidden
        className={cn('flex shrink-0 items-center justify-center rounded-[7px] border-2', size === 'md' ? 'size-8' : 'size-[26px]')}
        style={{ borderColor: ink, backgroundColor: `color-mix(in srgb, ${ink} ${tintPercent}%, transparent)` }}
      >
        <ScrollText className={size === 'md' ? 'size-4' : 'size-3.5'} style={{ color: ink }} />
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
        'flex shrink-0 items-center justify-center border-2',
        size === 'md' ? 'size-8' : 'size-[26px]',
        primary || (node.kind === 'group' && grouped === undefined) ? 'rounded-[7px]' : 'rounded-full',
      )}
      style={inventoried
        ? { borderColor: ring, color: ring, backgroundColor: `color-mix(in srgb, ${ring} ${tintPercent}%, transparent)` }
        : { borderColor: MUTED, color: MUTED, borderStyle: 'dashed' }}
    >
      <AnyIcon name={glyph} size={16} />
    </span>
  );
};
