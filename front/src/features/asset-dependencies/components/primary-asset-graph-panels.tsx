import { SECURITY_NEED_CRITERIA } from '@app/module/client';
import { Button, IconButton } from '@filigran/design-system';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { Link } from '@tanstack/react-router';
import { ChevronRight, ExternalLink, X } from 'lucide-react';
import type { FunctionComponent, ReactNode } from 'react';
import { useContext } from 'react';
import type { SelectionPreviewProps } from '../../../components/shared/selection-preview';
import type {
  PrimaryGraphEdge,
  PrimaryGraphLink,
  PrimaryGraphModel,
  PrimaryGraphNode,
  RequirementAtStake,
  RequirementGraphLink,
} from '../primary-asset-graph-utils';
import type { DownstreamHit } from '../downstream-impact-utils';
import { EmptyValue } from '../../../components/ui/empty-value';
import { chainRequirements, downstreamImpact, flagLoops } from '../downstream-impact-utils';
import { requirementsAtStake as requirementsAtStakeOf } from '../primary-asset-graph-utils';
import { usePrimaryAssetChain } from '../use-primary-asset-chain';
import { usePrimaryAssetScope } from '../hooks/use-primary-asset-scope';
import { overallSecurityNeed } from '../../primary-assets/primary-asset-fields-utils';
import { useTenant } from '../../../providers/tenant-provider';
import { securityCriterionLabel } from '../../primary-assets/primary-asset-fields-labels';
import { SecurityNeedChip } from '../../primary-assets/components/security-need-chip';
import { getLinkStrengthLabel } from '../link-strength-labels';
import { chainText, criteriaText, reachText, targetingWay } from '../requirement-layer-labels';
import { columnGraphPanel } from '../../../components/shared/column-graph';
import { SelectionPreview } from '../../../components/shared/selection-preview';
import { GraphPanelPlacementContext, OVER_CANVAS_PANEL_CLASS } from './graph-panel-placement';
import { BrokenBy } from './broken-by';
import { RequirementLink, RequirementOpenLink } from './requirement-link';
import { DependencyLoops, isLoop } from './dependency-loops';
import { resourceTypeLabel } from './primary-asset-graph';

/* eslint-disable-next-line lingui/no-unlocalized-strings -- a CSS value, not copy */
export const SECTION_RULE = '1px solid var(--fds-border-elevation-subtle-soft)';

export const Panel: FunctionComponent<{ label: string, preview?: SelectionPreviewProps, children: ReactNode }> = ({ label, preview, children }) => {
  const placement = useContext(GraphPanelPlacementContext);
  if (placement === 'beside') {
    return (
      <aside aria-label={label} className="flex w-full flex-col" style={{ borderBottom: SECTION_RULE }}>
        {preview !== undefined && <SelectionPreview {...preview} />}
        {children}
      </aside>
    );
  }
  return (
    <aside
      {...columnGraphPanel}
      aria-label={label}
      className={`${OVER_CANVAS_PANEL_CLASS} overflow-y-auto overflow-x-hidden`}
    >
      {preview !== undefined && <SelectionPreview {...preview} />}
      {children}
    </aside>
  );
};

export const CloseButton: FunctionComponent<{ onClose: () => void }> = ({ onClose }) => (
  <IconButton
    priority="tertiary"
    className="shrink-0"
    aria-label={t`Close the panel`}
    icon={<X className="size-4" aria-hidden />}
    onClick={onClose}
  />
);

export const PropertyRow: FunctionComponent<{ label: string, children: ReactNode }> = ({ label, children }) => (
  <div className="flex min-h-7 items-center justify-between gap-3 txt-sub-content">
    <dt className="text-default-secondary">{label}</dt>
    <dd className="m-0 min-w-0 text-right break-words text-default-primary">{children}</dd>
  </div>
);

const linkFacts = (link: PrimaryGraphLink): string => {
  const strength = getLinkStrengthLabel(link.strength);
  const resource = resourceTypeLabel(link);
  return t`${strength}, runs through ${resource}`;
};

interface NeighbourEntry {
  link: PrimaryGraphLink,
  otherId: string,
  otherName: string,
  /** Left off the canvas by the strength or resource type filter. */
  hidden: boolean,
}

