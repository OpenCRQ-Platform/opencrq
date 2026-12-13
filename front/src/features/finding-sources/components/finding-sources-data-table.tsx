import { Icon, Input, Switch } from '@filigran/design-system';
import { zodResolver } from '@hookform/resolvers/zod';
import { msg, t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { FunctionComponent, ReactElement } from 'react';
import { useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { z } from 'zod';
import type { ColumnDefWithOptionsHeader } from '../../../components/ui/data-table-types';
import { DrawerForm, DrawerFormActions, FormDrawer } from '../../../components/shared';
import { DeleteConfirmDialog } from '../../../components/shared/delete-confirm-dialog';
import { IconActions, IconActionsItem } from '../../../components/shared/icon-actions';
import { DataPageLayout } from '../../../components/ui/data-page-layout';
import { useConfirmationDialog } from '../../../hooks';
import { useTRPC } from '../../../lib';
import { formatDate } from '../../../utils';
import { TokenRevealDialog } from '../../service-accounts';
import { sourceTypeRefusal } from '../finding-sources-utils';

const registerFormSchema = z.object({
  sourceType: z.string().superRefine((value, ctx) => {
    const refusal = sourceTypeRefusal(value);
    if (refusal !== null) {
      ctx.addIssue({
        code: 'custom',
        message: refusal === 'reserved' ? t`This name belongs to a source of the platform.` : t`2 to 32 characters: lower case letters, digits, "_" and "-", starting with a letter.`,
      });
    }
  }),
  closesItself: z.boolean(),
});

const RegisterSourceForm: FunctionComponent<{ onRegistered: (plainToken: string) => void }> = ({ onRegistered }) => {
  const trpc = useTRPC();
  const form = useForm<z.infer<typeof registerFormSchema>>({
    resolver: zodResolver(registerFormSchema),
    defaultValues: { sourceType: '', closesItself: true },
  });
  const register = useMutation(trpc.findingSources.registerOutsideSource.mutationOptions({ meta: { successMessage: msg`Finding source registered successfully.` } }));

  const onSubmit = async (values: z.infer<typeof registerFormSchema>) => {
    const { plainToken } = await register.mutateAsync(values);
    onRegistered(plainToken);
  };

  return (
    <DrawerForm form={form} onSubmit={onSubmit} footer={<DrawerFormActions isPending={form.formState.isSubmitting} />}>
      <Controller
        control={form.control}
        name="sourceType"
        render={({ field, fieldState }) => (
          <Input
            {...field}
            label={t`Source type`}
            required
            placeholder="acme-scanner"
            helperText={t`The name rules and findings know this source by. It cannot be changed.`}
            error={fieldState.error?.message}
          />
        )}
      />
      <Controller
        control={form.control}
        name="closesItself"
        render={({ field }) => (
          <Switch
            checked={field.value}
            onCheckedChange={field.onChange}
            label={t`Sends its own closings: otherwise it sends a closing message for what it no longer sees`}
          />
        )}
      />
    </DrawerForm>
  );
};

interface FindingSourceRow {
  id: string,
  sourceType: string,
  closesItself: boolean,
  serviceAccountId: string | null,
  createdAt: string,
}

export const FindingSourcesDataTable: FunctionComponent = () => {
  const trpc = useTRPC();
  const [registering, setRegistering] = useState(false);
  const [revealedToken, setRevealedToken] = useState<string | null>(null);
  const deleteDialog = useConfirmationDialog();
  const { data, isLoading } = useQuery(trpc.findingSources.listOutsideSources.queryOptions());
  const deleteSource = useMutation(trpc.findingSources.deleteOutsideSource.mutationOptions({ meta: { successMessage: msg`Finding source deleted successfully.` } }));

  const columns: Array<ColumnDefWithOptionsHeader<FindingSourceRow, unknown>> = [
    {
      id: 'sourceType',
      accessorKey: 'sourceType',
      header: t`Source type`,
      size: 220,
      cell: ({ row }): ReactElement => (
        <span className="flex items-center gap-2 font-medium">
          <Icon name="puzzle" size={16} aria-hidden className="text-default-secondary" />
          {row.original.sourceType}
        </span>
      ),
    },
    {
      id: 'closings',
      header: t`Closings`,
      size: 260,
      cell: ({ row }): ReactElement => <span>{row.original.closesItself ? t`Sent by the source` : t`By a closing message`}</span>,
    },
    {
      id: 'serviceAccount',
      header: t`Service account`,
      size: 220,
      cell: ({ row }): ReactElement => {
        const { serviceAccountId } = row.original;
        return serviceAccountId === null
          ? <span />
          : (
            <Link
              from="/$tenantId/{-$organizationId}"
              to="settings/security/service-accounts/$serviceAccountId"
              params={{ serviceAccountId }}
              className="underline-offset-2 hover:underline"
            >
              <Trans>Tokens</Trans>
            </Link>
          );
      },
    },
    {
      id: 'createdAt',
      header: t`Registered`,
      size: 160,
      cell: ({ row }): ReactElement => <span>{formatDate(row.original.createdAt)}</span>,
    },
    {
      id: 'actions',
      header: '',
      size: 50,
      enableHiding: false,
      enableResizing: false,
      cell: ({ row }): ReactElement => (
        <div className="flex items-center justify-end">
          <IconActions icon={<Icon name="ellipsis-vertical" size={16} className="text-filigran-brand-primary" />}>
            <IconActionsItem onClick={() => deleteDialog.requestConfirmation(row.original.id)}>{t`Delete`}</IconActionsItem>
          </IconActions>
        </div>
      ),
    },
  ];

  return (
    <>
      <DataPageLayout
        data={data ?? []}
        columns={columns}
        isLoading={isLoading}
        storageKey="findingSources"
        search={{ placeholder: t`Search finding sources...`, texts: (source) => [source.sourceType] }}
        onCreate={() => setRegistering(true)}
      />

      <FormDrawer open={registering} onClose={() => setRegistering(false)} title={t`Register a finding source`}>
        <RegisterSourceForm onRegistered={(plainToken) => {
          setRegistering(false);
          setRevealedToken(plainToken);
        }}
        />
      </FormDrawer>

      <TokenRevealDialog open={revealedToken !== null} token={revealedToken ?? ''} onClose={() => setRevealedToken(null)} />

      <DeleteConfirmDialog
        open={deleteDialog.isOpen}
        onOpenChange={(open) => {
          if (!open) {
            deleteDialog.cancel();
          }
        }}
        onConfirm={() => {
          const id = deleteDialog.confirm();
          if (id !== null) {
            deleteSource.mutate({ id });
          }
        }}
        title={<Trans>Delete this finding source</Trans>}
        description={<Trans>Its tokens are revoked and its service account disabled at once. The observations it sent stay on their findings.</Trans>}
      />
    </>
  );
};
