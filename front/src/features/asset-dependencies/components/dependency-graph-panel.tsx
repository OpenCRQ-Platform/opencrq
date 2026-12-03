import { Button, Chip, Icon, IconButton, Spinner, Text, Tooltip, TooltipContent, TooltipTrigger } from '@filigran/design-system';
import type { SupportToPrimaryLinkRole } from '@app/module/client';
import { postureBandForScore, postureSeverityBand, resolveSeverityBand, wholePercent } from '@app/module/client';
import { plural, t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { Link } from '@tanstack/react-router';
import { ExternalLink, Eye } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import type { FunctionComponent, ReactNode } from 'react';
import type {
  DependencyGraphEdge,
  DependencyGraphModel,
  DependencyGraphNode,
  DependencyGraphPayloadAsset,
  DrawnEdge,
  GraphGrammar,
  PrimaryNeighbour,
} from '../dependency-graph-utils';
import type { SelectionPreviewProps } from '../../../components/shared/selection-preview';
import type { GraphActionContext } from '../../../components/shared/graph-node-actions';
import {
  criticalityRingProperty,
  drawnEdgeBetween,
  findingPills,
  INTERNET_NODE_ID,
  isRelationLinkKind,
  nodeNeighbours,
  PRIMARY_LINK_COLOR_PROPERTY,
  primaryNeighbours,
} from '../dependency-graph-utils';
import { LINK_INK, TINT_ALPHA } from '../../../components/shared/column-graph-paint';
import { TooltipHintProvider } from '../../../components/shared';
import { AssetName } from '../../../components/shared/asset-name';
import { EmptyValue } from '../../../components/ui/empty-value';
import { useTRPC } from '../../../lib';
import { useTheme } from '../../../providers/theme-provider';
import { useTenant } from '../../../providers/tenant-provider';
import {
  EMPTY_VALUE,
  formatDate,
  getAssetCategoryLabel,
  getAssetCriticalityLabel,
  getAssetExposureLabel,
} from '../../../utils';
import { ExplanationDialogButton, ScoreGaugeMark, severityBandLabel } from '../../finding-score';
import { CrqPostureExplanation } from '../../supporting-assets/components/crq-posture-explanation';
import { assetRelationGroupLabel, assetRelationSourceLabel } from '../../supporting-assets/asset-relation-labels';
import { usePrimaryAssetScope } from '../hooks/use-primary-asset-scope';
import { getLinkRoleLabel } from '../link-role-labels';
import { getLinkStrengthLabel } from '../link-strength-labels';
import { columnGraphPanel } from '../../../components/shared/column-graph';
import { SelectionPreview } from '../../../components/shared/selection-preview';
import { isMoreNode } from '../supporting-asset-folds-utils';
import { graphNodeActionsFor } from '../../../components/shared/graph-node-actions';
import { resolveEntity } from '../../../components/shared/graph-entity-types';
import { badgesOfNode } from '../../../components/shared/graph-badges';
import { AGGREGATE_NODE, GROUP_NODE, INTERNET_NODE, isTechnicalNode } from '../../../components/shared/graph-technical-nodes';
import { PRIMARY_ASSET_TYPE } from '../asset-entity-types';
import { OVER_CANVAS_PANEL_CLASS } from './graph-panel-placement';
import { findingCountLabel, postureScoreLabel } from './asset-findings-labels';
import { CriticalityBandPill } from './criticality-band-pill';
import { DependencyGraphNodeBadge } from './dependency-graph-node-badge';
import { groupNodeName } from './node-group-labels';

/** Past this many names a neighbour line stops listing and counts the rest. */
const MAX_NAMED_NEIGHBOURS = 3;
/* eslint-disable-next-line lingui/no-unlocalized-strings -- a CSS value, not copy */
const SECTION_RULE = '1px solid var(--fds-border-elevation-subtle-soft)';

interface DependencyGraphPanelProps {
  node: DependencyGraphNode,
  model: DependencyGraphModel,
  /** Read for the internet node alone, which stands for every asset reachable from the internet. */
  exposedAssetCount: number,
  edges: Array<DrawnEdge>,
  /** False on the page of the asset itself, where a link to it would lead nowhere. */
  opensItsPage: boolean,
  onSelectEdge: (edgeId: string) => void,
  onEditLink: (link: DependencyGraphEdge) => void,
  onClose: () => void,
  impactExplanation?: (assetId: string) => ReactNode,
  grammar?: GraphGrammar,
  /** Over several selected nodes, which one this panel shows. */
  preview?: SelectionPreviewProps,
  /** What the actions an entity type registers run with; without it the panel offers none. */
  actionContext?: GraphActionContext,
}

const formatObservation = (value: string | null): string => (value === null ? EMPTY_VALUE : formatDate(value));

/** An aggregate node has no name of its own: it is the count of the assets it stands for. */
const neighbourName = (node: DependencyGraphNode): string => {
  if (node.group !== undefined) {
    return groupNodeName(node.group, node.hiddenProviderCount, isMoreNode(node));
  }
  if (node.type !== AGGREGATE_NODE) {
    return node.label;
  }
  return node.primaryFoldSide === undefined
    ? plural(node.hiddenProviderCount, { one: '# asset', other: '# assets' })
    : plural(node.hiddenProviderCount, { one: '# primary asset', other: '# primary assets' });
};

/** How many assets a neighbour stands for: an aggregate node is all the assets it folds. */
const assetWeight = (node: DependencyGraphNode): number =>
  (node.type === AGGREGATE_NODE || node.type === GROUP_NODE ? node.hiddenProviderCount : 1);

/** The roles travel in the trigger's name too, since a tooltip opens on hover and focus alone. */
const LinkRolesHint: FunctionComponent<{ name: string, roles: ReadonlyArray<SupportToPrimaryLinkRole> }> = ({ name, roles }) => {
  const listed = roles.map(getLinkRoleLabel).join(', ');
  return (
    <TooltipHintProvider>
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            aria-label={t`Roles of the link with ${name}: ${listed}`}
            className="ml-1 inline-flex size-5 shrink-0 cursor-help items-center justify-center rounded-[var(--fds-radius-sm)] border-0 bg-transparent p-0 text-default-secondary hover:text-default-primary"
          >
            <Icon name="info" size={16} />
          </button>
        </TooltipTrigger>
        <TooltipContent side="top">{t`Roles: ${listed}`}</TooltipContent>
      </Tooltip>
    </TooltipHintProvider>
  );
};

/** The rest is counted in assets, not in nodes, so a folded aggregate past the cut keeps its size. */
const NeighbourList: FunctionComponent<{
  title: string,
  node: DependencyGraphNode,
  neighbours: Array<DependencyGraphNode>,
  model: DependencyGraphModel,
  edges: Array<DrawnEdge>,
  onSelectEdge: (edgeId: string) => void,
  onEditLink: (link: DependencyGraphEdge) => void,
}> = ({ title, node, neighbours, model, edges, onSelectEdge, onEditLink }) => {
  const rest = neighbours.slice(MAX_NAMED_NEIGHBOURS).reduce((sum, neighbour) => sum + assetWeight(neighbour), 0);
  return (
    <div className="flex flex-col gap-0.5">
      <Text as="span" variant="content-compact" className="flex items-center gap-2 text-default-secondary">
        <span aria-hidden className="h-0.5 w-3 rounded-full" style={{ backgroundColor: LINK_INK }} />
        {title}
      </Text>
      <ul aria-label={title} className="m-0 flex list-none flex-col p-0">
        {neighbours.slice(0, MAX_NAMED_NEIGHBOURS).map((neighbour) => {
          const edge = drawnEdgeBetween(edges, node.id, neighbour.id);
          const name = neighbourName(neighbour);
          // Only a link to a primary asset has roles, and the card is the primary's or its supporting asset's.
          const primaryLink = model.links.find((link) => link.roles !== null
            && ((link.source === neighbour.id && link.target === node.id) || (link.source === node.id && link.target === neighbour.id)));
          return (
            <Text as="li" variant="content-compact" key={neighbour.id} className="flex min-h-7 items-center text-default-primary">
              <span aria-hidden className="mx-2 size-1 shrink-0 rounded-full bg-[color:var(--fds-text-default-secondary)]" />
              <span title={name} className="min-w-0 truncate font-medium">{name}</span>
              {primaryLink !== undefined && primaryLink.roles !== null && <LinkRolesHint name={name} roles={primaryLink.roles} />}
              <span className="flex-1" />
              {primaryLink !== undefined && (
                <IconButton
                  priority="tertiary"
                  className="shrink-0"
                  aria-label={t`Edit the link with ${name}`}
                  icon={<Icon name="pencil" size={16} />}
                  onClick={() => onEditLink(primaryLink)}
                />
              )}
              {edge !== undefined && (
                <IconButton
                  priority="tertiary"
                  className="shrink-0"
                  aria-label={t`Show the link with ${name} in the graph`}
                  icon={<Icon name="eye" size={16} />}
                  onClick={() => onSelectEdge(edge.id)}
                />
              )}
            </Text>
          );
        })}
        {rest > 0 && (
          <Text as="li" variant="content-compact" className="flex min-h-7 items-center pl-5 text-default-secondary">
            {plural(rest, { one: 'and # more', other: 'and # more' })}
          </Text>
        )}
      </ul>
    </div>
  );
};

const PrimaryNeighbourList: FunctionComponent<{
  title: string,
  node: DependencyGraphNode,
  neighbours: Array<PrimaryNeighbour>,
  edges: Array<DrawnEdge>,
  onSelectEdge: (edgeId: string) => void,
}> = ({ title, node, neighbours, edges, onSelectEdge }) => {
  const rest = neighbours.slice(MAX_NAMED_NEIGHBOURS).reduce((sum, neighbour) => sum + assetWeight(neighbour.node), 0);
  return (
    <div className="flex flex-col gap-0.5">
      <Text as="span" variant="content-compact" className="flex items-center gap-2 text-default-secondary">
        <span aria-hidden className="h-0.5 w-3 rounded-full" style={{ backgroundColor: `var(${PRIMARY_LINK_COLOR_PROPERTY})` }} />
        {title}
      </Text>
      <ul aria-label={title} className="m-0 flex list-none flex-col p-0">
        {neighbours.slice(0, MAX_NAMED_NEIGHBOURS).map((neighbour) => {
          const name = neighbourName(neighbour.node);
          const edge = drawnEdgeBetween(edges, node.id, neighbour.node.id);
          return (
            <Text as="li" key={neighbour.node.id} variant="content-compact" className="flex min-h-7 items-center gap-2 text-default-primary">
              <span aria-hidden className="mx-2 size-1 shrink-0 rounded-full bg-[color:var(--fds-text-default-secondary)]" />
              <span title={name} className="min-w-0 flex-1 truncate font-medium">{name}</span>
              {neighbour.strength !== null && <span className="shrink-0 text-default-secondary">{getLinkStrengthLabel(neighbour.strength)}</span>}
              {edge !== undefined && (
                <IconButton
                  priority="tertiary"
                  className="shrink-0"
                  aria-label={t`Show the link with ${name} in the graph`}
                  icon={<Eye className="size-3.5" aria-hidden />}
                  onClick={() => onSelectEdge(edge.id)}
                />
              )}
            </Text>
          );
        })}
        {rest > 0 && (
          <Text as="li" variant="content-compact" className="flex min-h-7 items-center pl-5 text-default-secondary">
            {plural(rest, { one: 'and # more', other: 'and # more' })}
          </Text>
        )}
      </ul>
    </div>
  );
};

interface RelationGroup {
  title: string,
  rows: Array<{ link: DependencyGraphEdge, other: DependencyGraphNode }>,
}

const relationGroups = (node: DependencyGraphNode, model: DependencyGraphModel): Array<RelationGroup> => {
  const byId = new Map(model.nodes.map((candidate) => [candidate.id, candidate]));
  const groups = new Map<string, RelationGroup>();
  for (const link of model.links) {
    const direction = link.source === node.id ? 'outgoing' : link.target === node.id ? 'incoming' : null;
    const other = byId.get(direction === 'outgoing' ? link.target : link.source);
    if (direction === null || other === undefined || !isRelationLinkKind(link.kind)) {
      continue;
    }
    const key = `${link.kind}:${direction}`;
    const group = groups.get(key) ?? { title: assetRelationGroupLabel(link.kind, direction), rows: [] };
    group.rows.push({ link, other });
    groups.set(key, group);
  }
  return [...groups.values()];
};

const RelationList: FunctionComponent<{
  group: RelationGroup,
  edges: Array<DrawnEdge>,
  node: DependencyGraphNode,
  onSelectEdge: (edgeId: string) => void,
}> = ({ group, edges, node, onSelectEdge }) => (
  <div className="flex flex-col gap-1.5">
    <Text as="span" variant="content-compact" className="text-default-secondary">{group.title}</Text>
    <ul aria-label={group.title} className="m-0 flex list-none flex-col gap-1.5 p-0">
      {group.rows.map(({ link, other }) => {
        const name = other.label;
        const source = (link.relation?.sources ?? []).map(assetRelationSourceLabel).join(', ');
        const lastSeen = link.relation === undefined ? EMPTY_VALUE : formatDate(link.relation.lastReportedAt);
        const edge = drawnEdgeBetween(edges, node.id, other.id);
        const otherAsset = other.asset;
        return (
          <li
            key={link.id}
            className="flex items-center gap-2 rounded-[var(--fds-radius-sm)] px-2.5 py-2"
            style={{ border: SECTION_RULE }}
          >
            <span className="flex min-w-0 flex-1 flex-col">
              <Text as="span" variant="content-compact-medium" title={name} className="truncate text-default-primary">{name}</Text>
              <Text as="span" variant="content-compact" className="text-default-secondary"><Trans>{source}, last seen {lastSeen}</Trans></Text>
            </span>
            {otherAsset !== null && (
              <Text as="span" variant="content-compact" className="shrink-0">
                <CriticalityBandPill criticality={otherAsset.criticality} lifted={otherAsset.criticalityLift !== undefined && otherAsset.criticalityLift !== null} />
              </Text>
            )}
            {edge !== undefined && (
              <IconButton
                priority="tertiary"
                className="shrink-0"
                aria-label={t`Show the link with ${name} in the graph`}
                icon={<Icon name="eye" size={16} />}
                onClick={() => onSelectEdge(edge.id)}
              />
            )}
          </li>
        );
      })}
    </ul>
  </div>
);

/** The explanation reads the whole posture, which the graph payload does not carry. */
const PostureExplanationBody: FunctionComponent<{ tenantId: string, assetId: string }> = ({ tenantId, assetId }) => {
  const trpc = useTRPC();
  const { data: posture } = useQuery(trpc.findingScore.getAssetPosture.queryOptions({ supportingAssetId: assetId }));
  if (posture === undefined) {
    return <Spinner size="md" />;
  }
  return posture === null
    ? <Text variant="content-compact" className="m-0 text-default-secondary"><Trans>OpenCRQ Posture: no applicable finding to measure</Trans></Text>
    : <CrqPostureExplanation tenantId={tenantId} posture={posture} />;
};

const PanelGauge: FunctionComponent<{ mark: ReactNode, caption: string, explanation?: ReactNode }> = ({ mark, caption, explanation }) => (
  <div className="flex min-w-0 items-center gap-1.5">
    {mark}
    {/* A half-panel column cannot hold a two-line caption beside its "i", so the "i" floats one line high:
        it narrows the first line only and the longest word keeps the second. */}
    <Text as="span" variant="content-compact" className="block min-w-0 flex-1 break-words text-default-secondary">
      {explanation !== undefined && <span className="float-right ml-1 inline-flex h-[1lh] items-center">{explanation}</span>}
      {caption}
    </Text>
  </div>
);

const PostureGauge: FunctionComponent<{ tenantId: string, asset: DependencyGraphPayloadAsset }> = ({ tenantId, asset }) => {
  const caption = t`OpenCRQ Posture`;
  const score = asset.postureScore;
  if (score === null) {
    return (
      <PanelGauge
        caption={caption}
        mark={(
          <span
            className="flex h-8 w-10 shrink-0 items-center justify-center text-default-secondary"
            title={t`OpenCRQ Posture: no applicable finding to measure`}
          >
            <EmptyValue />
          </span>
        )}
      />
    );
  }
  return (
    <PanelGauge
      caption={caption}
      mark={<ScoreGaugeMark score={score} band={postureSeverityBand(postureBandForScore(score))} label={postureScoreLabel(score)} />}
      explanation={(
        <ExplanationDialogButton triggerLabel={t`How the OpenCRQ Posture is computed`} title={caption}>
          <PostureExplanationBody tenantId={tenantId} assetId={asset.id} />
        </ExplanationDialogButton>
      )}
    />
  );
};

const ImpactGauge: FunctionComponent<{ impact: number, explanation: ReactNode }> = ({ impact, explanation }) => {
  const pct = wholePercent(impact);
  const band = resolveSeverityBand(pct);
  const bandWord = severityBandLabel(band);
  return (
    <PanelGauge
      caption={t`Impact if compromised`}
      mark={<ScoreGaugeMark score={pct} band={band} label={t`Impact if compromised: ${pct}% of the scenario's loss, ${bandWord}`} />}
      explanation={explanation}
    />
  );
};

const PropertyRow: FunctionComponent<{ label: string, children: ReactNode }> = ({ label, children }) => (
  <Text as="div" variant="content-compact" className="flex items-center justify-between gap-3">
    <dt className="text-default-secondary">{label}</dt>
    <dd className="m-0 min-w-0 text-right break-words text-default-primary">{children}</dd>
  </Text>
);

/** The top an entity type owns, identical on every graph: its facts, the labels of its badges, and its actions. */
const EntitySection: FunctionComponent<{
  node: DependencyGraphNode,
  facts: ReadonlyArray<{ label: string, value: ReactNode }>,
  actionContext: GraphActionContext | undefined,
}> = ({ node, facts, actionContext }) => {
  const typed = { id: node.id, type: node.type, data: node.data };
  const badges = badgesOfNode(typed);
  const actions = actionContext === undefined ? [] : graphNodeActionsFor(typed, actionContext);
  return (
    <>
      {(facts.length > 0 || badges.length > 0) && (
        <dl className="m-0 flex flex-col gap-2 px-3.5 py-3" style={{ borderTop: SECTION_RULE }}>
          {facts.map((fact) => <PropertyRow key={fact.label} label={fact.label}>{fact.value}</PropertyRow>)}
          {badges.length > 0 && (
            <PropertyRow label={t`State`}>
              <span className="inline-flex flex-wrap justify-end gap-1.5">
                {badges.map((badge) => <Chip key={badge.key} label={badge.label} />)}
              </span>
            </PropertyRow>
          )}
        </dl>
      )}
      {actionContext !== undefined && actions.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 px-3.5 pb-3.5 pt-1">
          {actions.map((action) => {
            const ActionIcon = action.icon;
            const reason = action.disabledReason?.(typed, actionContext);
            return (
              <Button
                key={action.id}
                priority={action === actions[0] ? 'primary' : 'secondary'}
                disabled={reason !== undefined}
                title={reason}
                onClick={() => action.onSelect(typed, actionContext)}
              >
                <ActionIcon className="size-3.5" aria-hidden />
                {action.label()}
              </Button>
            );
          })}
        </div>
      )}
    </>
  );
};

