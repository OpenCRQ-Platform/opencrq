import { Icon } from '@filigran/design-system';
import type { IconName, IconSize } from '@filigran/design-system';
import {
  AppWindow,
  Banknote,
  Cable,
  Calculator,
  CircleDot,
  Coins,
  Cpu,
  Crosshair,
  Crown,
  Diamond,
  DollarSign,
  Droplets,
  Factory,
  FileCheck,
  FileJson,
  FileXCorner,
  Gauge,
  GitBranch,
  GitMerge,
  Globe,
  HeartPulse,
  Hotel,
  LockOpen,
  Maximize,
  Merge,
  MoveRight,
  Pause,
  PenLine,
  Pickaxe,
  Plane,
  RadioTower,
  Rss,
  Ruler,
  Scan,
  ScrollText,
  SearchX,
  ServerOff,
  Shapes,
  ShieldAlert,
  ShieldX,
  ShoppingCart,
  Smartphone,
  TrendingDown,
  TrendingUp,
  Truck,
  Undo2,
  UserRound,
  Wheat,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { cn } from '../../utils';

// FDS-WORKAROUND #2 (fds-migration/LIBRARY-FEEDBACK.md)
/*
 * The glyphs the product draws that the design system's Icon does not ship yet, reported upstream as a
 * component gap. Keys are lucide's kebab-case names, the vocabulary the design system's own names follow.
 * When a release ships one, delete its entry: every <GapIcon name="..."> of it stops compiling and moves
 * to <Icon>. This is the only file allowed to import lucide-react.
 */
export const GAP_ICONS = {
  'app-window': AppWindow,
  'banknote': Banknote,
  'cable': Cable,
  'calculator': Calculator,
  'circle-dot': CircleDot,
  'coins': Coins,
  'cpu': Cpu,
  'crosshair': Crosshair,
  'crown': Crown,
  'diamond': Diamond,
  'dollar-sign': DollarSign,
  'droplets': Droplets,
  'factory': Factory,
  'file-check': FileCheck,
  'file-json': FileJson,
  'file-x-corner': FileXCorner,
  'gauge': Gauge,
  'git-branch': GitBranch,
  'git-merge': GitMerge,
  'globe': Globe,
  'heart-pulse': HeartPulse,
  'hotel': Hotel,
  'lock-open': LockOpen,
  'maximize': Maximize,
  'merge': Merge,
  'move-right': MoveRight,
  'pause': Pause,
  'pen-line': PenLine,
  'pickaxe': Pickaxe,
  'plane': Plane,
  'radio-tower': RadioTower,
  'rss': Rss,
  'ruler': Ruler,
  'scan': Scan,
  'scroll-text': ScrollText,
  'search-x': SearchX,
  'server-off': ServerOff,
  'shapes': Shapes,
  'shield-alert': ShieldAlert,
  'shield-x': ShieldX,
  'shopping-cart': ShoppingCart,
  'smartphone': Smartphone,
  'trending-down': TrendingDown,
  'trending-up': TrendingUp,
  'truck': Truck,
  'undo-2': Undo2,
  'user-round': UserRound,
  'wheat': Wheat,
  'zoom-in': ZoomIn,
  'zoom-out': ZoomOut,
} as const satisfies Record<string, LucideIcon>;

export type GapIconName = keyof typeof GAP_ICONS;

/** A name the design system ships or one of the stopgap glyphs, for a map that holds both kinds. */
export type AnyIconName = IconName | GapIconName;

type A11yProps = { 'aria-label'?: never } | { 'aria-label': string };

export type GapIconProps = {
  name: GapIconName,
  /** The sizes the design system's Icon allows, always passed: lucide's own default would be 24. */
  size: IconSize,
  /** The colour comes from the text colour (`currentColor`). */
  className?: string,
} & A11yProps;

export type AnyIconProps = Omit<GapIconProps, 'name'> & { name: AnyIconName };

const SIZE_CLASSES: Record<IconSize, string> = {
  16: 'size-4',
  20: 'size-5',
  24: 'size-6',
};

const isGapIconName = (name: AnyIconName): name is GapIconName => Object.hasOwn(GAP_ICONS, name);

/** `Icon`'s API for a glyph the design system lacks: decorative unless given an `aria-label`. */
export const GapIcon = ({ name, size, className, 'aria-label': ariaLabel }: GapIconProps) => {
  const Glyph = GAP_ICONS[name];
  return (
    <Glyph
      width={size}
      height={size}
      {...(ariaLabel ? { 'role': 'img', 'aria-label': ariaLabel } : { 'aria-hidden': true })}
      className={cn('inline-block shrink-0 align-middle', SIZE_CLASSES[size], className)}
    />
  );
};

/** One of the two, for a name read from a map that holds design system and stopgap glyphs. */
export const AnyIcon = ({ name, size, className, 'aria-label': ariaLabel }: AnyIconProps) => {
  if (isGapIconName(name)) {
    return ariaLabel ? <GapIcon name={name} size={size} className={className} aria-label={ariaLabel} /> : <GapIcon name={name} size={size} className={className} />;
  }
  return ariaLabel ? <Icon name={name} size={size} className={className} aria-label={ariaLabel} /> : <Icon name={name} size={size} className={className} />;
};
