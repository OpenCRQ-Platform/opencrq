import type { MappingRuleMode } from '@app/module/client';
import { MAPPING_RULE_MODES } from '@app/module/client';
import { Alert, RadioGroup, Text } from '@filigran/design-system';
import { i18n } from '@lingui/core';
import { plural, t } from '@lingui/core/macro';
import type { FunctionComponent } from 'react';
import type { MappingRulePreview } from '../measurement-rules-utils';
import { RadioCard } from '../../../components/shared/radio-card';
import { ruleSourceName } from './rule-source-mark';

export const modeLabel = (mode: MappingRuleMode): string => (mode === 'add' ? t`Add` : t`Replace`);

export const modeDescription = (mode: MappingRuleMode): string => (mode === 'add'
  ? t`Its controls and techniques join what the sources of these findings say.`
  : t`What the sources of these findings say about them from now on no longer counts. The rules that target them decide alone.`);

/** What a replace rule drops, said with one example: nothing to say when no targeted unique finding carries a source's value. */
export const replacedWarning = (replaced: NonNullable<MappingRulePreview['replaced']>): string | null => {
  if (replaced.definitions === 0 || replaced.example === null) {
    return null;
  }
  const sources = new Intl.ListFormat(i18n.locale || 'en', { type: 'conjunction' }).format(replaced.sources.map(ruleSourceName));
  const control = replaced.example.capabilityExternalId;
  const finding = replaced.example.definitionName;
  const count = replaced.definitions;
  return plural(replaced.sources.length, {
    one: `${sources} says something about ${count} of these unique findings, such as ${control} on ${finding}. Once they send these findings again with this rule enabled, none of it counts.`,
    other: `${sources} say something about ${count} of these unique findings, such as ${control} on ${finding}. Once they send these findings again with this rule enabled, none of it counts.`,
  });
};

interface MeasurementRuleModeProps {
  value: MappingRuleMode,
  onChange: (mode: MappingRuleMode) => void,
  /** What the preview of a replace rule found it drops, absent while the preview is not read. */
  replaced: MappingRulePreview['replaced'] | undefined,
}

export const MeasurementRuleMode: FunctionComponent<MeasurementRuleModeProps> = ({ value, onChange, replaced }) => {
  const warning = value === 'replace' && replaced !== undefined && replaced !== null ? replacedWarning(replaced) : null;
  return (
    <section className="flex flex-col gap-3" aria-labelledby="measurement-rule-mode">
      <Text as="h3" variant="title-xs" id="measurement-rule-mode">{t`Mode`}</Text>
      <RadioGroup
        value={value}
        onValueChange={(next) => {
          const mode = MAPPING_RULE_MODES.find((candidate) => candidate === next);
          if (mode !== undefined) {
            onChange(mode);
          }
        }}
        aria-label={t`Mode`}
        className="grid grid-cols-[repeat(2,minmax(0,1fr))] gap-3"
      >
        {MAPPING_RULE_MODES.map((mode) => (
          <RadioCard key={mode} value={mode} title={modeLabel(mode)} description={modeDescription(mode)} />
        ))}
      </RadioGroup>
      {warning !== null && <Alert severity="warning" title={warning} />}
    </section>
  );
};
