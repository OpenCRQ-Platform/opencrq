import type { FunctionComponent } from 'react';
import type { GraphLook } from './graph-entity-types';
import { useTheme } from '../../providers/theme-provider';
import { cn } from '../../utils';
import { AnyIcon } from '../ui/gap-icon';
import { TINT_ALPHA } from './column-graph-paint';
import { cssGraphColor } from './graph-entity-paint';
import { graphEntityType } from './graph-entity-types';

export type GraphSwatchSize = 'md' | 'sm' | 'xs';

/** `xs` is the legend's swatch: a 20 px shape, a 1.5 px outline and a 13 px icon. */
const SIDE: Record<GraphSwatchSize, string> = { md: 'size-8', sm: 'size-[26px]', xs: 'size-5' };
const OUTLINE: Record<GraphSwatchSize, string> = { md: 'border-2', sm: 'border-2', xs: 'border-[1.5px]' };
const ICON: Record<GraphSwatchSize, string> = { md: 'size-4', sm: 'size-3.5', xs: 'size-[13px]' };
const SMALL_ICON: Record<GraphSwatchSize, string> = { md: 'size-3.5', sm: 'size-3', xs: 'size-[11px]' };

interface GraphEntitySwatchProps {
  look: Pick<GraphLook, 'shape' | 'icon' | 'color'>,
  size: GraphSwatchSize,
  /** A node standing for more than the reader sees of it. */
  dashed?: boolean,
}

/** An entity's look in the DOM, as the canvas draws its node. */
export const GraphEntitySwatch: FunctionComponent<GraphEntitySwatchProps> = ({ look, size, dashed }) => {
  const { effectiveTheme } = useTheme();
  const ink = cssGraphColor(look.color, effectiveTheme);
  // eslint-disable-next-line lingui/no-unlocalized-strings -- CSS values, not copy
  const fill = { borderColor: ink, backgroundColor: `color-mix(in srgb, ${ink} ${TINT_ALPHA[effectiveTheme] * 100}%, transparent)`, borderStyle: dashed === true ? 'dashed' : undefined };
  if (look.shape === 'diamond') {
    return (
      <span aria-hidden className={cn('relative flex shrink-0 items-center justify-center', SIDE[size])}>
        <span className="absolute size-[68%] rotate-45 rounded-[4px] border-2" style={fill} />
        <span className="relative inline-flex" style={{ color: ink }}><AnyIcon name={look.icon} size={16} className={SMALL_ICON[size]} /></span>
      </span>
    );
  }
  return (
    <span
      aria-hidden
      className={cn('flex shrink-0 items-center justify-center', SIDE[size], OUTLINE[size], look.shape === 'square' ? 'rounded-[7px]' : 'rounded-full')}
      style={fill}
    >
      <span className="inline-flex" style={{ color: ink }}><AnyIcon name={look.icon} size={16} className={ICON[size]} /></span>
    </span>
  );
};

/** The look of a registered type in the DOM, for a legend row or a filter option; nothing for a type no feature registered. */
export const GraphEntityTypeSwatch: FunctionComponent<{ type: string, size?: GraphSwatchSize }> = ({ type, size }) => {
  const look = graphEntityType(type)?.look;
  return look === undefined ? null : <GraphEntitySwatch look={look} size={size ?? 'xs'} />;
};

/** The colour of a registered type, as a style attribute takes it. */
export const useEntityTypeInk = (type: string): string => {
  const { effectiveTheme } = useTheme();
  const look = graphEntityType(type)?.look;
  return look === undefined ? 'var(--fds-text-default-secondary)' : cssGraphColor(look.color, effectiveTheme);
};
