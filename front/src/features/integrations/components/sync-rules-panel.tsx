import { Button, Text } from '@filigran/design-system';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import type { ConnectorSource } from '@app/module/client';
import type { FunctionComponent } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { ConnectorSyncRuleEvent } from '../connector-detail-types';
import type { ColumnDefWithOptionsHeader } from '../../../components/ui/data-table-types';
import { AuditLogTable, CutText, InfoField, SectionCard, TooltipHintProvider } from '../../../components/shared';
import { ActorName } from '../../../components/shared/actor-name';
import { useHasManageSecurity } from '../../../hooks';
import { useTRPC } from '../../../lib';
import { formatDateTime } from '../../../utils';
import { resolveActor } from '../../../utils/actor-utils';
import { syncFindingTypeLabel, syncRuleSummary } from '../sync-rule-vocabulary';
import { SyncRulesDrawer } from './sync-rules-drawer';

/** Wide enough for an author and a full date, so the change itself gets the rest of the row. */
const AUTHOR_WIDTH = 150;
const DATE_WIDTH = 190;

const EventAuthor: FunctionComponent<{ event: ConnectorSyncRuleEvent }> = ({ event }) => {
  const actor = resolveActor(
    event.userName,
    event.serviceAccountId === null ? null : { id: event.serviceAccountId, name: event.serviceAccountName },
  );
  if (actor === null) {
    return <CutText value={t`Unknown user`} />;
  }
  const name = actor.kind === 'user' ? actor.label : actor.name ?? t`Service account`;
  return <CutText value={name}><ActorName actor={actor} className="max-w-full [&>a]:truncate" /></CutText>;
};

const SyncRuleChanges: FunctionComponent<{ source: ConnectorSource }> = ({ source }) => {
  const trpc = useTRPC();
  const { data: events } = useQuery(trpc.connectors.getSyncRulesHistory.queryOptions({ source }));
  if (events === undefined || events.length === 0) {
    return null;
  }
  const columns: Array<ColumnDefWithOptionsHeader<ConnectorSyncRuleEvent, unknown>> = [
    {
      id: 'change',
      size: -1,
      cell: ({ row }) => {
        const { findingType, before, after } = row.original;
        const from = syncRuleSummary(before);
        const to = syncRuleSummary(after);
        return (
          <div className="flex flex-col gap-1 py-3">
            <Text as="span" variant="content-base-bold"><CutText value={syncFindingTypeLabel(findingType)} /></Text>
            <Text as="span" variant="content-compact" className="text-default-secondary">
              <CutText value={t`${from} → ${to}`}><Trans>{from} → <strong>{to}</strong></Trans></CutText>
            </Text>
          </div>
        );
      },
    },
    {
      id: 'author',
      size: AUTHOR_WIDTH,
      cell: ({ row }) => <Text as="span" variant="content-compact"><EventAuthor event={row.original} /></Text>,
    },
    {
      id: 'createdAt',
      size: DATE_WIDTH,
      cell: ({ row }) => (
        <Text variant="content-compact" className="whitespace-nowrap text-right text-default-secondary">{formatDateTime(row.original.createdAt)}</Text>
      ),
    },
  ];
  return (
    <TooltipHintProvider>
      <AuditLogTable data={events} columns={columns} title={<Trans>Synchronization rule changes</Trans>} fixedColumnWidths />
    </TooltipHintProvider>
  );
};

/** What the connector synchronizes of each type of finding, and who changed it. */
export const SyncRulesPanel: FunctionComponent<{ source: ConnectorSource }> = ({ source }) => {
  const trpc = useTRPC();
  const hasManageSecurity = useHasManageSecurity();
  const { data: rules } = useQuery(trpc.connectors.getSyncRules.queryOptions({ source }));
  if (rules === undefined || rules.length === 0) {
    return null;
  }
  return (
    <>
      <SectionCard
        title={<Trans>Synchronization rules</Trans>}
        contentClassName="grid grid-cols-2"
        headerAction={hasManageSecurity && (
          <SyncRulesDrawer
            source={source}
            rules={rules}
            trigger={<Button priority="secondary" size="sm"><Trans>Edit rules</Trans></Button>}
          />
        )}
      >
        {rules.map((rule) => <InfoField key={rule.findingType} title={syncFindingTypeLabel(rule.findingType)} value={syncRuleSummary(rule)} />)}
      </SectionCard>
      <SyncRuleChanges source={source} />
    </>
  );
};
