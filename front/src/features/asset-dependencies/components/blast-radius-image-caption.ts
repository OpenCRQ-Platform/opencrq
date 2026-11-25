import { plural, t } from '@lingui/core/macro';
import type { PrimaryToPrimaryLinkStrength, SecurityNeedLevel } from '@app/module/client';
import { PRIMARY_TO_PRIMARY_LINK_STRENGTHS, SECURITY_NEED_LEVELS } from '@app/module/client';
import type { BlastRadiusHit } from '../blast-radius-utils';
import type { DrawnSource } from './blast-radius-graph';
import type { GraphImageCaption, GraphImageLegendEntry, GraphImageLegendSection } from '../../../components/shared/graph-image-export';
import { readCanvasColor } from '../../../components/shared/column-graph-paint';
import { PRIMARY_LINK_COLOR_PROPERTY, UNKNOWN_STRENGTH_COLOR_PROPERTY } from '../dependency-graph-utils';
import { getLinkStrengthLabel } from '../link-strength-labels';
import { LINK_STYLE as BLAST_LINK_STYLE } from './blast-radius-graph';
import { overallLevelColorProperty, overallLevelLabel } from './primary-asset-graph';

export interface BlastRadiusImageInput {
  sources: ReadonlyArray<DrawnSource>,
  /** What the threshold draws, context included. */
  hits: ReadonlyArray<BlastRadiusHit>,
  levels: ReadonlyMap<string, SecurityNeedLevel | null>,
  /** The summary the card reads above the graph, said again under the image's title. */
  summary: string,
  requirementCount: number,
  brokenCount: number,
  hiddenCount: number,
  /** A requirement read in reverse sits at the centre in place of a failing asset. */
  isRequirementCentre?: boolean,
}

/** The card's own summary, without its emphasis, which an image has no use for. */
export const blastRadiusSummary = (input: {
  isMulti: boolean,
  names: string,
  fallingCount: number,
  directCount: number,
  whicheverCount: number,
}): string => {
  const { names, directCount, whicheverCount } = input;
  if (input.fallingCount === 0) {
    return t`If ${names} stops, no primary asset falls through the links shown.`;
  }
  const falling = plural(input.fallingCount, { one: '# primary asset falls', other: '# primary assets fall' });
  return input.isMulti
    ? t`If ${names} stop: ${falling}, ${whicheverCount} whichever of them fails.`
    : t`If ${names} stops: ${falling}, ${directCount} directly.`;
};

export const blastRadiusImageCaption = (input: BlastRadiusImageInput): GraphImageCaption => {
  const { requirementCount, brokenCount, hiddenCount } = input;
  const sourceNames = input.sources.map((source) => source.name).join(', ');
  const details = [
    ...(requirementCount > 0 ? [plural(requirementCount, { one: '# requirement at stake', other: '# requirements at stake' })] : []),
    ...(brokenCount > 0 ? [plural(brokenCount, { one: '# broken', other: '# broken' })] : []),
    ...(hiddenCount > 0 ? [plural(hiddenCount, { one: '# hidden by the threshold', other: '# hidden by the threshold' })] : []),
  ];

  const failing: Array<GraphImageLegendEntry> = input.sources.map((source) => ({ label: source.name, swatch: { kind: 'dot', color: source.color } }));
  const strengthOf = (hit: BlastRadiusHit): PrimaryToPrimaryLinkStrength | 'direct' => hit.weakest ?? 'direct';
  const strengths: Array<GraphImageLegendEntry> = (['direct', ...PRIMARY_TO_PRIMARY_LINK_STRENGTHS] as const).flatMap((strength) => {
    const count = input.hits.filter((hit) => strengthOf(hit) === strength).length;
    if (count === 0) {
      return [];
    }
    const color = strength === 'direct'
      ? readCanvasColor('--fds-color-filigran-brand-primary', '#0079a8')
      : readCanvasColor(strength === 'unknown' ? UNKNOWN_STRENGTH_COLOR_PROPERTY : PRIMARY_LINK_COLOR_PROPERTY, '#1fa9a9');
    const { width, alpha } = BLAST_LINK_STYLE[strength];
    return [{
      label: strength === 'direct' ? t`Direct support` : getLinkStrengthLabel(strength),
      swatch: { kind: 'line', color, width, alpha, dashed: strength === 'unknown' },
      count,
    }];
  });
  const levels: Array<GraphImageLegendEntry> = [...[...SECURITY_NEED_LEVELS].reverse(), null].flatMap((level) => {
    const count = input.hits.filter((hit) => (input.levels.get(hit.assetId) ?? null) === level).length;
    return count === 0 ? [] : [{ label: overallLevelLabel(level), swatch: { kind: 'square', color: readCanvasColor(overallLevelColorProperty(level), '#7a7c85') }, count }];
  });

  const legend: Array<GraphImageLegendSection> = [
    {
      title: input.isRequirementCentre === true ? t`Requirement` : input.sources.length > 1 ? t`Failing assets` : t`Failing asset`,
      entries: failing,
    },
    ...(strengths.length > 0 ? [{ title: t`Weakest link`, entries: strengths }] : []),
    ...(levels.length > 0 ? [{ title: t`Overall level`, entries: levels }] : []),
  ];
  const title = input.isRequirementCentre === true ? t`What can put ${sourceNames} at stake` : t`Blast radius of ${sourceNames}`;
  return { title, lines: [input.summary, ...(details.length > 0 ? [details.join(' · ')] : [])], legend };
};
