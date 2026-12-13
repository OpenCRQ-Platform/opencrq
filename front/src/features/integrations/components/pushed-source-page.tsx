import { Button, Chip, Icon, IconButton, Link as FdsLink, Tabs, TabsList, TabsTrigger, Text } from '@filigran/design-system';
import { msg, t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { SERVICE_ACCOUNT_TOKEN_PREFIX } from '@app/utils/service-account-token';
import { UNAPPLIED_MESSAGES_KEPT_PER_CALL } from '@app/module/client';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import type { TRPCRouter } from '@app/back/src/types/trpc-router';
import type { inferRouterOutputs } from '@trpc/server';
import type { FunctionComponent, ReactElement } from 'react';
import { useState } from 'react';
import type { ColumnDefWithOptionsHeader } from '../../../components/ui/data-table-types';
import type { UnappliedFilter } from '../pushed-source-utils';
import { CardField, ConfirmDialog, SectionCard, TooltipHintProvider } from '../../../components/shared';
import { DeleteConfirmDialog } from '../../../components/shared/delete-confirm-dialog';
import { IconActions, IconActionsItem } from '../../../components/shared/icon-actions';
import { DataPageLayout } from '../../../components/ui/data-page-layout';
import { Loader } from '../../../components/ui';
import { useCopyToClipboard } from '../../../hooks';
import { useTRPC } from '../../../lib';
import { EMPTY_VALUE, formatDateMinute, formatNumber, formatRelativeTime } from '../../../utils';
import { TokenRevealDialog } from '../../service-accounts/components/service-account-tokens';
import { connectionComesFirst, exampleCall, observationsEndpoint, unappliedOutcomeOf, XTM_ONE_SOURCE_TYPE } from '../pushed-source-utils';
import { closingsModeLabel, unappliedOutcomeLabel, unappliedReason } from '../pushed-source-vocabulary';
import { ConnectorStateChip } from './connector-state-chip';
import { ExternalConnectorDrawer } from './external-connector-drawer';
import { pushedSourceDescription, PushedSourceMark, pushedSourceName } from './pushed-source-identity';

type PushedSource = NonNullable<inferRouterOutputs<TRPCRouter>['findingSources']['getPushedSource']>;
type UnappliedRow = inferRouterOutputs<TRPCRouter>['findingSources']['listUnappliedMessages']['rows'][number];

const OBSERVATION_MESSAGE_REFERENCE_URL = 'https://github.com/OpenCRQ-Platform/opencrq/blob/main/docs/deployment/observations-endpoint.md';

const Figure: FunctionComponent<{ title: string, value: string, detail?: string }> = ({ title, value, detail }) => (
  <CardField title={title}>
    <Text as="span" variant="content-base" className="tabular-nums">{value}</Text>
    {detail !== undefined && <Text as="span" variant="content-caption" className="block text-default-secondary">{detail}</Text>}
  </CardField>
);

const ReceivingCard: FunctionComponent<{ source: PushedSource }> = ({ source }) => {
  const received = source.state !== 'never_received';
  const count = (value: number) => (received ? formatNumber(value) : EMPTY_VALUE);
  return (
    <SectionCard title={t`Receiving`} titleVariant="heading">
      <div className="grid grid-cols-2 gap-4 md:grid-cols-5">
        <Figure
          title={t`Last message`}
          value={source.lastMessageAt === null ? EMPTY_VALUE : formatRelativeTime(source.lastMessageAt)}
          detail={source.lastMessageAt === null ? undefined : formatDateMinute(source.lastMessageAt)}
        />
        <Figure title={t`Accepted (7 days)`} value={count(source.acceptedInRetention)} />
        <Figure title={t`Asset unknown (7 days)`} value={count(source.assetUnknownInRetention)} />
        <Figure title={t`Refused (7 days)`} value={count(source.refusedInRetention)} />
        <Figure title={t`Objects`} value={count(source.objects)} />
      </div>
    </SectionCard>
  );
};

const unappliedColumns = (): Array<ColumnDefWithOptionsHeader<UnappliedRow, unknown>> => [
  {
    id: 'receivedAt',
    accessorKey: 'receivedAt',
    header: t`Received`,
    size: 170,
    cell: ({ row }): ReactElement => <span className="tabular-nums">{formatDateMinute(row.original.receivedAt)}</span>,
  },
  {
    id: 'messageId',
    accessorKey: 'messageId',
    header: t`Message ID`,
    size: 260,
    cell: ({ row }): ReactElement => (row.original.outcome === 'call_refused'
      ? <span>{t`Whole call`}</span>
      : <span className="truncate font-mono">{row.original.messageId ?? EMPTY_VALUE}</span>),
  },
  {
    id: 'outcome',
    accessorKey: 'outcome',
    header: t`Outcome`,
    size: 140,
    cell: ({ row }): ReactElement => <Chip severity={row.original.outcome === 'asset_unknown' ? 'medium' : 'critical'} label={unappliedOutcomeLabel(row.original.outcome)} />,
  },
  {
    id: 'reason',
    accessorKey: 'reason',
    header: t`Reason`,
    size: 300,
    cell: ({ row }): ReactElement => <span className="truncate">{unappliedReason(row.original)}</span>,
  },
  {
    id: 'sourceAssetId',
    accessorKey: 'sourceAssetId',
    header: t`Source asset ID`,
    size: 200,
    cell: ({ row }): ReactElement => <span className="truncate font-mono" title={row.original.sourceAssetId ?? undefined}>{row.original.sourceAssetId ?? EMPTY_VALUE}</span>,
  },
  {
    id: 'hints',
    accessorKey: 'hints',
    header: t`Hints sent`,
    size: 300,
    cell: ({ row }): ReactElement => <span className="truncate font-mono" title={row.original.hints ?? undefined}>{row.original.hints ?? EMPTY_VALUE}</span>,
  },
];

const NotAppliedCard: FunctionComponent<{ source: PushedSource }> = ({ source }) => {
  const trpc = useTRPC();
  const [filter, setFilter] = useState<UnappliedFilter>('all');
  const { data, isLoading } = useQuery(trpc.findingSources.listUnappliedMessages.queryOptions({ registrationId: source.id, outcome: unappliedOutcomeOf(filter) }));
  const total = source.refusedInRetention + source.assetUnknownInRetention;
  const all = formatNumber(total);
  const refused = formatNumber(source.refusedInRetention);
  const assetUnknown = formatNumber(source.assetUnknownInRetention);
  const kept = UNAPPLIED_MESSAGES_KEPT_PER_CALL;
  return (
    <SectionCard
      title={t`Not applied`}
      titleVariant="heading"
      headerAction={total === 0 ? undefined : (
        <Tabs value={filter} onValueChange={(value) => setFilter(value === 'refused' || value === 'asset_unknown' ? value : 'all')}>
          <TabsList aria-label={t`Outcome`}>
            <TabsTrigger value="all">{t`All ${all}`}</TabsTrigger>
            <TabsTrigger value="refused">{t`Refused ${refused}`}</TabsTrigger>
            <TabsTrigger value="asset_unknown">{t`Asset unknown ${assetUnknown}`}</TabsTrigger>
          </TabsList>
        </Tabs>
      )}
    >
      {total === 0
        ? <Text variant="content-compact" className="text-default-secondary"><Trans>Nothing refused yet.</Trans></Text>
        : (
          <div className="flex flex-col gap-3">
            <Text variant="content-compact" className="text-default-secondary"><Trans>The last 7 days, newest first.</Trans></Text>
            {data?.cut === true && (
              <Text variant="content-compact" className="text-default-secondary">
                <Trans>Only the first {kept} messages not applied of each call are kept here. The figures of Receiving count them all.</Trans>
              </Text>
            )}
            <DataPageLayout
              data={data?.rows ?? []}
              columns={unappliedColumns()}
              storageKey="pushed-source-not-applied"
              isLoading={isLoading}
              enableSorting={false}
              hideToolbar
              fixedColumnWidths
              initialPageSize={10}
            />
          </div>
        )}
    </SectionCard>
  );
};

const CopyableCode: FunctionComponent<{ value: string, label: string, block?: boolean }> = ({ value, label, block }) => {
  const { copied, copy } = useCopyToClipboard();
  return (
    <div className="flex items-start gap-2 rounded-md border border-elevation-subtle bg-elevation-highlight px-3 py-2">
      {block === true
        ? <pre className="flex-1 overflow-x-auto whitespace-pre font-mono text-[12px] leading-5">{value}</pre>
        : <Text as="code" variant="content-compact" className="flex-1 break-all font-mono">{value}</Text>}
      <IconButton
        priority="tertiary"
        size="sm"
        className="shrink-0"
        aria-label={label}
        icon={copied ? <Icon name="check" size={16} className="text-feedback-success-primary" /> : <Icon name="copy" size={16} />}
        onClick={() => void copy(value)}
      />
    </div>
  );
};

const tokenUse = (token: NonNullable<PushedSource['token']>): string => {
  const created = token.createdAt === null ? EMPTY_VALUE : formatDateMinute(token.createdAt);
  if (token.lastUsedAt === null) {
    return t`Created ${created}, never used`;
  }
  const lastUsed = formatRelativeTime(token.lastUsedAt);
  return t`Created ${created}, last used ${lastUsed}`;
};

const ConnectionCard: FunctionComponent<{ source: PushedSource }> = ({ source }) => {
  const endpoint = observationsEndpoint(window.location.origin);
  return (
    <SectionCard
      title={t`Connection`}
      titleVariant="heading"
      headerAction={source.sourceType === XTM_ONE_SOURCE_TYPE ? undefined : (
        <FdsLink href={OBSERVATION_MESSAGE_REFERENCE_URL} target="_blank" rel="noreferrer">
          <Trans>Observation message reference</Trans>
        </FdsLink>
      )}
    >
      {source.sourceType === XTM_ONE_SOURCE_TYPE
        ? (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <CardField title={t`Linked by`}>
              <Text as="span" variant="content-base"><Trans>XTM One, with its own endpoint, payload and token</Trans></Text>
            </CardField>
            <CardField title={t`Closings`}><Chip label={closingsModeLabel(source.closesItself)} /></CardField>
          </div>
        )
        : (
          <div className="flex flex-col gap-4">
            <CardField title={t`Endpoint`}><CopyableCode value={`POST ${endpoint}`} label={t`Copy the endpoint`} /></CardField>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <CardField title={t`Token`}>
                {source.token === null
                  ? <Text as="span" variant="content-base" className="text-default-secondary"><Trans>Revoked: every call is refused until a token is rotated.</Trans></Text>
                  : (
                    <span className="flex flex-col gap-1">
                      <span className="flex items-center gap-2">
                        <Text as="span" variant="content-base" className="font-mono">{SERVICE_ACCOUNT_TOKEN_PREFIX}{source.token.tokenId}...</Text>
                        <Chip label={t`Never expires`} />
                      </span>
                      <Text as="span" variant="content-caption" className="text-default-secondary">{tokenUse(source.token)}</Text>
                    </span>
                  )}
              </CardField>
              <CardField title={t`Closings`}><Chip label={closingsModeLabel(source.closesItself)} /></CardField>
            </div>
            <CardField title={t`Example`}><CopyableCode value={exampleCall(endpoint)} label={t`Copy the example`} block /></CardField>
          </div>
        )}
    </SectionCard>
  );
};

type PendingConfirmation = 'rotate' | 'revoke' | 'delete' | null;

const ExternalConnectorActions: FunctionComponent<{ source: PushedSource }> = ({ source }) => {
  const trpc = useTRPC();
  const navigate = useNavigate();
  const [pending, setPending] = useState<PendingConfirmation>(null);
  const [editing, setEditing] = useState(false);
  const [revealed, setRevealed] = useState<string | null>(null);
  const name = source.sourceType;
  const observations = formatNumber(source.observations);

  const rotate = useMutation(trpc.findingSources.rotateOutsideSourceToken.mutationOptions({
    meta: { skipSuccessToast: true },
    // With `reset()` on close, the token leaves the cache once its dialog does.
    gcTime: 0,
    onSuccess: ({ plainToken }) => setRevealed(plainToken),
  }));
  const revoke = useMutation(trpc.findingSources.revokeOutsideSourceToken.mutationOptions({
    meta: { successMessage: msg`Token revoked.` },
  }));
  const remove = useMutation(trpc.findingSources.deleteOutsideSource.mutationOptions({
    meta: { successMessage: msg`Connector deleted.` },
    onSuccess: () => void navigate({ from: '/$tenantId/{-$organizationId}/integrations/pushed/$sourceType', to: '../../deployed' }),
  }));
  const close = (open: boolean) => {
    if (!open) {
      setPending(null);
    }
  };

  return (
    <>
      <Button startIcon={<Icon name="refresh-cw" size={16} />} loading={rotate.isPending} onClick={() => setPending('rotate')}>
        <Trans>Rotate token</Trans>
      </Button>
      <IconActions size="md" icon={<Icon name="ellipsis-vertical" size={16} />}>
        <IconActionsItem onSelect={() => setEditing(true)}><Trans>Edit</Trans></IconActionsItem>
        <IconActionsItem disabled={source.token === null} onSelect={() => setPending('revoke')}><Trans>Revoke token</Trans></IconActionsItem>
        <IconActionsItem className="text-feedback-error-primary" onSelect={() => setPending('delete')}><Trans>Delete</Trans></IconActionsItem>
      </IconActions>
      <ExternalConnectorDrawer
        open={editing}
        onClose={() => setEditing(false)}
        edited={{ id: source.id, sourceType: source.sourceType, description: source.description, closesItself: source.closesItself }}
        onAdded={() => undefined}
      />
      <ConfirmDialog
        open={pending === 'rotate'}
        onOpenChange={close}
        onConfirm={() => {
          setPending(null);
          rotate.mutate({ id: source.id });
        }}
        title={<Trans>Rotate the token of {name}?</Trans>}
        description={<Trans>The current token stops working now. The connector is refused until it uses the new one, shown once.</Trans>}
        submitButtonText={t`Rotate token`}
      />
      <ConfirmDialog
        open={pending === 'revoke'}
        onOpenChange={close}
        onConfirm={() => {
          setPending(null);
          revoke.mutate({ id: source.id });
        }}
        title={<Trans>Revoke the token of {name}?</Trans>}
        description={<Trans>Every call is refused until you rotate a new token. The connector and its observations stay.</Trans>}
        submitButtonText={t`Revoke token`}
      />
      <DeleteConfirmDialog
        open={pending === 'delete'}
        onOpenChange={close}
        onConfirm={() => {
          setPending(null);
          remove.mutate({ id: source.id });
        }}
        title={<Trans>Delete {name}?</Trans>}
        description={<Trans>Its token stops working at once. The {observations} observations it sent stay on their findings, still shown as {name}.</Trans>}
        submitButtonText={<Trans>Delete</Trans>}
      />
      {revealed !== null && (
        <TokenRevealDialog
          open
          token={revealed}
          title={<Trans>Token of {name}</Trans>}
          description={<Trans>Copy it now: it will not be shown again. It can only post observations to OpenCRQ.</Trans>}
          onClose={() => {
            setRevealed(null);
            rotate.reset();
          }}
        />
      )}
    </>
  );
};

/** A pushed source read as a connector: what it received, what was not applied, and how it connects. */
export const PushedSourcePage: FunctionComponent<{ sourceType: string }> = ({ sourceType }) => {
  const trpc = useTRPC();
  const { data: source, isLoading } = useQuery(trpc.findingSources.getPushedSource.queryOptions({ sourceType }));
  if (isLoading || source === undefined) {
    return <Loader />;
  }
  if (source === null) {
    return null;
  }
  const description = pushedSourceDescription(source);
  const cards = [
    <ReceivingCard key="receiving" source={source} />,
    <NotAppliedCard key="not-applied" source={source} />,
  ];
  const connection = <ConnectionCard key="connection" source={source} />;
  return (
    <TooltipHintProvider>
      <div className="flex flex-col gap-6">
        <div className="flex items-center justify-between gap-4">
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex size-[60px] shrink-0 items-center justify-center"><PushedSourceMark sourceType={source.sourceType} size={40} /></span>
            <Text as="h1" variant="title-md" className="min-w-0 truncate">{pushedSourceName(source)}</Text>
            <ConnectorStateChip state={source.state} enabled />
          </div>
          {source.pushIdentity === null && (
            <div className="flex shrink-0 items-center gap-2"><ExternalConnectorActions source={source} /></div>
          )}
        </div>
        {description !== '' && <Text variant="content-base" className="text-default-secondary">{description}</Text>}
        {connectionComesFirst(source.state) ? [connection, ...cards] : [...cards, connection]}
      </div>
    </TooltipHintProvider>
  );
};