interface NeighbourListProps {
  title: string,
  entries: Array<NeighbourEntry>,
  onSelectNode: (id: string) => void,
}

/** Every link of the asset, the ones the filters leave off the canvas included, so a filter never reads as an absence. */
const NeighbourList: FunctionComponent<NeighbourListProps> = ({ title, entries, onSelectNode }) => (
  <div className="flex flex-col gap-1.5 px-3.5 py-3" style={{ borderTop: SECTION_RULE }}>
    <span className="txt-category text-default-primary">{title}</span>
    {entries.length === 0
      ? <span className="txt-sub-content text-default-secondary"><Trans>None</Trans></span>
      : (
        <ul aria-label={title} className="m-0 flex list-none flex-col gap-1.5 p-0">
          {entries.map(({ link, otherId, otherName, hidden }) => (
            <li key={link.id}>
              {hidden
                ? (
                  <span className="flex w-full flex-col items-start px-2 py-1.5 opacity-60">
                    <span className="txt-sub-content font-medium text-default-primary">{otherName}</span>
                    <span className="txt-sub-content text-default-secondary">{`${linkFacts(link)} · ${t`Hidden by the filters`}`}</span>
                  </span>
                )
                : (
                  <button
                    type="button"
                    className="flex w-full flex-col items-start rounded-[var(--fds-radius-sm)] border-0 bg-transparent px-2 py-1.5 text-left hover:bg-hover"
                    onClick={() => onSelectNode(otherId)}
                  >
                    <span className="txt-sub-content font-medium text-default-primary">{otherName}</span>
                    <span className="txt-sub-content text-default-secondary">{linkFacts(link)}</span>
                  </button>
                )}
            </li>
          ))}
        </ul>
      )}
  </div>
);

export const BrokenTag: FunctionComponent = () => (
  <span className="shrink-0 rounded-full bg-[color-mix(in_srgb,var(--fds-color-feedback-error-primary)_18%,transparent)] px-2 txt-sub-content font-medium text-[var(--fds-color-feedback-error-primary)]">
    <Trans>Broken</Trans>
  </span>
);

interface RequirementsAtStakeListProps {
  entries: Array<RequirementAtStake>,
  nameOf: (id: string) => string,
  /** Left out when the requirements are not drawn: a row then names the scenarios breaking it, which the requirement's own panel does otherwise. */
  onSelectNode?: (id: string) => void,
  brokenBy: ReadonlyMap<string, ReadonlyArray<{ id: string, name: string }>>,
  organizationId: string,
  /** The outage's walk, which gives each requirement its distance and weakest link. */
  hits: ReadonlyArray<DownstreamHit>,
}

/** What an outage of the asset puts at stake, not what it breaks: the criteria let the reader judge. */
const RequirementsAtStakeList: FunctionComponent<RequirementsAtStakeListProps> = ({ entries, nameOf, onSelectNode, brokenBy, organizationId, hits }) => {
  const title = t`Requirements at stake`;
  return (
    <div className="flex flex-col gap-1.5 px-3.5 py-3" style={{ borderTop: SECTION_RULE }}>
      <span className="txt-category text-default-primary">{title}</span>
      {entries.length === 0
        ? <span className="txt-sub-content text-default-secondary"><Trans>None</Trans></span>
        : (
          <ul aria-label={title} className="m-0 flex list-none flex-col gap-1.5 p-0">
            {chainRequirements(entries, hits).map((entry) => {
              const { node, reach } = entry;
              const name = onSelectNode === undefined
                ? <RequirementLink id={node.id} name={node.requirement.name} organizationId={organizationId} className="flex-1 txt-sub-content" />
                : <span className="min-w-0 flex-1 break-words txt-sub-content font-medium text-default-primary">{node.requirement.name}</span>;
              const content = (
                <>
                  <span className="flex w-full items-center gap-2">
                    {name}
                    {node.broken && <BrokenTag />}
                  </span>
                  <span className="txt-sub-content text-default-secondary">
                    {[reachText(reach, nameOf), chainText(entry), criteriaText(node.criteria)].filter((part) => part !== '').join(' · ')}
                  </span>
                </>
              );
              return (
                <li key={node.id}>
                  {onSelectNode === undefined
                    ? (
                      <div className="flex flex-col items-start gap-0.5 px-2 py-1.5">
                        {content}
                        {node.broken && <BrokenBy scenarios={brokenBy.get(node.id) ?? []} organizationId={organizationId} />}
                      </div>
                    )
                    : (
                      <span className="flex items-center gap-1">
                        <button
                          type="button"
                          className="flex min-w-0 flex-1 flex-col items-start gap-0.5 rounded-[var(--fds-radius-sm)] border-0 bg-transparent px-2 py-1.5 text-left hover:bg-hover"
                          onClick={() => onSelectNode(node.id)}
                        >
                          {content}
                        </button>
                        <RequirementOpenLink id={node.id} name={node.requirement.name} organizationId={organizationId} />
                      </span>
                    )}
                </li>
              );
            })}
          </ul>
        )}
    </div>
  );
};

