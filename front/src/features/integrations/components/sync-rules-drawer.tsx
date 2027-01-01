import { Switch, Text } from '@filigran/design-system';
import { msg, t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import type { ConnectorSource } from '@app/module/client';
import type { Control } from 'react-hook-form';
import type { FunctionComponent, ReactNode } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { useMutation } from '@tanstack/react-query';
import type { ConnectorSyncRule } from '../connector-detail-types';
import { DrawerForm, DrawerFormActions, FormDrawer, MultiSelectField, useFormDrawerContext } from '../../../components/shared';
import { useTRPC } from '../../../lib';
import { scannerLabel, syncFindingTypeLabel } from '../sync-rule-vocabulary';

/** No scanner chosen is every scanner. */
interface SyncRulesFormValues {
  rules: Array<{ enabled: boolean, scanners: Array<string> }>,
}

const RuleFields: FunctionComponent<{ control: Control<SyncRulesFormValues>, index: number, rule: ConnectorSyncRule }> = ({ control, index, rule }) => {
  const enabled = useWatch({ control, name: `rules.${index}.enabled` });
  return (
    <div className="flex flex-col gap-3 border-t border-elevation-subtle-soft pt-5">
      <Controller
        control={control}
        name={`rules.${index}.enabled`}
        render={({ field }) => (
          <Switch checked={field.value} onCheckedChange={field.onChange} label={syncFindingTypeLabel(rule.findingType)} />
        )}
      />
      {enabled && rule.scannerChoices.length > 0 && (
        <Controller
          control={control}
          name={`rules.${index}.scanners`}
          render={({ field }) => (
            <MultiSelectField
              label={t`Scanners`}
              options={rule.scannerChoices.map((scanner) => ({ value: scanner, label: scannerLabel(scanner) }))}
              value={field.value}
              onChange={field.onChange}
              onBlur={field.onBlur}
              inputRef={field.ref}
              placeholder={field.value.length === 0 ? t`All scanners` : undefined}
              helperText={<Trans>Once you choose a scanner, a finding whose scanner is unknown is left out.</Trans>}
            />
          )}
        />
      )}
    </div>
  );
};

const SyncRulesForm: FunctionComponent<{ source: ConnectorSource, rules: ReadonlyArray<ConnectorSyncRule> }> = ({ source, rules }) => {
  const trpc = useTRPC();
  const { closeDrawer } = useFormDrawerContext();
  const form = useForm<SyncRulesFormValues>({
    defaultValues: { rules: rules.map(({ enabled, scanners }) => ({ enabled, scanners: scanners ?? [] })) },
  });
  const save = useMutation(trpc.connectors.saveSyncRules.mutationOptions({
    meta: { successMessage: msg`Synchronization rules saved.` },
    onSuccess: closeDrawer,
  }));

  const submit = (values: SyncRulesFormValues) => save.mutate({
    source,
    rules: rules.map(({ findingType }, index) => {
      const { enabled, scanners } = values.rules[index];
      return { findingType, enabled, scanners: scanners.length === 0 ? null : scanners };
    }),
  });

  return (
    <DrawerForm form={form} onSubmit={submit} footer={<DrawerFormActions isPending={save.isPending} />}>
      <Text variant="content-compact" className="text-default-secondary">
        <Trans>The next run applies these rules. Findings they leave out are withdrawn and no longer count in your risk. They are not marked as fixed.</Trans>
      </Text>
      {rules.map((rule, index) => <RuleFields key={rule.findingType} control={form.control} index={index} rule={rule} />)}
    </DrawerForm>
  );
};

interface SyncRulesDrawerProps {
  source: ConnectorSource,
  /** The rules the form opens with. */
  rules: ReadonlyArray<ConnectorSyncRule>,
  trigger: ReactNode,
}

export const SyncRulesDrawer: FunctionComponent<SyncRulesDrawerProps> = ({ source, rules, trigger }) => (
  <FormDrawer title={t`Edit synchronization rules`} trigger={trigger}>
    <SyncRulesForm source={source} rules={rules} />
  </FormDrawer>
);
