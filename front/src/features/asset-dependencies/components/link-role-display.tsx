import { Chip, Text } from '@filigran/design-system';
import type { CriterionInheritance, InheritedCriteria, SecurityCriterion, SecurityNeedLevel, SupportToPrimaryLinkRole } from '@app/module/client';
import { SECURITY_NEED_LEVELS, UNKNOWN_LINK_ROLE } from '@app/module/client';
import { i18n } from '@lingui/core';
import { t } from '@lingui/core/macro';
import type { FunctionComponent } from 'react';
import { InfoTooltip, TooltipHint, TooltipHintProvider } from '../../../components/shared';
import { cn } from '../../../utils';
import {
  getCriterionInheritanceHint,
  getInheritedCriterionChipLabel,
  getLinkRoleLabel,
  getReachedCriterionChipLabel,
  getSecurityCriterionLetter,
} from '../link-role-labels';
import { securityCriteriaOrder } from '../link-roles-utils';
import { SecurityNeedChip } from '../../primary-assets/components/security-need-chip';
import { securityCriterionLabel } from '../../primary-assets/primary-asset-fields-labels';

export const LinkRoleChips: FunctionComponent<{ roles: ReadonlyArray<SupportToPrimaryLinkRole> }> = ({ roles }) => (
  <span className="flex flex-wrap gap-1.5">
    {roles.map((role) => (
      <Chip
        key={role}
        label={getLinkRoleLabel(role)}
        className={cn(role === UNKNOWN_LINK_ROLE && 'border border-dashed border-elevation-default bg-transparent text-default-secondary')}
      />
    ))}
  </span>
);

const inheritanceClassName = (inheritance: CriterionInheritance): string => cn(
  inheritance === 'full' && 'bg-[color:var(--text-default-primary)] text-negative-primary',
  inheritance === 'lower' && 'border border-dashed border-elevation-default bg-elevation-highlight text-default-primary',
  inheritance === 'none' && 'border border-elevation-subtle text-default-disabled',
);

export const InheritedCriteriaTiles: FunctionComponent<{ criteria: InheritedCriteria }> = ({ criteria }) => (
  <TooltipHintProvider>
    <span className="flex gap-1">
      {securityCriteriaOrder(i18n.locale).map((criterion) => {
        const hint = getCriterionInheritanceHint(criterion, criteria[criterion]);
        return (
          <TooltipHint key={criterion} hint={hint}>
            <Text
              as="span"
              variant="content-compact-bold"
              role="img"
              aria-label={hint}
              className={`inline-flex size-6 items-center justify-center rounded-[var(--radius-sm)] ${inheritanceClassName(criteria[criterion])}`}
            >
              {getSecurityCriterionLetter(criterion)}
            </Text>
          </TooltipHint>
        );
      })}
    </span>
  </TooltipHintProvider>
);

export const InheritedCriteriaChips: FunctionComponent<{
  criteria: InheritedCriteria,
  chipLabel?: (criterion: SecurityCriterion, inheritance: CriterionInheritance) => string,
}> = ({ criteria, chipLabel }) => (
  <span className="flex flex-wrap gap-2" aria-live="polite">
    {securityCriteriaOrder(i18n.locale).map((criterion) => {
      const inheritance = criteria[criterion];
      const label = chipLabel ?? getInheritedCriterionChipLabel;
      return (
        <Text
          as="span"
          variant="content-compact"
          key={criterion}
          className={`inline-flex h-8 items-center gap-2 rounded-[var(--radius-sm)] pl-1 pr-3 ${inheritanceClassName(inheritance)}`}
        >
          <span aria-hidden className="inline-flex size-6 items-center justify-center font-semibold">{getSecurityCriterionLetter(criterion)}</span>
          {label(criterion, inheritance)}
        </Text>
      );
    })}
  </span>
);

export const CriteriaReachedChips: FunctionComponent<{ criteria: InheritedCriteria }> = ({ criteria }) => (
  <InheritedCriteriaChips criteria={criteria} chipLabel={getReachedCriterionChipLabel} />
);

export const CriteriaReachedLegend: FunctionComponent = () => (
  <InfoTooltip label={t`About the criteria reached`}>
    <span>{t`The security criteria of the targeted primary asset this outcome's loss depends on: confidentiality, integrity, availability and traceability.`}</span>
    <span>{t`Filled: reached, the loss cannot happen without breaching it. Dashed: partly reached, the breach adds a secondary share of the loss. Empty: not reached, no loss driver depends on it.`}</span>
  </InfoTooltip>
);

export const InheritedCriteriaLegend: FunctionComponent = () => (
  <InfoTooltip label={t`About inherited criteria`}>
    <span>{t`The security criteria of the primary asset the supporting asset takes on: confidentiality, integrity, availability and traceability.`}</span>
    <span>{t`Filled: inherited. Dashed: one notch lower. Empty: not inherited. With several roles or several primary assets, the strongest wins.`}</span>
  </InfoTooltip>
);

/** The level a direct link passes on each criterion, highest first; a criterion it passes nothing on is left out. */
export const PassedLevels: FunctionComponent<{ passes: Record<SecurityCriterion, SecurityNeedLevel | null> }> = ({ passes }) => {
  const passed = securityCriteriaOrder(i18n.locale)
    .flatMap((criterion) => {
      const level = passes[criterion];
      return level === null ? [] : [{ criterion, level }];
    })
    .sort((a, b) => SECURITY_NEED_LEVELS.indexOf(b.level) - SECURITY_NEED_LEVELS.indexOf(a.level));
  if (passed.length === 0) {
    return <Text as="span" variant="content-compact" className="text-default-secondary">{t({ message: 'Nothing', context: 'a dependency that passes no criticality' })}</Text>;
  }
  return (
    <span className="flex flex-wrap gap-1.5">
      {passed.map(({ criterion, level }) => (
        <span key={criterion} className="inline-flex items-center gap-1" title={securityCriterionLabel(criterion)}>
          <Text as="span" variant="content-compact-bold" aria-label={securityCriterionLabel(criterion)}>{getSecurityCriterionLetter(criterion)}</Text>
          <SecurityNeedChip level={level} />
        </span>
      ))}
    </span>
  );
};