/**
 * What an outage of the asset stops across the risk scope, whatever the filters draw, by the walk
 * the asset's own "If this asset stops" card makes, loops flagged.
 */
const OutageReach: FunctionComponent<{ assetId: string, links: ReadonlyArray<PrimaryGraphLink>, nameOf: (id: string) => string, organizationId: string }> = ({ assetId, links, nameOf, organizationId }) => {
  const hits = flagLoops(links, downstreamImpact(links, assetId), assetId);
  const loops = hits.filter(isLoop);
  const strong = hits.filter((hit) => hit.weakest === 'critical' || hit.weakest === 'important').length;
  return (
    <div className="flex flex-col gap-1.5 px-3.5 py-3" style={{ borderTop: SECTION_RULE }}>
      <span className="txt-category text-default-primary"><Trans>If it stops</Trans></span>
      <dl className="m-0 flex flex-col">
        <PropertyRow label={t`Primary assets hit`}>{hits.length}</PropertyRow>
        <PropertyRow label={t`Through Critical or Important links`}>{strong}</PropertyRow>
      </dl>
      {loops.length > 0 && <DependencyLoops loops={loops} nameOf={nameOf} links={links} organizationId={organizationId} />}
      {hits.length === 0 && (
        <span className="txt-sub-content text-default-secondary">
          <Trans>No primary asset depends on this one.</Trans>
        </span>
      )}
    </div>
  );
};

interface PrimaryAssetGraphNodePanelProps {
  node: PrimaryGraphNode,
  /** The ids of the links the drawing holds, the others being listed as hidden: every link when left out. */
  drawnLinkIds?: ReadonlySet<string>,
  /** What the graph already holds of the risk scope, which spares the panel waiting for it: read from the scope when left out. */
  scope?: { links: ReadonlyArray<PrimaryGraphLink>, assetNames: ReadonlyMap<string, string> },
  organizationId: string,
  /** Left out with the requirements layer off. */
  requirementsAtStake?: Array<RequirementAtStake>,
  /** Over several selected nodes, which one this panel shows. */
  preview?: SelectionPreviewProps,
  /** What the view says of the asset on its own drawing, between its properties and its links. */
  extra?: ReactNode,
  onSelectNode: (id: string) => void,
  onClose: () => void,
}

