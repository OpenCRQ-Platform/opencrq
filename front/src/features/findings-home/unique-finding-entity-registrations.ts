import { plural, t } from '@lingui/core/macro';
import type { SeverityBand, UniqueFindingNodeData } from '@app/module/client';
import { AFFECTS_LINK_TYPE, SEVERITY_BANDS, UNIQUE_FINDING_NODE_TYPE } from '@app/module/client';
import { ArrowUpRight, Bug, ExternalLink } from 'lucide-react';
import type { GlyphPrimitive } from '../../components/shared/column-graph-paint';
import type { GraphColor, GraphEntityNode } from '../../components/shared/graph-entity-types';
import type { GraphActionContext } from '../../components/shared/graph-node-actions';
import { registerGraphBadgeProvider } from '../../components/shared/graph-badges';
import { registerGraphEntityType } from '../../components/shared/graph-entity-types';
import { registerGraphLinkType } from '../../components/shared/graph-link-types';
import { registerGraphNodeAction } from '../../components/shared/graph-node-actions';
import { EMPTY_VALUE, formatDate, formatNumber, getExpectationTypeLabel } from '../../utils';
import { severityBandLabel } from '../finding-score/ui/severity-ramp';

const ARSENAL: GraphColor = { property: '--fds-color-entities-arsenal', fallback: '#f0b60a' };

/** Lucide's `bug`, which the canvas cannot draw from the React icon. */
/* eslint-disable lingui/no-unlocalized-strings -- SVG path data, not copy */
const BUG_GLYPH: ReadonlyArray<GlyphPrimitive> = [
  { shape: 'path', d: 'M12 20v-9' },
  { shape: 'path', d: 'M14 7a4 4 0 0 1 4 4v3a6 6 0 0 1-12 0v-3a4 4 0 0 1 4-4z' },
  { shape: 'path', d: 'M14.12 3.88 16 2' },
  { shape: 'path', d: 'M21 21a4 4 0 0 0-3.81-4' },
  { shape: 'path', d: 'M21 5a4 4 0 0 1-3.55 3.97' },
  { shape: 'path', d: 'M22 13h-4' },
  { shape: 'path', d: 'M3 21a4 4 0 0 1 3.81-4' },
  { shape: 'path', d: 'M3 5a4 4 0 0 0 3.55 3.97' },
  { shape: 'path', d: 'M6 13H2' },
  { shape: 'path', d: 'm8 2 1.88 1.88' },
  { shape: 'path', d: 'M9 7.13V6a3 3 0 1 1 6 0v1.13' },
];
/* eslint-enable lingui/no-unlocalized-strings */

const SEVERITY_INK: Record<SeverityBand, GraphColor> = {
  critical: { property: '--fds-color-feedback-error-primary', fallback: '#e51e10' },
  high: { property: '--fds-color-feedback-warning-primary', fallback: '#e6700f' },
  medium: { property: '--fds-color-feedback-alert-primary', fallback: '#b8870a' },
  low: { property: '--fds-color-feedback-success-primary', fallback: '#17ab1f' },
};

const scoreText = (score: number | null): string => (score === null ? EMPTY_VALUE : formatNumber(score));

const techniqueLabel = (finding: UniqueFindingNodeData): string => {
  if (finding.expectationType === null) {
    return t`Technique`;
  }
  const expectation = getExpectationTypeLabel(finding.expectationType);
  return t`Technique, ${expectation}`;
};

// eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- registered for unique findings alone, whose nodes carry one as their data.
const findingOf = (node: GraphEntityNode): UniqueFindingNodeData => node.data as UniqueFindingNodeData;

/** The page a row of the unique findings tab opens. */
const openFinding = (node: GraphEntityNode, { tenantId, organizationId, openRoute }: GraphActionContext, inNewTab: boolean): void => {
  const finding = findingOf(node);
  if (finding.kind === 'cve') {
    openRoute({ to: '/$tenantId/{-$organizationId}/findings/cve/$cveId', params: { tenantId, organizationId, cveId: finding.name } }, inNewTab);
    return;
  }
  if (finding.expectationType !== null) {
    openRoute({
      to: '/$tenantId/{-$organizationId}/findings/technique/$externalId/$expectationType/overview',
      params: { tenantId, organizationId, externalId: finding.name, expectationType: finding.expectationType },
    }, inNewTab);
  }
};

export const registerUniqueFindingGraphTypes = (): void => {
  registerGraphEntityType<UniqueFindingNodeData>({
    key: UNIQUE_FINDING_NODE_TYPE,
    label: () => t`Unique finding`,
    countLabel: (count) => plural(count, { one: '# unique finding', other: '# unique findings' }),
    look: { shape: 'diamond', icon: Bug, glyph: BUG_GLYPH, color: ARSENAL },
    text: (finding) => ({ name: finding.name, ...(finding.title === null ? {} : { subtitle: finding.title }) }),
    ring: {
      id: 'severity',
      label: () => t`Severity`,
      valueOf: (finding) => finding.band,
      steps: () => SEVERITY_BANDS.map((band) => ({ value: band, label: severityBandLabel(band), color: SEVERITY_INK[band] })),
    },
    facts: (finding) => [
      { label: t`Score`, value: scoreText(finding.score) },
      { label: t`Worst score`, value: scoreText(finding.worstScore) },
      { label: t`Affected assets`, value: formatNumber(finding.affectedAssetCount) },
      { label: t`First seen`, value: formatDate(finding.firstSeenAt) },
    ],
    facets: [
      {
        id: 'severity',
        label: () => t`Severity`,
        valueOf: (finding) => finding.band ?? 'none',
        options: () => [...SEVERITY_BANDS.map((band) => ({ value: band, label: severityBandLabel(band) })), { value: 'none', label: t`No score` }],
      },
      {
        id: 'kind',
        label: () => t`Kind`,
        valueOf: (finding) => finding.kind,
        options: () => [{ value: 'cve', label: t`CVE` }, { value: 'technique', label: t`Technique` }],
      },
    ],
  });
  registerGraphBadgeProvider({
    id: 'unique-finding-kind',
    order: 10,
    appliesTo: [UNIQUE_FINDING_NODE_TYPE],
    badgesFor: (node) => {
      const finding = findingOf(node);
      return finding.kind === 'cve'
        ? [{ key: 'cve', tone: 'neutral', value: t`CVE`, label: t`CVE`, legendLabel: t`CVE or technique` }]
        : [{ key: 'technique', tone: 'neutral', value: t`TTP`, label: techniqueLabel(finding), legendLabel: t`CVE or technique` }];
    },
  });
  registerGraphLinkType({ key: AFFECTS_LINK_TYPE, label: () => t`affects`, text: () => t`affects`, derived: true, dependentEnd: 'target', reads: (asset, finding) => t`${finding} affects ${asset}` });
  registerGraphNodeAction({
    id: 'open-unique-finding',
    order: 10,
    icon: ArrowUpRight,
    label: () => t`Open the finding`,
    appliesTo: [UNIQUE_FINDING_NODE_TYPE],
    onSelect: (node, context) => openFinding(node, context, false),
  });
  registerGraphNodeAction({
    id: 'open-unique-finding-in-new-tab',
    order: 11,
    icon: ExternalLink,
    label: () => t`Open in a new tab`,
    appliesTo: [UNIQUE_FINDING_NODE_TYPE],
    onSelect: (node, context) => openFinding(node, context, true),
  });
};
