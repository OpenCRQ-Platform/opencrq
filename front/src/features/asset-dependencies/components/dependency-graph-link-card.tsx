import { Button, Icon, IconButton, Text } from '@filigran/design-system';
import { inheritedCriteriaOfRoles } from '@app/module/client';
import { i18n } from '@lingui/core';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { Link } from '@tanstack/react-router';
import type { FunctionComponent, ReactNode } from 'react';
import type { DependencyGraphEdge, DependencyGraphModel, DependencyGraphNode, DrawnEdge } from '../dependency-graph-utils';
import type { GraphLinkEnd } from '../../../components/shared/graph-link-panel-header';
import { edgeLift, formatWholePercent, isMutualEdge, isRelationLinkKind, isStoredLinkKind } from '../dependency-graph-utils';
import { GraphLinkPanelHeader } from '../../../components/shared/graph-link-panel-header';
import { isTechnicalNode } from '../../../components/shared/graph-technical-nodes';
import { LINK_INK } from '../../../components/shared/column-graph-paint';
import { usePrimaryAssetScope } from '../hooks/use-primary-asset-scope';
import { getLinkRoleLabel } from '../link-role-labels';
import { getLinkStrengthLabel } from '../link-strength-labels';
import { AssetName } from '../../../components/shared/asset-name';
import { useTenant } from '../../../providers/tenant-provider';
import { EMPTY_VALUE, formatDate, getAssetCategoryLabel } from '../../../utils';
import { assetRelationKindLabel, assetRelationSourceLabel } from '../../supporting-assets/asset-relation-labels';
import { liftReading } from '../../supporting-assets/asset-resolution-copy';
import { columnGraphPanel } from '../../../components/shared/column-graph';
import { PRIMARY_ASSET_TYPE } from '../asset-entity-types';
import { OVER_CANVAS_PANEL_CLASS } from './graph-panel-placement';
import { CriticalityBandPill } from './criticality-band-pill';
import { DependencyGraphNodeBadge } from './dependency-graph-node-badge';
import { InheritedCriteriaLegend, InheritedCriteriaTiles } from './link-role-display';

/* eslint-disable-next-line lingui/no-unlocalized-strings -- a CSS value, not copy */
const SECTION_RULE = '1px solid var(--fds-border-elevation-subtle-soft)';

interface DependencyGraphLinkCardProps {
  edge: DrawnEdge,
  model: DependencyGraphModel,
  onClose: () => void,
  onEdit: (link: DependencyGraphEdge) => void,
  onDelete: (link: DependencyGraphEdge) => void,
  /** Offers to delete a link between two primary assets, where the reader can write dependencies. */
  deletesPrimaryLinks?: boolean,
  shareExplanation?: (link: DependencyGraphEdge) => ReactNode,
}

const LinkEnd: FunctionComponent<{ node: DependencyGraphNode }> = ({ node }) => {
  const { tenantId } = useTenant();
  const primaryScope = usePrimaryAssetScope(node.type === PRIMARY_ASSET_TYPE ? node.id : undefined);
  const typeLabel = node.type === PRIMARY_ASSET_TYPE
    ? t`Primary asset`
    : node.asset === null ? '' : getAssetCategoryLabel(node.asset.categoryId);
  const className = 'flex min-w-0 items-center gap-2.5 text-default-primary no-underline hover:underline';
  const body = (
    <>
      <DependencyGraphNodeBadge node={node} size="sm" />
      <span className="flex min-w-0 flex-col">
        <Text as="span" variant="title-xs" className="break-words">
          {node.asset === null ? node.label : <AssetName name={node.asset.name} derivedName={node.asset.derivedName} />}
        </Text>
        <Text as="span" variant="content-compact" className="text-default-secondary">{typeLabel}</Text>
      </span>
    </>
  );
  if (node.type === PRIMARY_ASSET_TYPE && primaryScope === undefined) {
    return <span className={className}>{body}</span>;
  }
  return node.type === PRIMARY_ASSET_TYPE ? (
    <Link
      to="/$tenantId/{-$organizationId}/primary-assets/$primaryAssetId"
      params={{ tenantId, organizationId: primaryScope, primaryAssetId: node.id }}
      className={className}
    >
      {body}
    </Link>
  ) : (
    <Link
      to="/$tenantId/{-$organizationId}/assets/$supportingAssetId"
      params={{ tenantId, supportingAssetId: node.id }}
      className={className}
    >
      {body}
    </Link>
  );
};

/** Points down, at the end the edge's head points at on the canvas. */
const Connector: FunctionComponent<{ children?: ReactNode }> = ({ children }) => (
  <span className="flex min-h-9 items-center gap-3 pl-2">
    <svg aria-hidden width="10" height="36" viewBox="0 0 10 36" className="shrink-0">
      <line x1="5" y1="1" x2="5" y2="28" strokeWidth="2" style={{ stroke: LINK_INK }} />
      <path d="M1,27 L5,34 L9,27 z" style={{ fill: LINK_INK }} />
    </svg>
    {children !== undefined && <Text as="span" variant="content-compact-medium" className="text-default-primary">{children}</Text>}
  </span>
);

