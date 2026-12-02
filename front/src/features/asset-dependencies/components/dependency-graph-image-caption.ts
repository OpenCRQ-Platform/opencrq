import { plural, t } from '@lingui/core/macro';
import { PRIMARY_TO_PRIMARY_LINK_STRENGTHS } from '@app/module/client';
import type { AssetDomain, DependencyGraphModel, GraphGrammar } from '../dependency-graph-utils';
import type { GraphImageCaption, GraphImageLegendEntry, GraphImageLegendSection } from '../../../components/shared/graph-image-export';
import { LINK_COLOR_PROPERTY, LINK_INK_ALPHA, LINK_WIDTH, readCanvasColor } from '../../../components/shared/column-graph-paint';
import { SCENARIO_INK_PROPERTY, SCENARIO_LINK_WIDTH } from '../../risk-scenarios/graph/scenario-graph-paint';
import { assetRelationLegendLabel } from '../../supporting-assets/asset-relation-labels';
import {
  assetDomain,
  assetDomainColor,
  drawnEdges,
  isStoredLinkKind,
  presentDomains,
  PRIMARY_LINK_COLOR_PROPERTY,
  PRIMARY_LINK_STRENGTH_ALPHA,
  UNKNOWN_STRENGTH_COLOR_PROPERTY,
} from '../dependency-graph-utils';
import { getLinkStrengthLabel } from '../link-strength-labels';
import { REQUIREMENT_INK_PROPERTY } from '../../requirements/components/requirements-graph';
import { GROUP_NODE } from '../../../components/shared/graph-technical-nodes';
import { PRIMARY_ASSET_TYPE, SUPPORTING_ASSET_TYPE } from '../asset-entity-types';
import { REQUIREMENT_TYPE } from '../../requirements/requirement-entity-type';
import { RISK_SCENARIO_TYPE } from '../../risk-scenarios/graph/scenario-entity-type';

export const assetDomainLabel = (domain: AssetDomain): string => {
  switch (domain) {
    case 'endpoint': return t`Endpoint`;
    case 'cloud': return t`Cloud`;
    case 'web_application': return t`Web application`;
    case 'network': return t`Network`;
    case 'identity': return t`Identity`;
    case 'artificial_intelligence': return t`Artificial intelligence`;
    case 'security_platform': return t`Security platform`;
    case 'to_classify': return t`To classify`;
  }
};

/** An asset a group node folds counts as drawn: the image says what the graph holds, not how it is folded. */
const supportingAssetCount = (model: DependencyGraphModel): number =>
  model.nodes.reduce((count, node) => count + (node.type === SUPPORTING_ASSET_TYPE ? 1 : node.type === GROUP_NODE ? node.hiddenProviderCount : 0), 0);

const graphTitle = (model: DependencyGraphModel, grammar: GraphGrammar, currentAssetId: string | undefined): string => {
  const name = model.nodes.find((node) => node.id === currentAssetId)?.label;
  if (name === undefined) {
    return grammar === 'access_relations' ? t`Access relations` : t`Dependency graph`;
  }
  return grammar === 'access_relations' ? t`Access relations of ${name}` : t`Dependencies of ${name}`;
};

/** What an exported image shows of `model`: the nodes and links a filter or the legend fades are left out of it. */
const shownPart = (model: DependencyGraphModel, fadedIds: ReadonlySet<string> | undefined): DependencyGraphModel => (fadedIds === undefined || fadedIds.size === 0
  ? model
  : {
    ...model,
    nodes: model.nodes.filter((node) => !fadedIds.has(node.id)),
    links: model.links.filter((link) => !fadedIds.has(link.id) && !fadedIds.has(link.source) && !fadedIds.has(link.target)),
  });

