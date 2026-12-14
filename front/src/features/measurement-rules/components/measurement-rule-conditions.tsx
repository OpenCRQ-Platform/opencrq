import type { MappingRuleTextMatch } from '@app/module/client';
import { EXPECTATION_FUNCTION_VALUES, FINDING_DEFINITION_KIND_VALUES, MAPPING_RULE_TEXT_MATCHES } from '@app/module/client';
import { Alert, Button, Icon, IconButton, Input, Menu, MenuContent, MenuItem, MenuTrigger, Radio, RadioGroup, Text } from '@filigran/design-system';
import { t } from '@lingui/core/macro';
import type { FunctionComponent, ReactNode } from 'react';
import { Controller, useWatch } from 'react-hook-form';
import type { Control, UseFormSetValue } from 'react-hook-form';
import type { MappingRuleSources, RuleConditionKey } from '../measurement-rules-utils';
import type { RuleFormValues } from './measurement-rule-form-schema';
import { SingleSelectField } from '../../../components/shared';
import { definitionKindLabel, testsFunctionLabel } from '../../definition-mapping/definition-mapping-vocabulary';
import { RULE_CONDITION_KEYS, sourceOptionsOf, subSourceOptionsOf } from '../measurement-rules-utils';
import { RuleSourceMark, ruleSourceName } from './rule-source-mark';

export const conditionLabel = (key: RuleConditionKey): string => {
  switch (key) {
    case 'source':
      return t`Source`;
    case 'subSource':
      return t`Sub-source`;
    case 'kind':
      return t`Type`;
    case 'code':
      return t`Code`;
    case 'name':
      return t`Finding name`;
    case 'tests':
      return t`What it tests`;
  }
};

const conditionDescription = (key: RuleConditionKey): string => {
  switch (key) {
    case 'source':
      return t`Who reported it: OpenAEV, XTM One, Microsoft Defender, by hand`;
    case 'subSource':
      return t`The tool behind the source: github, tls-pqc`;
    case 'kind':
      return t`Vulnerability, misconfiguration or expectation`;
    case 'code':
    case 'name':
      return t`Exact, or a regular expression`;
    case 'tests':
      return t`For an expectation: the defence family and the function`;
  }
};

const textMatchLabel = (match: MappingRuleTextMatch): string => (match === 'exact' ? t`Exact` : t`Regular expression`);

/** The member of `values` a select answered, or null: a select hands back a plain string. */
const oneOf = <T extends string>(values: ReadonlyArray<T>, next: string | null): T | null =>
  values.find((value) => value === next) ?? null;

interface ConditionRowProps {
  conditionKey: RuleConditionKey,
  locked: boolean,
  onRemove: () => void,
  children: ReactNode,
}

const ConditionRow: FunctionComponent<ConditionRowProps> = ({ conditionKey, locked, onRemove, children }) => {
  const label = conditionLabel(conditionKey);
  return (
    <div role="group" aria-label={label} className="flex flex-col gap-2 rounded-sm border border-elevation-subtle-soft p-3">
      <div className="flex items-center justify-between gap-2">
        <Text as="span" variant="title-xs">{label}</Text>
        {!locked && (
          <IconButton type="button" priority="tertiary" size="sm" icon={<Icon name="x" size={16} />} aria-label={t`Remove the condition ${label}`} onClick={onRemove} />
        )}
      </div>
      {children}
    </div>
  );
};

interface TextConditionProps {
  control: Control<RuleFormValues>,
  matchName: 'codeMatch' | 'nameMatch',
  valueName: 'code' | 'nameValue',
  label: string,
  locked: boolean,
}