/** A primary asset as a side panel over any graph, whichever view draws it: the same properties, links and ways to open it. */
export const PrimaryAssetGraphNodePanel: FunctionComponent<PrimaryAssetGraphNodePanelProps> = ({
  node,
  drawnLinkIds,
  scope,
  organizationId,
  requirementsAtStake,
  preview,
  extra,
  onSelectNode,
  onClose,
}) => {
  const { tenantId } = useTenant();
  const chain = usePrimaryAssetChain(organizationId);
  const allLinks = scope?.links ?? chain?.links ?? [];
  const assetNames = scope?.assetNames ?? new Map((chain?.assets ?? []).map((candidate) => [candidate.id, candidate.name]));
  const nameOf = (id: string): string => assetNames.get(id) ?? '';
  const drawnIds = drawnLinkIds ?? new Set(allLinks.map((link) => link.id));
  const neighbours = (own: 'dependentAssetId' | 'providerAssetId', other: 'dependentAssetId' | 'providerAssetId'): Array<NeighbourEntry> => allLinks
    .filter((link) => link[own] === node.id && assetNames.has(link[other]))
    .map((link) => ({ link, otherId: link[other], otherName: assetNames.get(link[other]) ?? '', hidden: !drawnIds.has(link.id) }))
    .sort((first, second) => Number(first.hidden) - Number(second.hidden));
  const { asset } = node;

  return (
    <Panel label={t`Selected primary asset`} preview={preview}>
      <div className="flex items-start gap-2 p-3.5">
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="txt-sub-content text-default-secondary"><Trans>Primary asset</Trans></span>
          <span className="break-words txt-subtitle text-default-primary">{asset.name}</span>
        </span>
        <CloseButton onClose={onClose} />
      </div>
      <dl className="m-0 flex flex-col px-3.5 pb-3">
        <PropertyRow label={t`Business function`}>{asset.businessFunction ?? <EmptyValue />}</PropertyRow>
        <PropertyRow label={t`Overall level`}>
          {node.overallLevel === null ? <EmptyValue /> : <SecurityNeedChip level={node.overallLevel} />}
        </PropertyRow>
      </dl>
      <div className="flex flex-col px-3.5 py-3" style={{ borderTop: SECTION_RULE }}>
        <span className="txt-category text-default-primary"><Trans>Security needs</Trans></span>
        <dl className="m-0 flex flex-col">
          {SECURITY_NEED_CRITERIA.map((criterion) => {
            const level = asset[criterion];
            return (
              <PropertyRow key={criterion} label={securityCriterionLabel(criterion)}>
                {level === null ? <EmptyValue /> : <SecurityNeedChip level={level} />}
              </PropertyRow>
            );
          })}
        </dl>
      </div>
      {extra}
      <NeighbourList title={t`Depends on`} entries={neighbours('dependentAssetId', 'providerAssetId')} onSelectNode={onSelectNode} />
      <NeighbourList title={t`Supports`} entries={neighbours('providerAssetId', 'dependentAssetId')} onSelectNode={onSelectNode} />
      <OutageReach assetId={node.id} links={allLinks} nameOf={nameOf} organizationId={organizationId} />
      {chain !== null && (
        <RequirementsAtStakeList
          entries={requirementsAtStake ?? requirementsAtStakeOf(chain.model, node.id)}
          nameOf={nameOf}
          onSelectNode={requirementsAtStake === undefined ? undefined : onSelectNode}
          brokenBy={chain.brokenBy}
          organizationId={organizationId}
          hits={downstreamImpact(allLinks, node.id)}
        />
      )}
      <div className="flex items-center gap-2 px-3.5 py-3" style={{ borderTop: SECTION_RULE }}>
        <Button asChild priority="primary" className="min-w-0 flex-1">
          <Link
            to="/$tenantId/{-$organizationId}/primary-assets/$primaryAssetId"
            params={{ tenantId, organizationId, primaryAssetId: asset.id }}
          >
            <Trans>Open the asset</Trans>
            <ChevronRight className="size-3.5" aria-hidden />
          </Link>
        </Button>
        <IconButton asChild priority="secondary" aria-label={t`Open in a new tab`} icon={<ExternalLink className="size-4" aria-hidden />}>
          <Link
            to="/$tenantId/{-$organizationId}/primary-assets/$primaryAssetId"
            params={{ tenantId, organizationId, primaryAssetId: asset.id }}
            target="_blank"
            rel="noopener noreferrer"
          />
        </IconButton>
      </div>
    </Panel>
  );
};

interface PrimaryAssetPanelProps extends Omit<PrimaryAssetGraphNodePanelProps, 'node' | 'organizationId'> {
  assetId: string,
  /** The risk scope the asset is read in: its own when left out, as on a graph that spans scopes. */
  organizationId?: string,
}

const PrimaryAssetPanelInScope: FunctionComponent<Omit<PrimaryAssetPanelProps, 'organizationId'> & { organizationId: string }> = ({ assetId, organizationId, ...panel }) => {
  const chain = usePrimaryAssetChain(organizationId);
  const asset = chain?.assets.find((candidate) => candidate.id === assetId);
  if (asset === undefined) {
    return null;
  }
  return <PrimaryAssetGraphNodePanel {...panel} node={{ id: assetId, level: 0, asset, overallLevel: overallSecurityNeed(asset), outsideFilters: false }} organizationId={organizationId} />;
};

