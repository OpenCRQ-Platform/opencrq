import type { SupportToPrimaryLinkRole } from '@app/module/client';
import { inheritedCriteriaOfRoles } from '@app/module/client';
import { t } from '@lingui/core/macro';
import type { FunctionComponent, ReactNode } from 'react';
import type { BlastRadiusHit } from '../blast-radius-utils';
import type { PrimaryGraphModel } from '../primary-asset-graph-utils';
import type { RequirementEnd } from './blast-radius-graph';
import { Text } from '@filigran/design-system';
import { getLinkRoleLabel } from '../link-role-labels';
import { GraphLinkPanelHeader } from '../../../components/shared/graph-link-panel-header';
import { InheritedCriteriaLegend, InheritedCriteriaTiles } from './link-role-display';
import { Panel, PrimaryAssetGraphEdgePanel, PropertyRow, RequirementLinkPanel, SECTION_RULE } from './primary-asset-graph-panels';

interface BlastDirectLinkPanelProps {
  supportingName: string,
  primaryName: string,
  /** What the supporting asset does for the primary asset. */
  roles: ReadonlyArray<SupportToPrimaryLinkRole>,
  onClose: () => void,
}

/** The card of the link a failing supporting asset has with a primary asset: its roles, which the card of a link between primary assets has no use for. */
export const BlastDirectLinkPanel: FunctionComponent<BlastDirectLinkPanelProps> = ({ supportingName, primaryName, roles, onClose }) => (
  <Panel label={t`Selected link`}>
    <GraphLinkPanelHeader type="depends_on" source={{ node: null, name: primaryName }} target={{ node: null, name: supportingName }} onClose={onClose} />
    <div className="flex flex-col gap-1 px-3.5 py-3" style={{ borderTop: SECTION_RULE }}>
      <dl className="m-0 flex flex-col gap-2">
        <PropertyRow label={t`Roles`}>{roles.length === 0 ? t`Direct` : roles.map(getLinkRoleLabel).join(', ')}</PropertyRow>
        {roles.length > 0 && (
          <div className="flex items-center justify-between gap-3">
            <Text as="dt" variant="content-compact" className="flex items-center gap-1.5 text-default-secondary">
              {t`Inherited criteria`}
              <InheritedCriteriaLegend />
            </Text>
            <dd className="m-0"><InheritedCriteriaTiles criteria={inheritedCriteriaOfRoles(roles)} /></dd>
          </div>
        )}
      </dl>
    </div>
  </Panel>
);

interface BlastLinkPanelProps {
  /** The id the blast radius drawing gives the link: its two ends, the one the outage leaves first. */
  linkId: string,
  hits: ReadonlyArray<BlastRadiusHit>,
  /** The primary assets and requirements of the risk scope with the links between them. */
  model: PrimaryGraphModel,
  /** The requirements the drawing hangs past the assets whose outage puts them at stake, with the requirement each slot stands for. */
  requirementEnds?: ReadonlyArray<RequirementEnd & { requirementId: string }>,
  /** Set where the drawing is read from a requirement: the links it has with the assets it covers. */
  centreRequirementId?: string,
  rolesOf?: (assetId: string) => ReadonlyArray<SupportToPrimaryLinkRole>,
  nameOf: (id: string) => string,
  onSelectNode: (id: string) => void,
  onClose: () => void,
}

/** The card of a link of a blast radius: the one the other views open for the same link, whatever the ends are. */
export const BlastLinkPanel = ({ linkId, hits, model, requirementEnds, centreRequirementId, rolesOf, nameOf, onSelectNode, onClose }: BlastLinkPanelProps): ReactNode => {
  const end = requirementEnds?.find((candidate) => `${candidate.parentId}>${candidate.id}` === linkId);
  if (end !== undefined) {
    const link = model.requirementLinks.find((candidate) => candidate.requirementId === end.requirementId && candidate.target === end.parentId);
    return link === undefined ? null : <RequirementLinkPanel link={link} model={model} onSelectNode={onSelectNode} onClose={onClose} />;
  }
  const hit = hits.find((candidate) => `${candidate.parentId}>${candidate.assetId}` === linkId);
  if (hit === undefined) {
    return null;
  }
  if (hit.linkStrength === null) {
    if (centreRequirementId !== undefined) {
      const link = model.requirementLinks.find((candidate) => candidate.requirementId === centreRequirementId && candidate.target === hit.assetId);
      return link === undefined ? null : <RequirementLinkPanel link={link} model={model} onSelectNode={onSelectNode} onClose={onClose} />;
    }
    return <BlastDirectLinkPanel supportingName={nameOf(hit.parentId)} primaryName={nameOf(hit.assetId)} roles={rolesOf?.(hit.assetId) ?? []} onClose={onClose} />;
  }
  const edge = model.edges.find((candidate) => (candidate.source === hit.assetId && candidate.target === hit.parentId) || (candidate.source === hit.parentId && candidate.target === hit.assetId));
  return edge === undefined ? null : <PrimaryAssetGraphEdgePanel edge={edge} model={model} onSelectNode={onSelectNode} onClose={onClose} />;
};
