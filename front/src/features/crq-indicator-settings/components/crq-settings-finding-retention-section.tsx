import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import type { FunctionComponent } from 'react';
import type { Control } from 'react-hook-form';
import { Controller } from 'react-hook-form';
import { Text } from '@filigran/design-system';
import { FINDING_RETENTION_MAX_DAYS } from '@app/module/client';
import type { CrqIndicatorSettingsFormValues } from './crq-indicator-settings-schema';
import { NullableNumberInput, SectionCard } from '../../../components/shared';

interface CrqSettingsFindingRetentionSectionProps {
  control: Control<CrqIndicatorSettingsFormValues>,
}

export const CrqSettingsFindingRetentionSection: FunctionComponent<CrqSettingsFindingRetentionSectionProps> = ({ control }) => (
  <SectionCard title={t`Retention of findings`}>
    <Text variant="content-compact" className="text-default-secondary">
      <Trans>
        Each night, a vulnerability or a misconfiguration that no source has reported for this many
        days is deleted, with its observations, its history, its scores and the decisions people
        took on it. A finding a source still reports, an applicable finding and a test result are
        kept. A deleted finding a source reports again comes back as a new finding.
      </Trans>
    </Text>
    <div className="grid grid-cols-2 gap-4">
      <Controller
        control={control}
        name="findingRetentionDays"
        render={({ field, fieldState }) => (
          <NullableNumberInput
            label={t`Delete findings unobserved for (days)`}
            helperText={t`A deletion cannot be undone. Below 367 days, the remediation pace, the activity of findings, the monthly tests and the history of postures lose the oldest findings they show. Leave empty to keep every finding.`}
            step="1"
            min={1}
            max={FINDING_RETENTION_MAX_DAYS}
            value={field.value}
            onChange={field.onChange}
            onBlur={field.onBlur}
            name={field.name}
            ref={field.ref}
            error={fieldState.error?.message}
          />
        )}
      />
    </div>
  </SectionCard>
);