const PropertyRow: FunctionComponent<{ label: string, children: ReactNode }> = ({ label, children }) => (
  <Text as="div" variant="content-compact" className="flex items-center justify-between gap-3">
    <dt className="text-default-secondary">{label}</dt>
    <dd className="m-0 min-w-0 text-right break-words text-default-primary">{children}</dd>
  </Text>
);

interface RelationSectionProps {
  link: DependencyGraphEdge,
  byId: Map<string, DependencyGraphNode>,
  /** The second link of a mutual pair names its ends, which the header says for the first one only. */
  showsEnds: boolean,
}

/** A relation is its connector's to reconcile, so the card offers no action on it. */
const RelationSection: FunctionComponent<RelationSectionProps> = ({ link, byId, showsEnds }) => {
  const holder = byId.get(link.target);
  const other = byId.get(link.source);
  if (holder === undefined || other === undefined || link.relation === undefined || !isRelationLinkKind(link.kind)) {
    return null;
  }
  const lift = edgeLift(byId, link);
  const sources = link.relation.sources.map(assetRelationSourceLabel).join(', ');
  return (
    <>
      {showsEnds && (
        <div className="flex flex-col gap-1 px-3.5 py-3.5">
          <Text as="span" variant="title-xs" className="text-default-primary">{assetRelationKindLabel(link.kind)}</Text>
          <LinkEnd node={holder} />
          <Connector />
          <LinkEnd node={other} />
        </div>
      )}

      {lift !== null && other.asset !== null && (
        <div
          className="mx-3.5 mb-3 flex flex-col gap-1.5 rounded-[var(--fds-radius-sm)] p-2.5"
          style={{ backgroundColor: 'color-mix(in srgb, var(--fds-color-feedback-neutral-secondary) 12%, transparent)' }}
        >
          <Text as="span" variant="content-compact" className="flex items-center justify-between gap-2">
            <span className="text-default-secondary">{t`Criticality given`}</span>
            <CriticalityBandPill criticality={lift} lifted />
          </Text>
          <Text as="span" variant="content-compact" className="text-default-primary">
            {liftReading({ criticality: lift, fromAsset: other.asset })}
          </Text>
        </div>
      )}

      <dl className="m-0 flex flex-col gap-2 px-3.5 py-3" style={{ borderTop: SECTION_RULE }}>
        <PropertyRow label={t`Source`}>{sources === '' ? EMPTY_VALUE : sources}</PropertyRow>
        <PropertyRow label={t`First observation`}>{formatDate(link.relation.firstSeenAt)}</PropertyRow>
        <PropertyRow label={t`Last observation`}>{formatDate(link.relation.lastReportedAt)}</PropertyRow>
      </dl>
    </>
  );
};

interface PrimaryLinkSectionProps extends RelationSectionProps {
  /** Named after its two ends, since a mutual dependency puts two of these in one card. */
  namesItsDelete: boolean,
  onDelete?: (link: DependencyGraphEdge) => void,
}

const PrimaryLinkSection: FunctionComponent<PrimaryLinkSectionProps> = ({ link, byId, showsEnds, namesItsDelete, onDelete }) => {
  const dependent = byId.get(link.source);
  const provider = byId.get(link.target);
  if (dependent === undefined || provider === undefined || link.strength === undefined) {
    return null;
  }
  const from = provider.label;
  const to = dependent.label;
  return (
    <>
      {showsEnds && (
        <div className="flex flex-col gap-1 p-3.5">
          <LinkEnd node={provider} />
          <Connector><Trans>supports</Trans></Connector>
          <LinkEnd node={dependent} />
        </div>
      )}
      <dl className="m-0 flex flex-col gap-2 px-3.5 py-3" style={{ borderTop: SECTION_RULE }}>
        <PropertyRow label={t({ message: 'Strength', context: 'of a dependency' })}>{getLinkStrengthLabel(link.strength)}</PropertyRow>
      </dl>
      {onDelete !== undefined && (
        <div className="flex gap-2 px-3.5 pb-3.5">
          <Button
            priority="secondary"
            className="flex-1"
            aria-label={namesItsDelete ? t`Delete the link: ${from} supports ${to}` : undefined}
            onClick={() => onDelete(link)}
          >
            {t`Delete`}
          </Button>
        </div>
      )}
    </>
  );
};

