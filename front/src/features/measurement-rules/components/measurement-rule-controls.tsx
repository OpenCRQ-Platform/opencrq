import { Button, Icon, IconButton, Switch, Text } from '@filigran/design-system';
import { t } from '@lingui/core/macro';
import type { FunctionComponent } from 'react';
import { Controller, useFieldArray, useWatch } from 'react-hook-form';
import type { Control, UseFormSetValue } from 'react-hook-form';
import type { RuleFormValues } from './measurement-rule-form-schema';
import { NumberFormInput, SingleSelectField } from '../../../components/shared';
import { emptyControlDraft } from '../measurement-rules-utils';
import { MeasurementRuleTechniques } from './measurement-rule-techniques';

interface ControlCardProps {
  index: number,
  control: Control<RuleFormValues>,
  setValue: UseFormSetValue<RuleFormValues>,
  targetOptions: Array<{ value: string, label: string }>,
  locked: boolean,
  testable: boolean,
  onRemove: (() => void) | null,
}

const ControlCard: FunctionComponent<ControlCardProps> = ({ index, control, setValue, targetOptions, locked, testable, onRemove }) => {
  const draft = useWatch({ control, name: `controls.${index}` });
  return (
    <div className="flex flex-col gap-4 rounded-sm border border-elevation-subtle-soft p-4">
      <div className="flex items-end gap-2">
        <div className="min-w-0 flex-1">
          <Controller
            control={control}
            name={`controls.${index}.capabilityId`}
            render={({ field, fieldState }) => (
              <SingleSelectField
                options={targetOptions}
                value={field.value}
                onChange={(next) => {
                  if (next !== field.value) {
                    setValue(`controls.${index}.techniques`, [], { shouldDirty: true });
                  }
                  field.onChange(next);
                }}
                onBlur={field.onBlur}
                label={t`Control or layer`}
                required
                disabled={locked}
                placeholder={t`Select a control or layer`}
                emptyMessage={t`No control or layer found`}
                error={fieldState.error?.message}
              />
            )}
          />
        </div>
        {onRemove !== null && (
          <IconButton type="button" priority="tertiary" size="sm" icon={<Icon name="x" size={16} />} aria-label={t`Remove the control`} onClick={onRemove} />
        )}
      </div>
      {testable && (
        <div className="grid grid-cols-[repeat(2,minmax(0,1fr))] items-end gap-4">
          <Controller
            control={control}
            name={`controls.${index}.measures`}
            render={({ field }) => (
              <Switch checked={field.value} onCheckedChange={field.onChange} disabled={locked} label={t`A pass measures it`} />
            )}
          />
          {draft.measures && (
            <Controller
              control={control}
              name={`controls.${index}.reachPercent`}
              render={({ field, fieldState }) => (
                <NumberFormInput
                  value={field.value ?? undefined}
                  onChange={(next) => field.onChange(next ?? null)}
                  onBlur={field.onBlur}
                  ref={field.ref}
                  min={0}
                  max={100}
                  step={1}
                  label={t`Reach of a pass (%)`}
                  helperText={t`The share of the asset a pass speaks for.`}
                  disabled={locked}
                  error={fieldState.error?.message}
                />
              )}
            />
          )}
        </div>
      )}
      <Controller
        control={control}
        name={`controls.${index}.techniques`}
        render={({ field }) => (
          <MeasurementRuleTechniques
            capabilityId={draft.capabilityId}
            capabilityLabel={targetOptions.find((option) => option.value === draft.capabilityId)?.label ?? null}
            value={field.value}
            onChange={(next) => field.onChange(next)}
          />
        )}
      />
    </div>
  );
};

interface MeasurementRuleControlsProps {
  control: Control<RuleFormValues>,
  setValue: UseFormSetValue<RuleFormValues>,
  targetOptions: Array<{ value: string, label: string }>,
  locked: boolean,
  /** The rule targets expectations only, whose pass may measure a control. */
  testable: boolean,
  error: string | undefined,
}

/** What it touches: one card per control or layer, each with the techniques it opens. */
export const MeasurementRuleControls: FunctionComponent<MeasurementRuleControlsProps> = ({ control, setValue, targetOptions, locked, testable, error }) => {
  const controls = useFieldArray({ control, name: 'controls', keyName: 'fieldKey' });
  return (
    <section className="flex flex-col gap-3" aria-labelledby="measurement-rule-touches">
      <div className="flex flex-col gap-1">
        <Text as="h3" variant="title-xs" id="measurement-rule-touches">{t`What it touches`}</Text>
        <Text variant="content-compact" className="text-default-secondary">{t`What a bad outcome lowers, opens or, for an expectation, measures.`}</Text>
      </div>
      <Text as="h4" variant="content-compact" className="font-medium">{t`Controls and layers`}</Text>
      {controls.fields.length === 0 && (
        <Text variant="content-compact" className={error === undefined ? 'text-default-secondary' : 'text-feedback-error-primary'}>
          {error ?? t`None yet.`}
        </Text>
      )}
      {controls.fields.map((field, index) => (
        <ControlCard
          key={field.fieldKey}
          index={index}
          control={control}
          setValue={setValue}
          targetOptions={targetOptions}
          locked={locked}
          testable={testable}
          onRemove={locked ? null : () => controls.remove(index)}
        />
      ))}
      {!locked && (
        <div>
          <Button type="button" priority="secondary" size="sm" startIcon={<Icon name="plus" size={16} />} onClick={() => controls.append(emptyControlDraft())}>
            {t`Add a control or layer`}
          </Button>
        </div>
      )}
    </section>
  );
};
