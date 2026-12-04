import type { FunctionComponent } from 'react';
import { Chip, Icon, Text } from '@filigran/design-system';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import type { CapabilityCrosswalk } from '../types/capability';
import { SectionCard } from '../../../../components/shared';
import { groupCrosswalkByFramework } from '../utils/crosswalk-frameworks';

interface CrosswalkSectionProps {
  crosswalk: Array<CapabilityCrosswalk>,
}

export const CrosswalkSection: FunctionComponent<CrosswalkSectionProps> = ({ crosswalk }) => {
  const groups = groupCrosswalkByFramework(crosswalk);

  return (
    <SectionCard title={t`Crosswalk to external frameworks`}>
      <div className="flex items-start gap-2">
        <Icon name="waypoints" size={16} className="mt-0.5 shrink-0 text-default-secondary" />
        <Text variant="content-compact" className="text-default-secondary">
          <Trans>
            This control is equivalent to the requirements and controls listed below in external
            frameworks and standards. Use them to map your existing compliance work onto this catalogue.
          </Trans>
        </Text>
      </div>

      <div className="grid grid-cols-1 gap-x-8 gap-y-5 md:grid-cols-2">
        {groups.map((group) => (
          <div key={group.framework} className="flex flex-col gap-2">
            <div className="flex items-baseline gap-2">
              <Text as="span" variant="title-xs">{group.label}</Text>
              <Text as="span" variant="content-compact" className="text-default-secondary">{group.externalIds.length}</Text>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {group.externalIds.map((externalId) => (
                <Chip key={externalId} className="font-mono" label={externalId} />
              ))}
            </div>
          </div>
        ))}
      </div>
    </SectionCard>
  );
};