interface LinkSectionProps {
  link: DependencyGraphEdge,
  byId: Map<string, DependencyGraphNode>,
  /** Named after its two ends, since a mutual dependency puts two of these in one card. */
  namesItsDelete: boolean,
  onEdit: (link: DependencyGraphEdge) => void,
  onDelete: (link: DependencyGraphEdge) => void,
  showsEnds: boolean,
  shareExplanation?: (link: DependencyGraphEdge) => ReactNode,
}

/** Read top to bottom as a sentence: the supporting end, the verb, then the supported end. */
const LinkSection: FunctionComponent<LinkSectionProps> = ({ link, byId, namesItsDelete, onEdit, onDelete, showsEnds, shareExplanation }) => {
  const supported = byId.get(link.source);
  const supporting = byId.get(link.target);
  if (supported === undefined || supporting === undefined) {
    return null;
  }
  const { roles } = link;
  const from = supporting.label;
  const to = supported.label;
  const deleteButton = (
    <Button
      priority="secondary"
      className="flex-1"
      aria-label={namesItsDelete ? t`Delete the link: ${from} supports ${to}` : undefined}
      onClick={() => onDelete(link)}
    >
      {t`Delete`}
    </Button>
  );

  return (
    <>
      {showsEnds && (
        <div className="flex flex-col gap-1 p-3.5">
          <LinkEnd node={supporting} />
          <Connector><Trans>supports</Trans></Connector>
          <LinkEnd node={supported} />
        </div>
      )}

      {roles !== null && (
        <dl className="m-0 flex flex-col gap-2.5 px-3.5 py-3" style={{ borderTop: SECTION_RULE }}>
          <Text as="div" variant="content-compact" className="flex items-center justify-between gap-3">
            <dt className="text-default-secondary">{t`Roles`}</dt>
            <dd className="m-0 min-w-0 text-right break-words text-default-primary">{roles.map(getLinkRoleLabel).join(', ')}</dd>
          </Text>
          <div className="flex items-center justify-between gap-3">
            <Text as="dt" variant="content-compact" className="flex items-center gap-1.5 text-default-secondary">
              {t`Inherited criteria`}
              <InheritedCriteriaLegend />
            </Text>
            <dd className="m-0"><InheritedCriteriaTiles criteria={inheritedCriteriaOfRoles(roles)} /></dd>
          </div>
          {link.attackShare !== undefined && (
            <Text as="div" variant="content-compact" className="flex items-center justify-between gap-3">
              <dt className="flex items-center gap-1.5 text-default-secondary">
                {t`Share of the attack transmitted`}
                {shareExplanation?.(link)}
              </dt>
              <dd className="m-0 font-medium tabular-nums text-default-primary">
                {formatWholePercent(link.attackShare.share, i18n.locale || 'en')}
              </dd>
            </Text>
          )}
        </dl>
      )}

      <div className="flex gap-2 px-3.5 pb-3.5">
        {roles !== null && (
          <Button priority="primary" className="flex-1" onClick={() => onEdit(link)}>{t`Edit`}</Button>
        )}
        {deleteButton}
      </div>
    </>
  );
};

export const DependencyGraphLinkCard: FunctionComponent<DependencyGraphLinkCardProps> = ({
  edge,
  model,
  onClose,
  onEdit,
  onDelete,
  deletesPrimaryLinks,
  shareExplanation,
}) => {
  const byId = new Map(model.nodes.map((node) => [node.id, node]));
  const mutual = isMutualEdge(edge);
  const [first] = edge.links;
  const end = (id: string): GraphLinkEnd => {
    const node = byId.get(id);
    return node === undefined
      ? { node: null, name: '' }
      : { node: isTechnicalNode(node.type) ? null : { id: node.id, type: node.type, data: node.data }, name: node.label };
  };

  return (
    <aside
      {...columnGraphPanel}
      aria-label={mutual ? t`Selected links` : t`Selected link`}
      className={`${OVER_CANVAS_PANEL_CLASS} overflow-y-auto overflow-x-hidden`}
    >
      {first !== undefined && <GraphLinkPanelHeader type={first.kind} source={end(first.source)} target={end(first.target)} onClose={onClose} />}
      {edge.links.map((link, index) => (
        <div key={link.id} className="flex flex-col" style={{ borderTop: SECTION_RULE }}>
          {link.kind === 'primary_dependency' ? (
            <PrimaryLinkSection
              link={link}
              byId={byId}
              namesItsDelete={mutual}
              onDelete={deletesPrimaryLinks === true ? onDelete : undefined}
              showsEnds={index > 0}
            />
          ) : link.relation !== undefined ? (
            <RelationSection link={link} byId={byId} showsEnds={index > 0} />
          ) : isStoredLinkKind(link.kind) ? (
            <LinkSection
              link={link}
              byId={byId}
              namesItsDelete={mutual}
              onEdit={onEdit}
              onDelete={onDelete}
              showsEnds={index > 0}
              shareExplanation={shareExplanation}
            />
          ) : null}
        </div>
      ))}
    </aside>
  );
};