/** The colours and line styles the graph paints, each counted, for an exported image of it. */
export const dependencyGraphImageCaption = (
  drawn: DependencyGraphModel,
  grammar: GraphGrammar,
  currentAssetId: string | undefined,
  fadedIds?: ReadonlySet<string>,
): GraphImageCaption => {
  const model = shownPart(drawn, fadedIds);
  const primaryCount = model.nodes.filter((node) => node.type === PRIMARY_ASSET_TYPE).length;
  const assetCount = supportingAssetCount(model);
  const linkCount = drawnEdges(model).length;
  const totals = [
    ...(primaryCount > 0 ? [plural(primaryCount, { one: '# primary asset', other: '# primary assets' })] : []),
    plural(assetCount, { one: '# supporting asset', other: '# supporting assets' }),
    plural(linkCount, { one: '# link', other: '# links' }),
  ].join(' · ');

  const primary: Array<GraphImageLegendEntry> = primaryCount === 0 ? [] : [{
    label: t`Primary asset`,
    swatch: { kind: 'square', color: readCanvasColor('--fds-color-filigran-brand-primary', '#0079a8') },
    count: primaryCount,
  }];
  const domains: Array<GraphImageLegendEntry> = presentDomains(model).map((domain) => ({
    label: assetDomainLabel(domain),
    swatch: { kind: 'disc', color: assetDomainColor(domain) },
    count: model.nodes.filter((node) => node.type === SUPPORTING_ASSET_TYPE && node.asset !== null && assetDomain(node.asset.categoryId) === domain).length,
  }));
  const scenarioInk = readCanvasColor(SCENARIO_INK_PROPERTY, '#e51e10');
  const scenarioCount = model.nodes.filter((node) => node.type === RISK_SCENARIO_TYPE).length;
  const requirementInk = readCanvasColor(REQUIREMENT_INK_PROPERTY, '#6600f5');
  const requirementCount = model.nodes.filter((node) => node.type === REQUIREMENT_TYPE).length;
  const edgeInk = readCanvasColor(LINK_COLOR_PROPERTY, '#0079a8');
  const undeclaredInk = readCanvasColor('--fds-text-default-secondary', '#52514e');
  const countOf = (kind: string): number => model.links.filter((link) => link.kind === kind).length;
  const relationKinds = grammar === 'access_relations'
    ? [...new Set(model.links.flatMap((link) => (isStoredLinkKind(link.kind) && link.kind !== 'depends_on' ? [link.kind] : [])))]
    : [];
  const links: Array<GraphImageLegendEntry> = [
    ...(grammar === 'access_relations'
      ? relationKinds.map((kind): GraphImageLegendEntry => ({
        label: assetRelationLegendLabel(kind),
        swatch: { kind: 'line', color: edgeInk, alpha: LINK_INK_ALPHA, width: LINK_WIDTH },
        count: countOf(kind),
      }))
      : [{
        label: t`supports`,
        swatch: { kind: 'line', color: edgeInk, alpha: LINK_INK_ALPHA, width: LINK_WIDTH },
        count: model.links.filter((link) => isStoredLinkKind(link.kind)).length,
      } satisfies GraphImageLegendEntry]),
    ...(countOf('internet_exposure') > 0
      ? [{ label: t`not declared`, swatch: { kind: 'line', color: undeclaredInk, dashed: true, width: LINK_WIDTH }, count: countOf('internet_exposure') } satisfies GraphImageLegendEntry]
      : []),
    ...(countOf('scenario_target') > 0
      ? [{ label: t`risk scenario targets`, swatch: { kind: 'line', color: scenarioInk, width: SCENARIO_LINK_WIDTH }, count: countOf('scenario_target') } satisfies GraphImageLegendEntry]
      : []),
    ...(countOf('scenario_break') > 0
      ? [{ label: t`breaks`, swatch: { kind: 'line', color: scenarioInk, width: SCENARIO_LINK_WIDTH }, count: countOf('scenario_break') } satisfies GraphImageLegendEntry]
      : []),
  ];
  const primaryLinks = model.links.filter((link) => link.kind === 'primary_dependency');
  const strengths: Array<GraphImageLegendEntry> = PRIMARY_TO_PRIMARY_LINK_STRENGTHS.flatMap((strength) => {
    const count = primaryLinks.filter((link) => link.strength === strength).length;
    return count === 0 ? [] : [{
      label: getLinkStrengthLabel(strength),
      swatch: {
        kind: 'line',
        color: readCanvasColor(strength === 'unknown' ? UNKNOWN_STRENGTH_COLOR_PROPERTY : PRIMARY_LINK_COLOR_PROPERTY, '#1fa9a9'),
        dashed: strength === 'unknown',
        alpha: PRIMARY_LINK_STRENGTH_ALPHA[strength],
        width: 3,
      },
      count,
    }];
  });

  const legend: Array<GraphImageLegendSection> = [
    ...(primary.length + domains.length > 0 ? [{ title: t`Domains`, entries: [...primary, ...domains] }] : []),
    ...(scenarioCount > 0 ? [{ title: t`Risk scenarios`, entries: [{ label: t`Risk scenario`, swatch: { kind: 'square', color: scenarioInk }, count: scenarioCount } satisfies GraphImageLegendEntry] }] : []),
    ...(requirementCount > 0 ? [{ title: t`Requirements`, entries: [{ label: t`Requirement`, swatch: { kind: 'square', color: requirementInk }, count: requirementCount } satisfies GraphImageLegendEntry] }] : []),
    ...(links.length > 0 ? [{ title: t`Links`, entries: links }] : []),
    ...(strengths.length > 0 ? [{ title: t`Between primary assets`, entries: strengths }] : []),
  ];
  return { title: graphTitle(drawn, grammar, currentAssetId), lines: [totals], legend };
};
