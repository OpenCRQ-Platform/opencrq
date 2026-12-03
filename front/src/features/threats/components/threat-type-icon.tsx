import type { ThreatEntityType } from '@app/module/client';
import type { IconSize } from '@filigran/design-system';
import type { FunctionComponent, ReactElement } from 'react';
import type { AnyIconName } from '../../../components/ui/gap-icon';
import { AnyIcon } from '../../../components/ui/gap-icon';

/** OpenCTI's glyph for each threat type. */
export const THREAT_TYPE_ICONS: Record<ThreatEntityType, AnyIconName> = {
  'intrusion-set': 'diamond',
  'threat-actor': 'users',
  'campaign': 'chess-knight',
};

interface ThreatTypeIconProps {
  entityType: ThreatEntityType,
  size?: IconSize,
}

/** Decorative: the type is always worded next to it. */
export const ThreatTypeIcon: FunctionComponent<ThreatTypeIconProps> = ({ entityType, size }): ReactElement => <AnyIcon name={THREAT_TYPE_ICONS[entityType]} size={size ?? 16} className="text-entities-all-threats" />;