export const DependencyGraphPanel: FunctionComponent<DependencyGraphPanelProps> = ({
  node,
  model,
  exposedAssetCount,
  edges,
  opensItsPage,
  onSelectEdge,
  onEditLink,
  onClose,
  impactExplanation,
  grammar,
  preview,
  actionContext,
}) => {
  const { tenantId } = useTenant();
  const primaryScope = usePrimaryAssetScope(node.type === PRIMARY_ASSET_TYPE && opensItsPage ? node.id : undefined);
  const { effectiveTheme } = useTheme();
  const { asset } = node;

  const ring = `var(${criticalityRingProperty(asset?.criticality ?? 'unknown')})`;
  const tintPercent = TINT_ALPHA[effectiveTheme] * 100;
  const entity = asset === null && node.type !== PRIMARY_ASSET_TYPE && !isTechnicalNode(node.type) ? resolveEntity(node) : null;
  const typeLabel = node.type === PRIMARY_ASSET_TYPE
    ? t`Primary asset`
    : asset !== null ? getAssetCategoryLabel(asset.categoryId) : entity?.subtitle ?? t`Not inventoried`;

  const findings = asset === null ? [] : findingPills(asset);
  const { providers, dependents } = nodeNeighbours(model, node.id);
  const assetProviders = providers.filter((provider) => provider.id !== INTERNET_NODE_ID);
  const { dependsOn, dependedOnBy } = primaryNeighbours(model, node.id);
  const relations = grammar === 'access_relations' ? relationGroups(node, model) : [];

  return (
    <aside
      {...columnGraphPanel}
      aria-label={t`Selected asset`}
      className={`${OVER_CANVAS_PANEL_CLASS} overflow-y-auto overflow-x-hidden`}
    >
      {preview !== undefined && <SelectionPreview {...preview} />}
      <div className="flex items-start gap-2.5 p-3.5">
        <DependencyGraphNodeBadge node={node} size="md" />
        <span className="min-w-0 flex-1">
          <Text as="span" variant="title-xs" className="block break-words text-default-primary">
            {asset === null ? node.label : <AssetName name={asset.name} derivedName={asset.derivedName} />}
          </Text>
          <Text as="span" variant="content-compact" className="block text-default-secondary">{typeLabel}</Text>
        </span>
        <IconButton
          priority="tertiary"
          aria-label={t`Close the panel`}
          icon={<Icon name="x" size={16} />}
          onClick={onClose}
        />
      </div>

      {node.type === PRIMARY_ASSET_TYPE && (
        <>
          {(dependsOn.length > 0 || dependedOnBy.length > 0) && (
            <div className="flex flex-col gap-2.5 px-3.5 py-3" style={{ borderTop: SECTION_RULE }}>
              {dependsOn.length > 0 && (
                <PrimaryNeighbourList title={t`Depends on`} node={node} neighbours={dependsOn} edges={edges} onSelectEdge={onSelectEdge} />
              )}
              {dependedOnBy.length > 0 && (
                <PrimaryNeighbourList title={t`Depended on by`} node={node} neighbours={dependedOnBy} edges={edges} onSelectEdge={onSelectEdge} />
              )}
            </div>
          )}
          {assetProviders.length > 0 && (
            <div className="flex flex-col gap-2.5 px-3.5 py-3" style={{ borderTop: SECTION_RULE }}>
              <NeighbourList
                title={t`Supported by`}
                node={node}
                neighbours={assetProviders}
                model={model}
                edges={edges}
                onSelectEdge={onSelectEdge}
                onEditLink={onEditLink}
              />
            </div>
          )}
          {opensItsPage && primaryScope !== undefined && (
            <div className="flex items-center gap-2 px-3.5 pb-3.5 pt-1">
              <Button asChild priority="primary" className="min-w-0 flex-1">
                <Link
                  to="/$tenantId/{-$organizationId}/primary-assets/$primaryAssetId"
                  params={{ tenantId, organizationId: primaryScope, primaryAssetId: node.id }}
                >
                  <Trans>Open the asset</Trans>
                  <Icon name="chevron-right" size={16} />
                </Link>
              </Button>
              <IconButton asChild priority="secondary" aria-label={t`Open in a new tab`} icon={<ExternalLink className="size-4" aria-hidden />}>
                <Link
                  to="/$tenantId/{-$organizationId}/primary-assets/$primaryAssetId"
                  params={{ tenantId, organizationId: primaryScope, primaryAssetId: node.id }}
                  target="_blank"
                  rel="noopener noreferrer"
                />
              </IconButton>
            </div>
          )}
        </>
      )}

      {entity !== null && <EntitySection node={node} facts={entity.type.facts(node.data)} actionContext={actionContext} />}

      {node.type === INTERNET_NODE && (
        <div className="flex flex-col gap-3 px-3.5 py-3" style={{ borderTop: SECTION_RULE }}>
          <Text variant="content-compact" className="m-0 text-default-secondary">
            <Trans>
              Internet is not an inventoried asset. Every asset declared as internet-facing is drawn
              as depending on it, so the whole exposed surface of the chain reads at once.
            </Trans>
          </Text>
          <dl className="m-0 flex flex-col gap-2">
            <PropertyRow label={t`Exposed assets`}>
              {plural(exposedAssetCount, { one: '# asset', other: '# assets' })}
            </PropertyRow>
          </dl>
        </div>
      )}

      {asset !== null && (
        <>
          <div className="grid grid-cols-[repeat(2,minmax(0,1fr))] px-3.5 py-3" style={{ borderTop: SECTION_RULE }}>
            {node.impact !== undefined && (
              <div className="min-w-0 pr-2.5" style={{ borderRight: SECTION_RULE }}>
                <ImpactGauge impact={node.impact} explanation={impactExplanation?.(node.id)} />
              </div>
            )}
            <div className={node.impact === undefined ? 'min-w-0' : 'min-w-0 pl-2.5'}>
              <PostureGauge tenantId={tenantId} asset={asset} />
            </div>
          </div>

          <dl className="m-0 flex flex-col gap-2 px-3.5 py-3" style={{ borderTop: SECTION_RULE }}>
            <PropertyRow label={t`Findings`}>
              {findings.length === 0 ? EMPTY_VALUE : (
                <span className="inline-flex flex-wrap justify-end gap-1.5">
                  {findings.map((pill) => (
                    <Chip key={pill.band} severity={pill.band} label={findingCountLabel(pill)} />
                  ))}
                </span>
              )}
            </PropertyRow>
            <PropertyRow label={t`Criticality`}>
              {grammar === 'access_relations' ? (
                <CriticalityBandPill criticality={asset.criticality} lifted={asset.criticalityLift !== undefined && asset.criticalityLift !== null} />
              ) : (
                <span className="inline-flex items-center gap-1.5">
                  <span
                    aria-hidden
                    className="size-2.5 rounded-full border-2"
                    style={{ borderColor: ring, backgroundColor: `color-mix(in srgb, ${ring} ${tintPercent}%, transparent)` }}
                  />
                  {getAssetCriticalityLabel(asset.criticality)}
                </span>
              )}
            </PropertyRow>
            <PropertyRow label={t`Exposure`}>{getAssetExposureLabel(asset.exposure)}</PropertyRow>
            <PropertyRow label={t`Owner`}>{asset.ownerName ?? EMPTY_VALUE}</PropertyRow>
            <PropertyRow label={t`First observation`}>{formatObservation(asset.firstSeenAt)}</PropertyRow>
            <PropertyRow label={t`Last observation`}>{formatObservation(asset.lastSeenAt)}</PropertyRow>
          </dl>

          {relations.length > 0 && (
            <div className="flex flex-col gap-3 px-3.5 py-3" style={{ borderTop: SECTION_RULE }}>
              {relations.map((group) => (
                <RelationList key={group.title} group={group} edges={edges} node={node} onSelectEdge={onSelectEdge} />
              ))}
            </div>
          )}

          {grammar !== 'access_relations' && (assetProviders.length > 0 || dependents.length > 0) && (
            <div className="flex flex-col gap-2.5 px-3.5 py-3" style={{ borderTop: SECTION_RULE }}>
              {assetProviders.length > 0 && (
                <NeighbourList
                  title={t`Supported by`}
                  node={node}
                  neighbours={assetProviders}
                  model={model}
                  edges={edges}
                  onSelectEdge={onSelectEdge}
                  onEditLink={onEditLink}
                />
              )}
              {dependents.length > 0 && (
                <NeighbourList
                  title={t`Supporting`}
                  node={node}
                  neighbours={dependents}
                  model={model}
                  edges={edges}
                  onSelectEdge={onSelectEdge}
                  onEditLink={onEditLink}
                />
              )}
            </div>
          )}

          {opensItsPage && (
            <div className="flex items-center gap-2 px-3.5 pb-3.5 pt-1">
              <Button asChild priority="primary" className="min-w-0 flex-1">
                <Link
                  to="/$tenantId/{-$organizationId}/assets/$supportingAssetId"
                  params={{ tenantId, supportingAssetId: asset.id }}
                >
                  <Trans>Open the asset</Trans>
                  <Icon name="chevron-right" size={16} />
                </Link>
              </Button>
              <IconButton asChild priority="secondary" aria-label={t`Open in a new tab`} icon={<ExternalLink className="size-4" aria-hidden />}>
                <Link
                  to="/$tenantId/{-$organizationId}/assets/$supportingAssetId"
                  params={{ tenantId, supportingAssetId: asset.id }}
                  target="_blank"
                  rel="noopener noreferrer"
                />
              </IconButton>
            </div>
          )}
        </>
      )}
    </aside>
  );
};
