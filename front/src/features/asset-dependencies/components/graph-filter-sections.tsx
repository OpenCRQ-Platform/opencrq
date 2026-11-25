import type { PrimaryToPrimaryLinkStrength, SupportToPrimaryLinkRole } from '@app/module/client';
import { PRIMARY_TO_PRIMARY_LINK_STRENGTHS } from '@app/module/client';
import { plural, t } from '@lingui/core/macro';
import type { FunctionComponent } from 'react';
import type { ColumnGraphMultiFilter, ColumnGraphSingleFilter } from '../../../components/shared/column-graph-filters-utils';
import type { RequirementCriterion } from '../../requirements/requirements-utils';
import type { GraphDirection } from '../dependency-graph-utils';
import { LINK_INK } from '../../../components/shared/column-graph-paint';
import { securityCriterionLabel } from '../../primary-assets/primary-asset-fields-labels';
import { REQUIREMENT_CRITERIA } from '../../requirements/requirements-utils';
import { getLinkRoleLabel } from '../link-role-labels';
import { ANY_LINK_ROLE } from '../link-roles-utils';
import { getLinkStrengthLabel } from '../link-strength-labels';
import { ANY_RESOURCE_TYPE } from '../primary-to-primary-links-utils';
import { criterionInitial } from '../requirement-layer-labels';
import { STRENGTH_INK_ALPHA } from './primary-asset-graph';

const UNKNOWN_INK = 'var(--fds-color-feedback-neutral-primary)';

export const StrengthSample: FunctionComponent<{ strength: PrimaryToPrimaryLinkStrength }> = ({ strength }) => (
  <svg aria-hidden width="20" height="8" className="shrink-0">
    <line
      x1="0"
      y1="4"
      x2="20"
      y2="4"
      strokeWidth="1.6"
      strokeDasharray={strength === 'unknown' ? '5 4' : undefined}
      opacity={STRENGTH_INK_ALPHA[strength]}
      style={{ stroke: strength === 'unknown' ? UNKNOWN_INK : LINK_INK }}
    />
  </svg>
);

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

export const strengthTitle = (): string => t({ message: 'Strength', context: 'of a dependency' });

export const roleFilter = (
  roles: ReadonlyArray<SupportToPrimaryLinkRole>,
  role: SupportToPrimaryLinkRole | typeof ANY_LINK_ROLE,
  onChange: (role: SupportToPrimaryLinkRole | typeof ANY_LINK_ROLE) => void,
): ColumnGraphSingleFilter => ({
  kind: 'single',
  id: 'role',
  title: t`Role`,
  options: [{ id: ANY_LINK_ROLE, label: t`All roles` }, ...roles.map((option) => ({ id: option, label: getLinkRoleLabel(option) }))],
  value: role,
  neutral: ANY_LINK_ROLE,
  onChange: (optionId) => onChange(roles.find((candidate) => candidate === optionId) ?? ANY_LINK_ROLE),
});

interface ResourceTypeChoice {
  value: string,
  name: string | null,
}

export const resourceTypeFilter = (
  options: ReadonlyArray<ResourceTypeChoice>,
  value: string,
  onChange: (resourceType: string) => void,
): ColumnGraphSingleFilter => ({
  kind: 'single',
  id: 'resource-type',
  title: t`Runs through`,
  options: [
    { id: ANY_RESOURCE_TYPE, label: t`All resource types` },
    ...options.map((option) => ({ id: option.value, label: option.name ?? t`No type` })),
  ],
  value,
  neutral: ANY_RESOURCE_TYPE,
  onChange,
});

const GRAPH_DIRECTIONS: ReadonlyArray<GraphDirection> = ['both', 'providers', 'dependents'];

const graphDirectionLabel = (direction: GraphDirection): string => {
  switch (direction) {
    case 'both': return t({ message: 'Both', context: 'graph direction' });
    case 'providers': return t({ message: 'Depends on', context: 'graph direction' });
    case 'dependents': return t({ message: 'Dependents', context: 'graph direction' });
  }
};

export const directionFilter = (direction: GraphDirection, onChange: (direction: GraphDirection) => void): ColumnGraphSingleFilter => ({
  kind: 'single',
  id: 'direction',
  title: t`Direction`,
  options: GRAPH_DIRECTIONS.map((option) => ({ id: option, label: graphDirectionLabel(option) })),
  value: direction,
  neutral: 'both',
  onChange: (optionId) => onChange(GRAPH_DIRECTIONS.find((candidate) => candidate === optionId) ?? 'both'),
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
      <span
        aria-hidden
        className="flex size-4 items-center justify-center rounded-[3px] border border-elevation-subtle-soft txt-mini font-semibold"
        style={tintProperty === undefined ? undefined : { backgroundColor: `color-mix(in srgb, var(${tintProperty}) 40%, transparent)` }}
      >
        {criterionInitial(criterion)}
      </span>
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
