import type { PrimaryToPrimaryLinkStrength, SupportToPrimaryLinkRole } from '@app/module/client';
import { PRIMARY_TO_PRIMARY_LINK_STRENGTHS } from '@app/module/client';
import { plural, t } from '@lingui/core/macro';
import type { FunctionComponent } from 'react';
import type { ColumnGraphMultiFilter, ColumnGraphSingleFilter } from '../../../components/shared/column-graph-filters-utils';
import type { RequirementCriterion } from '../../requirements/requirements-utils';
import { Text } from '@filigran/design-system';
import { cssGraphColor } from '../../../components/shared/graph-entity-paint';
import { useTheme } from '../../../providers/theme-provider';
import { securityCriterionLabel } from '../../primary-assets/primary-asset-fields-labels';
import { REQUIREMENT_CRITERIA } from '../../requirements/requirements-utils';
import { getLinkRoleLabel } from '../link-role-labels';
import { getLinkStrengthLabel } from '../link-strength-labels';
import { criterionInitial } from '../requirement-layer-labels';
import { linkStrengthSteps } from '../asset-entity-registrations';

/** The strength's step of the link colour scale, as the graph draws it when the reader has the links carry strength. */
export const StrengthSample: FunctionComponent<{ strength: PrimaryToPrimaryLinkStrength }> = ({ strength }) => {
  const { effectiveTheme } = useTheme();
  const step = linkStrengthSteps().find((candidate) => candidate.value === strength);
  return (
    <svg aria-hidden width="20" height="8" className="shrink-0">
      <line
        x1="0"
        y1="4"
        x2="20"
        y2="4"
        strokeWidth="1.6"
        strokeDasharray={step?.dashed === true ? '5 4' : undefined}
        style={{ stroke: step?.color === undefined ? undefined : cssGraphColor(step.color, effectiveTheme) }}
      />
    </svg>
  );
};

interface StrengthFilterArgs {
  id: string,
  title: string,
  countOf: (strength: PrimaryToPrimaryLinkStrength) => number,
  /** The strengths drawn or counted. */
  shown: ReadonlyArray<PrimaryToPrimaryLinkStrength>,
  /** The strengths drawn when no filter is active: all of them when left out. */
  defaults?: ReadonlyArray<PrimaryToPrimaryLinkStrength>,
  onToggle: (strength: PrimaryToPrimaryLinkStrength) => void,
}

/** Legend and filter at once: each option draws its strength's line and counts the links it shows or hides. */
export const strengthFilter = ({ id, title, countOf, shown, defaults, onToggle }: StrengthFilterArgs): ColumnGraphMultiFilter => ({
  kind: 'multi',
  id,
  title,
  options: PRIMARY_TO_PRIMARY_LINK_STRENGTHS.map((strength) => ({
    id: strength,
    label: getLinkStrengthLabel(strength),
    count: countOf(strength),
    swatch: <StrengthSample strength={strength} />,
  })),
  checked: shown,
  defaults,
  onToggle: (optionId) => {
    const strength = PRIMARY_TO_PRIMARY_LINK_STRENGTHS.find((candidate) => candidate === optionId);
    if (strength !== undefined) {
      onToggle(strength);
    }
  },
});

export const strengthTitle = (): string => t`Link strength`;

export const roleFilter = (
  roles: ReadonlyArray<SupportToPrimaryLinkRole>,
  hidden: ReadonlyArray<SupportToPrimaryLinkRole>,
  onToggle: (role: SupportToPrimaryLinkRole) => void,
): ColumnGraphMultiFilter => ({
  kind: 'multi',
  id: 'role',
  title: t`Role`,
  options: roles.map((option) => ({ id: option, label: getLinkRoleLabel(option) })),
  checked: roles.filter((role) => !hidden.includes(role)),
  onToggle: (optionId) => {
    const role = roles.find((candidate) => candidate === optionId);
    if (role !== undefined) {
      onToggle(role);
    }
  },
});

interface ResourceTypeChoice {
  value: string,
  name: string | null,
}

export const resourceTypeFilter = (
  options: ReadonlyArray<ResourceTypeChoice>,
  hidden: ReadonlyArray<string>,
  countOf: (resourceType: string) => number,
  onToggle: (resourceType: string) => void,
): ColumnGraphMultiFilter => ({
  kind: 'multi',
  id: 'resource-type',
  title: t`Runs through`,
  options: options.map((option) => ({ id: option.value, label: option.name ?? t`No type`, count: countOf(option.value) })),
  checked: options.map((option) => option.value).filter((value) => !hidden.includes(value)),
  onToggle,
});

export const depthFilter = (
  depth: number,
  defaultDepth: number,
  maxDepth: number,
  onChange: (depth: number) => void,
): ColumnGraphSingleFilter => ({
  kind: 'single',
  id: 'depth',
  title: t`Depth`,
  options: Array.from({ length: maxDepth }, (_, index) => index + 1)
    .map((option) => ({ id: String(option), label: plural(option, { one: '# level', other: '# levels' }) })),
  value: String(depth),
  neutral: String(defaultDepth),
  onChange: (optionId) => onChange(Number(optionId)),
});

interface CriteriaFilterArgs {
  counts: Record<RequirementCriterion, number>,
  hidden: ReadonlyArray<RequirementCriterion>,
  onToggle: (criterion: RequirementCriterion) => void,
  /** A colour the initial's tile is tinted with, bordered when left out. */
  tintProperty?: string,
}

export const criteriaFilter = ({ counts, hidden, onToggle, tintProperty }: CriteriaFilterArgs): ColumnGraphMultiFilter => ({
  kind: 'multi',
  id: 'criteria',
  title: t`Protects`,
  options: REQUIREMENT_CRITERIA.map((criterion) => ({
    id: criterion,
    label: securityCriterionLabel(criterion),
    count: counts[criterion],
    swatch: (
      <Text
        as="span"
        aria-hidden
        variant="content-caption"
        className="flex size-4 items-center justify-center rounded-[3px] border border-elevation-subtle-soft font-semibold"
        // eslint-disable-next-line lingui/no-unlocalized-strings -- a CSS value, not copy
        style={tintProperty === undefined ? undefined : { backgroundColor: `color-mix(in srgb, var(${tintProperty}) 40%, transparent)` }}
      >
        {criterionInitial(criterion)}
      </Text>
    ),
  })),
  checked: REQUIREMENT_CRITERIA.filter((criterion) => !hidden.includes(criterion)),
  onToggle: (optionId) => {
    const criterion = REQUIREMENT_CRITERIA.find((candidate) => candidate === optionId);
    if (criterion !== undefined) {
      onToggle(criterion);
    }
  },
});

export const requirementsLayerFilter = (count: number, shown: boolean, ink: string, onToggle: () => void): ColumnGraphMultiFilter => ({
  kind: 'multi',
  id: 'requirements-layer',
  title: t`Requirements layer`,
  options: [{
    id: 'requirements',
    label: t`Requirements`,
    count,
    swatch: (
      <svg aria-hidden width="20" height="8" className="shrink-0">
        <line x1="0" y1="4" x2="20" y2="4" strokeWidth="1.6" style={{ stroke: ink }} />
      </svg>
    ),
  }],
  checked: shown ? ['requirements'] : [],
  defaults: [],
  onToggle,
});
