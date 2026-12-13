import { Input, RadioGroup, Text, Textarea } from '@filigran/design-system';
import { zodResolver } from '@hookform/resolvers/zod';
import { msg, t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { FINDING_SOURCE_TYPE_PATTERN, RESERVED_FINDING_SOURCE_TYPES } from '@app/module/client';
import { useMutation } from '@tanstack/react-query';
import type { FunctionComponent } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { z } from 'zod';
import { DrawerForm, DrawerFormActions, FormDrawer, InfoTooltip, RadioCard, useFormDrawerContext } from '../../../components/shared';
import { useTRPC } from '../../../lib';
import { closingsModeDescription, closingsModeLabel, sourceTypeRefusal } from '../pushed-source-vocabulary';

const DESCRIPTION_MAX_LENGTH = 500;

const CLOSINGS = ['own', 'scope'] as const;
type Closings = (typeof CLOSINGS)[number];

const isClosings = (value: string): value is Closings => (CLOSINGS as ReadonlyArray<string>).includes(value);

const buildSchema = () => z.object({
  sourceType: z.string().superRefine((value, ctx) => {
    if (!FINDING_SOURCE_TYPE_PATTERN.test(value)) {
      ctx.addIssue({ code: 'custom', message: sourceTypeRefusal('malformed') });
    } else if (RESERVED_FINDING_SOURCE_TYPES.includes(value)) {
      ctx.addIssue({ code: 'custom', message: sourceTypeRefusal('reserved') });
    }
  }),
  description: z.string().max(DESCRIPTION_MAX_LENGTH),
  closings: z.enum(CLOSINGS),
});

type ExternalConnectorValues = z.infer<ReturnType<typeof buildSchema>>;

/** What the drawer edits: absent while adding, the connector's own values when editing it. */
export interface EditedExternalConnector {
  id: string,
  sourceType: string,
  description: string | null,
  closesItself: boolean,
}

const ExternalConnectorForm: FunctionComponent<{
  edited: EditedExternalConnector | null,
  onAdded: (added: { sourceType: string, plainToken: string }) => void,
}> = ({ edited, onAdded }) => {
  const trpc = useTRPC();
  const { closeDrawer } = useFormDrawerContext();
  const form = useForm<ExternalConnectorValues>({
    // The source type is not edited, so the rules of a new one do not judge it.
    resolver: zodResolver(edited === null ? buildSchema() : buildSchema().extend({ sourceType: z.string() })),
    defaultValues: {
      sourceType: edited?.sourceType ?? '',
      description: edited?.description ?? '',
      closings: edited?.closesItself === false ? 'scope' : 'own',
    },
  });

  const register = useMutation(trpc.findingSources.registerOutsideSource.mutationOptions({
    meta: { skipSuccessToast: true, skipErrorToast: true },
    // The token is handed over at once: neither the observer nor the cache keeps it.
    gcTime: 0,
    onSuccess: ({ plainToken }, { sourceType }) => {
      closeDrawer();
      onAdded({ sourceType, plainToken });
      register.reset();
    },
    onError: (error) => {
      const reason = error.data?.reason;
      form.setError('sourceType', {
        message: reason === 'reserved' || reason === 'taken' || reason === 'malformed' ? sourceTypeRefusal(reason) : t`The connector could not be added. Try again.`,
      });
    },
  }));
  const update = useMutation(trpc.findingSources.updateOutsideSource.mutationOptions({
    meta: { successMessage: msg`Connector saved.` },
    onSuccess: closeDrawer,
  }));

  const submit = (values: ExternalConnectorValues) => {
    const description = values.description.trim() === '' ? null : values.description.trim();
    const closesItself = values.closings === 'own';
    if (edited === null) {
      register.mutate({ sourceType: values.sourceType, description, closesItself });
    } else {
      update.mutate({ id: edited.id, description, closesItself });
    }
  };

  return (
    <DrawerForm
      form={form}
      onSubmit={submit}
      footer={(
        <DrawerFormActions
          isPending={register.isPending || update.isPending}
          submitLabel={edited === null ? t`Add connector` : t`Save`}
        />
      )}
    >
      <Controller
        control={form.control}
        name="sourceType"
        render={({ field, fieldState }) => (
          <Input
            {...field}
            label={t`Source type`}
            required={edited === null}
            disabled={edited !== null}
            infoTooltip={(
              <InfoTooltip label={t`About the source type`}>
                <Trans>The name this source has on findings, rules and filters. 2 to 32 lower case letters, digits, dashes or underscores, starting with a letter. It cannot be changed once added.</Trans>
              </InfoTooltip>
            )}
            error={fieldState.error?.message}
          />
        )}
      />
      <Controller
        control={form.control}
        name="description"
        render={({ field, fieldState }) => (
          <Textarea
            {...field}
            rows={3}
            label={t`Description`}
            placeholder={t`Who runs it and what it scans`}
            error={fieldState.error?.message}
          />
        )}
      />
      <div className="flex flex-col gap-3">
        <Text as="span" variant="content-compact-medium"><Trans>Closings</Trans> *</Text>
        <Controller
          control={form.control}
          name="closings"
          render={({ field }) => (
            <RadioGroup
              value={field.value}
              onValueChange={(value) => {
                if (isClosings(value)) {
                  field.onChange(value);
                }
              }}
              aria-label={t`Closings`}
              className="flex flex-col gap-3"
            >
              <RadioCard value="own" title={closingsModeLabel(true)} description={closingsModeDescription(true)} />
              <RadioCard value="scope" title={closingsModeLabel(false)} description={closingsModeDescription(false)} />
            </RadioGroup>
          )}
        />
      </div>
    </DrawerForm>
  );
};

/** Adds an external connector, or edits the description and closings of one: never its source type. */
export const ExternalConnectorDrawer: FunctionComponent<{
  open: boolean,
  onClose: () => void,
  edited: EditedExternalConnector | null,
  onAdded: (added: { sourceType: string, plainToken: string }) => void,
}> = ({ open, onClose, edited, onAdded }) => {
  const sourceType = edited?.sourceType;
  return (
    <FormDrawer
      open={open}
      onClose={onClose}
      title={sourceType === undefined ? t`Add an external connector` : t`Edit ${sourceType}`}
    >
      {open && <ExternalConnectorForm edited={edited} onAdded={onAdded} />}
    </FormDrawer>
  );
};
