import { Chip, Text } from '@filigran/design-system';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import type { FunctionComponent } from 'react';
import { SectionCard } from '../../../../components/shared';
import { EMPTY_VALUE } from '../../../../utils/empty-value';

type DescriptionCardProps = {
  description: string | null,
  primaryAssets: Array<{ id: string, name: string }>,
  attackOutcome: { name: string } | null,
  owner: { name: string | null } | null,
  /** Shown only for an outcome proposing the choice. */
  framing?: string,
  entryPath?: string,
};

export const DescriptionCard: FunctionComponent<DescriptionCardProps> = ({ description, primaryAssets, attackOutcome, owner, framing, entryPath }) => (
  <SectionCard title={t`Description`} cardClassName="p-4">
    {description && <p>{description}</p>}
    <div className="flex flex-wrap items-center gap-4">
      {primaryAssets.length > 0 && (
        <div className="flex items-center gap-2">
          <Text as="span" variant="content-compact" className="text-default-secondary">
            <Trans>Primary Assets</Trans>:
          </Text>
          <div className="flex flex-wrap gap-1">
            {primaryAssets.map((asset) => (
              <Chip key={asset.id} label={asset.name} />
            ))}
          </div>
        </div>
      )}
      {attackOutcome && (
        <div className="flex items-center gap-2">
          <Text as="span" variant="content-compact" className="text-default-secondary">
            <Trans>Attack Outcome</Trans>:
          </Text>
          <Chip label={attackOutcome.name} />
        </div>
      )}
      {framing !== undefined && (
        <div className="flex items-center gap-2">
          <Text as="span" variant="content-compact" className="text-default-secondary">
            <Trans>Framing</Trans>:
          </Text>
          <Chip label={framing} />
        </div>
      )}
      {entryPath !== undefined && (
        <div className="flex items-center gap-2">
          <Text as="span" variant="content-compact" className="text-default-secondary">
            <Trans>Entry path</Trans>:
          </Text>
          <Chip label={entryPath} />
        </div>
      )}
      <div className="flex items-center gap-2">
        <Text as="span" variant="content-compact" className="text-default-secondary">
          <Trans>Owner</Trans>:
        </Text>
        {owner?.name ? <Chip label={owner.name} /> : <Text as="span" variant="content-compact">{EMPTY_VALUE}</Text>}
      </div>
    </div>
  </SectionCard>
);
