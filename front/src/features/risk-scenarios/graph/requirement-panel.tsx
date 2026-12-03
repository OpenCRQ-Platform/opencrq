import { Button, Text } from '@filigran/design-system';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { Link } from '@tanstack/react-router';
import { ChevronRight } from 'lucide-react';
import type { FunctionComponent } from 'react';
import type { SelectionPreviewProps } from '../../../components/shared/selection-preview';
import type { GraphRequirement } from './scenario-graph-utils';
import { useTenant } from '../../../providers/tenant-provider';
import { interestedPartiesText } from '../../interested-parties/interested-parties-utils';
import { CloseButton, Panel, PropertyRow, SECTION_RULE } from '../../asset-dependencies/components/primary-asset-graph-panels';

interface RequirementPanelProps {
  requirement: GraphRequirement,
  organizationId: string,
  preview?: SelectionPreviewProps,
  onClose: () => void,
}

/** A requirement as a side panel over a graph: absolutely placed, so its parent is the positioned graph area. */
export const RequirementPanel: FunctionComponent<RequirementPanelProps> = ({ requirement, organizationId, preview, onClose }) => {
  const { tenantId } = useTenant();
  return (
    <Panel label={t`Selected requirement`} preview={preview}>
      <div className="flex items-start gap-2 p-3.5">
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <Text as="span" variant="content-compact" className="text-default-secondary"><Trans>Requirement</Trans></Text>
          <Text as="span" variant="title-sm" className="break-words text-default-primary">{requirement.name}</Text>
        </span>
        <CloseButton onClose={onClose} />
      </div>
      <dl className="m-0 flex flex-col px-3.5 pb-3">
        <PropertyRow label={t`Interested party`}>{interestedPartiesText(requirement.interestedParties)}</PropertyRow>
      </dl>
      <div className="flex flex-col gap-2 px-3.5 py-3" style={{ borderTop: SECTION_RULE }}>
        <Button asChild priority="primary" className="w-full">
          <Link
            to="/$tenantId/{-$organizationId}/requirements/$requirementId"
            params={{ tenantId, organizationId, requirementId: requirement.id }}
          >
            <Trans>Open the requirement</Trans>
            <ChevronRight className="size-3.5" aria-hidden />
          </Link>
        </Button>
      </div>
    </Panel>
  );
};