const TextCondition: FunctionComponent<TextConditionProps> = ({ control, matchName, valueName, label, locked }) => (
  <div className="flex flex-col gap-2">
    <Controller
      control={control}
      name={matchName}
      render={({ field }) => (
        <RadioGroup
          orientation="horizontal"
          value={field.value}
          onValueChange={(next) => field.onChange(oneOf(MAPPING_RULE_TEXT_MATCHES, next) ?? 'exact')}
          aria-label={t`How ${label} matches`}
          disabled={locked}
        >
          {MAPPING_RULE_TEXT_MATCHES.map((match) => <Radio key={match} value={match} label={textMatchLabel(match)} />)}
        </RadioGroup>
      )}
    />
    <Controller
      control={control}
      name={valueName}
      render={({ field, fieldState }) => (
        <Input {...field} aria-label={label} disabled={locked} error={fieldState.error?.message} />
      )}
    />
  </div>
);

interface MeasurementRuleConditionsProps {
  control: Control<RuleFormValues>,
  setValue: UseFormSetValue<RuleFormValues>,
  locked: boolean,
  families: ReadonlyArray<{ platformTypeKey: string, name: string }>,
  sources: MappingRuleSources | undefined,
  error: string | undefined,
}

/** The When section: one row per condition, added from a menu and each removed on its own. */
export const MeasurementRuleConditions: FunctionComponent<MeasurementRuleConditionsProps> = ({ control, setValue, locked, families, sources, error }) => {
  const shown = useWatch({ control, name: 'conditions' });
  const source = useWatch({ control, name: 'source' });
  const subSource = useWatch({ control, name: 'subSource' });
  const addable = RULE_CONDITION_KEYS.filter((key) => !shown.includes(key));

  const setConditions = (next: Array<RuleConditionKey>) => setValue('conditions', next, { shouldDirty: true, shouldValidate: error !== undefined });
  const add = (key: RuleConditionKey) => {
    // Only an expectation tests a defence, so asking what it tests shows its type as one.
    if (key === 'tests' && !shown.includes('kind')) {
      setValue('kind', 'expectation', { shouldDirty: true });
      setConditions([...shown, 'kind', 'tests']);
      return;
    }
    if (key === 'tests') {
      setValue('kind', 'expectation', { shouldDirty: true });
    }
    setConditions([...shown, key]);
  };
  const remove = (key: RuleConditionKey) => {
    // A removed row's value is reset, so a hidden value never lingers in the draft.
    const dirty = { shouldDirty: true };
    switch (key) {
      case 'source':
        setValue('source', null, dirty);
        break;
      case 'subSource':
        setValue('subSource', null, dirty);
        break;
      case 'kind':
        setValue('kind', null, dirty);
        break;
      case 'code':
        setValue('code', '', dirty);
        setValue('codeMatch', 'exact', dirty);
        break;
      case 'name':
        setValue('nameValue', '', dirty);
        setValue('nameMatch', 'exact', dirty);
        break;
      case 'tests':
        setValue('testsFamily', null, dirty);
        setValue('testsFunction', null, dirty);
        break;
    }
    setConditions(shown.filter((candidate) => candidate !== key));
  };

  const withCurrent = (options: Array<string>, current: string | null) => (current === null || options.includes(current) ? options : [...options, current]);
  const sourceOptions = withCurrent(sourceOptionsOf(sources), source).map((value) => ({ value, label: ruleSourceName(value) }));
  const subSourceOptions = withCurrent(subSourceOptionsOf(sources, shown.includes('source') ? source : null), subSource).map((value) => ({ value, label: value }));
  const kindOptions = FINDING_DEFINITION_KIND_VALUES.map((value) => ({ value, label: definitionKindLabel(value) }));
  const familyOptions = families.map((family) => ({ value: family.platformTypeKey, label: family.name }));
  const functionOptions = EXPECTATION_FUNCTION_VALUES.map((value) => ({ value, label: testsFunctionLabel(value) }));

  const fieldOf = (key: RuleConditionKey): ReactNode => {
    switch (key) {
      case 'source':
        return (
          <Controller
            control={control}
            name="source"
            render={({ field }) => (
              <div className="flex items-center gap-2">
                {field.value !== null && <RuleSourceMark source={field.value} />}
                <div className="min-w-0 flex-1">
                  <SingleSelectField
                    options={sourceOptions}
                    value={field.value}
                    onChange={field.onChange}
                    label={t`Source`}
                    hideLabel
                    disabled={locked}
                    placeholder={t`Select a source`}
                    emptyMessage={t`No source has reported a finding yet`}
                    renderOption={(option) => (
                      <span className="flex items-center gap-2">
                        <RuleSourceMark source={option.value} />
                        {option.label}
                      </span>
                    )}
                  />
                </div>
              </div>
            )}
          />
        );
      case 'subSource':
        return (
          <Controller
            control={control}
            name="subSource"
            render={({ field }) => (
              <SingleSelectField
                options={subSourceOptions}
                value={field.value}
                onChange={field.onChange}
                label={t`Sub-source`}
                hideLabel
                disabled={locked}
                placeholder={t`Select a sub-source`}
                emptyMessage={t`No source has named a sub-source yet`}
              />
            )}
          />
        );
      case 'kind':
        return (
          <Controller
            control={control}
            name="kind"
            render={({ field }) => (
              <SingleSelectField
                options={kindOptions}
                value={field.value}
                onChange={(next) => {
                  const kind = oneOf(FINDING_DEFINITION_KIND_VALUES, next);
                  field.onChange(kind);
                  if (kind !== 'expectation' && shown.includes('tests')) {
                    remove('tests');
                  }
                }}
                label={t`Type`}
                hideLabel
                disabled={locked}
                placeholder={t`Select a type`}
              />
            )}
          />
        );
      case 'code':
        return <TextCondition control={control} matchName="codeMatch" valueName="code" label={t`Code`} locked={locked} />;
      case 'name':
        return <TextCondition control={control} matchName="nameMatch" valueName="nameValue" label={t`Finding name`} locked={locked} />;
      case 'tests':
        return (
          <div className="grid grid-cols-[repeat(2,minmax(0,1fr))] gap-4">
            <Controller
              control={control}
              name="testsFamily"
              render={({ field }) => (
                <SingleSelectField
                  options={familyOptions}
                  value={field.value}
                  onChange={field.onChange}
                  label={t`Defence family tested`}
                  disabled={locked}
                  placeholder={t`Any family`}
                />
              )}
            />
            <Controller
              control={control}
              name="testsFunction"
              render={({ field }) => (
                <SingleSelectField
                  options={functionOptions}
                  value={field.value}
                  onChange={(next) => field.onChange(oneOf(EXPECTATION_FUNCTION_VALUES, next))}
                  label={t`Function tested`}
                  disabled={locked}
                  placeholder={t`Any function`}
                />
              )}
            />
          </div>
        );
    }
  };

  return (
    <section className="flex flex-col gap-3" aria-labelledby="measurement-rule-conditions">
      <div className="flex flex-col gap-1">
        <Text as="h3" variant="title-xs" id="measurement-rule-conditions">{t`When`}</Text>
        <Text variant="content-compact" className="text-default-secondary">
          {t`It targets the unique findings with one observation at least that meets every condition.`}
        </Text>
      </div>
      {shown.length === 0 && (
        <Alert severity={error === undefined ? 'info' : 'error'} title={t`Add one condition at least. Without one, the rule would target every finding.`} />
      )}
      {shown.map((key) => (
        <ConditionRow key={key} conditionKey={key} locked={locked} onRemove={() => remove(key)}>
          {fieldOf(key)}
        </ConditionRow>
      ))}
      {!locked && addable.length > 0 && (
        <div>
          <Menu>
            <MenuTrigger asChild>
              <Button type="button" priority="secondary" size="sm" startIcon={<Icon name="plus" size={16} />}>
                {t`Add a condition`}
              </Button>
            </MenuTrigger>
            <MenuContent align="start">
              {addable.map((key) => (
                <MenuItem key={key} onSelect={() => add(key)}>
                  <span className="flex flex-col">
                    <span>{conditionLabel(key)}</span>
                    <span className="content-compact text-default-secondary">{conditionDescription(key)}</span>
                  </span>
                </MenuItem>
              ))}
            </MenuContent>
          </Menu>
        </div>
      )}
    </section>
  );
};
