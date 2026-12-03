import type { FunctionComponent } from 'react';
import type { DependencyGraphNode } from '../dependency-graph-utils';
import { assetDomain, assetDomainColor, categoryGlyph } from '../dependency-graph-utils';
import { TINT_ALPHA } from '../../../components/shared/column-graph-paint';
import { AnyIcon } from '../../../components/ui/gap-icon';
import { useTheme } from '../../../providers/theme-provider';
import { cn } from '../../../utils';

const ACCENT = 'var(--fds-color-filigran-brand-primary)';
const MUTED = 'var(--fds-text-default-secondary)';

export const DependencyGraphNodeBadge: FunctionComponent<{ node: DependencyGraphNode, size: 'md' | 'sm' }> = ({ node, size }) => {
  const { effectiveTheme } = useTheme();
  const tintPercent = TINT_ALPHA[effectiveTheme] * 100;
  const { asset } = node;
  const primary = node.kind === 'primary';
  const ring = primary ? ACCENT : assetDomainColor(asset === null ? 'to_classify' : assetDomain(asset.categoryId));
  const glyph = primary ? 'building-2' : asset === null ? 'globe' : categoryGlyph(asset.categoryId);
  const inventoried = primary || asset !== null;

  return (
    <span
      aria-hidden
      className={cn(
        'flex shrink-0 items-center justify-center border-2',
        size === 'md' ? 'size-8' : 'size-[26px]',
        primary ? 'rounded-[7px]' : 'rounded-full',
      )}
      style={inventoried
        ? { borderColor: ring, color: ring, backgroundColor: `color-mix(in srgb, ${ring} ${tintPercent}%, transparent)` }
        : { borderColor: MUTED, color: MUTED, borderStyle: 'dashed' }}
    >
      <AnyIcon name={glyph} size={16} />
    </span>
  );
};