/** `PrimaryAssetGraphNodePanel` for a graph that does not hold the asset as a node of its own model: the asset is read from its risk scope. */
export const PrimaryAssetPanel: FunctionComponent<PrimaryAssetPanelProps> = ({ organizationId, ...panel }) => {
  const scope = usePrimaryAssetScope(organizationId === undefined ? panel.assetId : undefined);
  const inScope = organizationId ?? scope;
  return inScope === undefined ? null : <PrimaryAssetPanelInScope {...panel} organizationId={inScope} />;
};

interface PrimaryAssetGraphEdgePanelProps {
  edge: PrimaryGraphEdge,
  model: PrimaryGraphModel,
  onSelectNode: (id: string) => void,
  onClose: () => void,
}

export const PrimaryAssetGraphEdgePanel: FunctionComponent<PrimaryAssetGraphEdgePanelProps> = ({ edge, model, onSelectNode, onClose }) => {
  const nameOf = (id: string): string => model.nodes.find((node) => node.id === id)?.asset.name ?? '';
  const end = (id: string) => (
    <button
      type="button"
      className="w-fit border-0 bg-transparent p-0 text-left txt-category text-default-primary hover:underline"
      onClick={() => onSelectNode(id)}
    >
      {nameOf(id)}
    </button>
  );
  return (
    <Panel label={t`Selected dependency`}>
      <div className="flex items-start gap-2 px-3.5 pt-3.5">
        <span className="min-w-0 flex-1 txt-sub-content text-default-secondary">
          <Trans>Dependency between primary assets</Trans>
        </span>
        <CloseButton onClose={onClose} />
      </div>
      {edge.links.map((link) => (
        <div key={link.id} className="flex flex-col gap-1 px-3.5 py-3">
          {end(link.dependentAssetId)}
          <span className="txt-sub-content text-default-secondary"><Trans>depends on</Trans></span>
          {end(link.providerAssetId)}
          <dl className="m-0 mt-2 flex flex-col">
            <PropertyRow label={t({ message: 'Strength', context: 'of a dependency' })}>{getLinkStrengthLabel(link.strength)}</PropertyRow>
            <PropertyRow label={t`Runs through`}>{link.dependencyResourceTypeName ?? <EmptyValue />}</PropertyRow>
          </dl>
        </div>
      ))}
    </Panel>
  );
};

interface RequirementLinkPanelProps {
  link: RequirementGraphLink,
  model: PrimaryGraphModel,
  onSelectNode: (id: string) => void,
  onClose: () => void,
}

export const RequirementLinkPanel: FunctionComponent<RequirementLinkPanelProps> = ({ link, model, onSelectNode, onClose }) => {
  const requirement = model.requirements.find((node) => node.id === link.source)?.requirement.name ?? '';
  const asset = model.nodes.find((node) => node.id === link.target)?.asset.name ?? '';
  const end = (id: string, name: string) => (
    <button
      type="button"
      className="w-fit border-0 bg-transparent p-0 text-left txt-category text-default-primary hover:underline"
      onClick={() => onSelectNode(id)}
    >
      {name}
    </button>
  );
  return (
    <Panel label={t`Selected requirement link`}>
      <div className="flex items-start gap-2 px-3.5 pt-3.5">
        <span className="min-w-0 flex-1 txt-sub-content text-default-secondary">
          <Trans>Requirement on a primary asset</Trans>
        </span>
        <CloseButton onClose={onClose} />
      </div>
      <div className="flex flex-col gap-1 px-3.5 py-3">
        {end(link.source, requirement)}
        <span className="txt-sub-content text-default-secondary"><Trans>covers</Trans></span>
        {end(link.target, asset)}
        <dl className="m-0 mt-2 flex flex-col">
          <PropertyRow label={t`Targeted`}>{targetingWay(link)}</PropertyRow>
        </dl>
      </div>
    </Panel>
  );
};
