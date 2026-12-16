import { Button, Icon, Text } from '@filigran/design-system';
import { THREAT_ENTITY_TYPES } from '@app/module/client';
import type { ThreatEntityType } from '@app/module/client';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import type { FunctionComponent, ReactElement } from 'react';
import { useState } from 'react';
import type { ColumnDefWithOptionsHeader } from '../../../components/ui/data-table-types';
import type { ReaderAccessIssue } from '../../xtm/use-reader-access';
import type { ThirdParty, ThirdPartyReport, ThirdPartyTargetingThreat } from './third-party-types';
import { CutText, SectionCard, TooltipHintProvider } from '../../../components/shared';
import { DataPageLayout } from '../../../components/ui/data-page-layout';
import { EmptyValue } from '../../../components/ui/empty-value';
import { GapIcon } from '../../../components/ui/gap-icon';
import { useOpenCtiBaseUrl } from '../../../hooks';
import { useTRPC } from '../../../lib';
import { formatDate } from '../../../utils';
import { SourceLink } from '../../integrations/components/source-link';
import { buildOpenCtiObjectLink } from '../../supporting-assets/connectors-utils';
import { HiddenThreatsHint } from '../../threats/components/hidden-threats-notice';
import { threatEntityTypeLabel } from '../../threats/components/threat-type-badge';
import { ThirdPartyFormDrawer } from './third-party-form-drawer';

const OPENCTI = 'opencti';

type ThreatRow = ThirdPartyTargetingThreat & { id: string };
type ReportRow = ThirdPartyReport & { id: string };

const isThreatEntityType = (type: string): type is ThreatEntityType => (THREAT_ENTITY_TYPES as ReadonlyArray<string>).includes(type);

const threatTypeLabel = (type: string | null): string | null => {
  if (type === null) {
    return null;
  }
  if (isThreatEntityType(type)) {
    return threatEntityTypeLabel(type);
  }
  return type === 'malware' ? t`Malware` : type;
};

/**
 * The two tables are laid out fixed (`DataPageLayout` `fixedColumnWidths`), their widths adding up
 * to the card at a 1080 px screen (796 px), so they never scroll sideways (Design standards s.3).
 */
const THREAT_COLUMN_SIZES = { threat: 220, type: 130, startAt: 120, author: 186, source: 140 } as const;
const REPORT_COLUMN_SIZES = { title: 236, publishedAt: 134, author: 136, citedThreats: 150, source: 140 } as const;

const NameCell: FunctionComponent<{ value: string | null }> = ({ value }) => (value === null ? <EmptyValue /> : <CutText value={value} />);

const DateCell: FunctionComponent<{ at: string | null }> = ({ at }) => (at === null ? <EmptyValue /> : <>{formatDate(at)}</>);

const OrganizationCard: FunctionComponent<{ thirdParty: ThirdParty, stixId: string, openctiUrl: string | null }> = ({ thirdParty, stixId, openctiUrl }) => {
  const href = buildOpenCtiObjectLink(openctiUrl, stixId);
  return (
    <SectionCard title={t`Threat intelligence organization`} titleVariant="inside">
      <div className="flex items-center gap-6">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <Text variant="content-base-medium">{thirdParty.organizationName ?? <EmptyValue />}</Text>
          <Text variant="content-compact" className="truncate font-mono text-default-secondary">{stixId}</Text>
        </div>
        {href !== null && (
          <Button priority="secondary" asChild>
            <a href={href} target="_blank" rel="noreferrer noopener">
              <Trans>Open in OpenCTI</Trans>
              <Icon name="external-link" size={16} />
            </a>
          </Button>
        )}
      </div>
    </SectionCard>
  );
};

const UnmatchedCard: FunctionComponent<{ thirdParty: ThirdParty }> = ({ thirdParty }) => {
  const [isEditOpen, setEditOpen] = useState(false);
  return (
    <SectionCard title={t`Threat intelligence organization`} titleVariant="inside">
      <div className="flex items-center gap-6">
        <Text variant="content-base" className="flex-1 text-default-secondary">
          <Trans>This third party is matched to no organization of the threat intelligence. Edit it and pick its organization in Threat intelligence organization to see the threats that target it and the reports that name it.</Trans>
        </Text>
        <Button priority="secondary" onClick={() => setEditOpen(true)}><Trans>Match an organization</Trans></Button>
      </div>
      <ThirdPartyFormDrawer open={isEditOpen} onClose={() => setEditOpen(false)} thirdParty={thirdParty} />
    </SectionCard>
  );
};

const TargetingThreatsCard: FunctionComponent<{ thirdPartyId: string, openctiUrl: string | null }> = ({ thirdPartyId, openctiUrl }) => {
  const trpc = useTRPC();
  const navigate = useNavigate();
  const { data, isLoading } = useQuery(trpc.thirdParties.getThirdPartyTargetingThreats.queryOptions({ thirdPartyId }));
  const columns: Array<ColumnDefWithOptionsHeader<ThreatRow, unknown>> = [
    {
      id: 'threat',
      accessorFn: (row) => row.threatName ?? undefined,
      sortUndefined: 'last',
      header: t`Threat`,
      size: THREAT_COLUMN_SIZES.threat,
      cell: ({ row }): ReactElement => <NameCell value={row.original.threatName} />,
    },
    {
      id: 'type',
      accessorFn: (row) => threatTypeLabel(row.threatType) ?? undefined,
      sortUndefined: 'last',
      header: t`Type`,
      size: THREAT_COLUMN_SIZES.type,
      cell: ({ row }): ReactElement => <NameCell value={threatTypeLabel(row.original.threatType)} />,
    },
    {
      id: 'startAt',
      accessorFn: (row) => row.startAt ?? undefined,
      sortUndefined: 'last',
      header: t`Since`,
      size: THREAT_COLUMN_SIZES.startAt,
      cell: ({ row }): ReactElement => <DateCell at={row.original.startAt} />,
    },
    {
      id: 'author',
      accessorFn: (row) => row.authorName ?? undefined,
      sortUndefined: 'last',
      header: t`Author`,
      size: THREAT_COLUMN_SIZES.author,
      cell: ({ row }): ReactElement => <NameCell value={row.original.authorName} />,
    },
    {
      id: 'source',
      header: t`Source`,
      size: THREAT_COLUMN_SIZES.source,
      enableSorting: false,
      cell: ({ row }): ReactElement => (
        <SourceLink source={OPENCTI} href={buildOpenCtiObjectLink(openctiUrl, row.original.relationshipStixId)} label={t`Relationship`} />
      ),
    },
  ];

  return (
    <SectionCard title={t`Threats that target it`} titleVariant="inside" titleAdornment={<HiddenThreatsHint />}>
      <TooltipHintProvider>
        <DataPageLayout
          data={(data ?? []).map((threat) => ({ ...threat, id: threat.relationshipStixId }))}
          columns={columns}
          isLoading={isLoading}
          storageKey="thirdPartyTargetingThreats"
          initialSorting={[{ id: 'startAt', desc: true }]}
          hidePagination
          fixedColumnWidths
          onClickRow={({ original: { threatId } }) => {
            if (threatId !== null) {
              void navigate({ to: '/$tenantId/{-$organizationId}/threat-center/threats/$threatId', params: (prev) => ({ ...prev, tenantId: prev.tenantId ?? '', threatId }) });
            }
          }}
          emptyState={(
            <Text variant="content-base" className="text-default-secondary">
              <Trans>The threat intelligence names no threat that targets this organization.</Trans>
            </Text>
          )}
        />
      </TooltipHintProvider>
    </SectionCard>
  );
};

/** Why OpenCTI's reports are unknown, worded for the one who can act: time for an outage, an administrator for a refusal. */
const reportsUnavailableText = (issue: ReaderAccessIssue): string => {
  switch (issue) {
    case 'not_linked':
      return t`OpenCTI is not linked to this platform's XTM One, so OpenCRQ cannot read the reports that name this organization as you. Ask an administrator to link OpenCTI to XTM One.`;
    case 'no_account':
      return t`OpenCTI did not recognise you, so the reports that name this organization cannot be read: either it has no account for your email, or it does not trust this platform's XTM One. Ask an OpenCTI administrator to create an account with the same email, or to make OpenCTI trust XTM One.`;
    case 'platform_refused':
      return t`This platform's registration with XTM One is refused, so OpenCRQ cannot read the reports that name this organization as you. Ask an administrator to check this platform's registration with XTM One.`;
    case 'unavailable':
      return t`OpenCTI could not be read, so the reports that name this organization are unknown. Try again later.`;
  }
};

const ReportsUnavailable: FunctionComponent<{ issue: ReaderAccessIssue }> = ({ issue }) => (
  <div className="flex items-center gap-3 py-2">
    <GapIcon name={issue === 'unavailable' ? 'server-off' : 'shield-x'} size={20} className="shrink-0 text-default-secondary" />
    <Text variant="content-base" className="text-default-secondary">{reportsUnavailableText(issue)}</Text>
  </div>
);

const TruncatedReportsNotice: FunctionComponent<{ count: number }> = ({ count }) => (
  <Text variant="content-compact" className="text-default-secondary">
    <Trans>OpenCTI holds more reports that name this organization: these are the {count} latest published. Open the organization in OpenCTI to see them all.</Trans>
  </Text>
);

const ReportsCard: FunctionComponent<{ thirdPartyId: string, openctiUrl: string | null }> = ({ thirdPartyId, openctiUrl }) => {
  const trpc = useTRPC();
  const { data, isLoading, isError } = useQuery(trpc.thirdParties.getThirdPartyReports.queryOptions({ thirdPartyId }));
  const columns: Array<ColumnDefWithOptionsHeader<ReportRow, unknown>> = [
    {
      id: 'title',
      accessorKey: 'title',
      header: t`Report`,
      size: REPORT_COLUMN_SIZES.title,
      cell: ({ row }): ReactElement => <CutText value={row.original.title} />,
    },
    {
      id: 'publishedAt',
      accessorFn: (row) => row.publishedAt ?? undefined,
      sortUndefined: 'last',
      header: t`Published on`,
      size: REPORT_COLUMN_SIZES.publishedAt,
      cell: ({ row }): ReactElement => <DateCell at={row.original.publishedAt} />,
    },
    {
      id: 'author',
      accessorFn: (row) => row.authorName ?? undefined,
      sortUndefined: 'last',
      header: t`Author`,
      size: REPORT_COLUMN_SIZES.author,
      cell: ({ row }): ReactElement => <NameCell value={row.original.authorName} />,
    },
    {
      id: 'citedThreats',
      header: t`Cited threats`,
      size: REPORT_COLUMN_SIZES.citedThreats,
      enableSorting: false,
      cell: ({ row }): ReactElement => (
        <NameCell value={row.original.citedThreats.length === 0 ? null : row.original.citedThreats.map((threat) => threat.name).join(', ')} />
      ),
    },
    {
      id: 'source',
      header: t`Source`,
      size: REPORT_COLUMN_SIZES.source,
      enableSorting: false,
      cell: ({ row }): ReactElement => <SourceLink source={OPENCTI} href={buildOpenCtiObjectLink(openctiUrl, row.original.stixId)} label={t`Report`} />,
    },
  ];

  return (
    <SectionCard title={t`Reports that name it`} titleVariant="inside">
      {isError || data?.available === false
        ? <ReportsUnavailable issue={data?.available === false ? data.issue : 'unavailable'} />
        : (
          <>
            {data?.truncated === true && <TruncatedReportsNotice count={data.reports.length} />}
            <TooltipHintProvider>
              <DataPageLayout
                data={(data?.reports ?? []).map((report) => ({ ...report, id: report.stixId }))}
                columns={columns}
                isLoading={isLoading}
                storageKey="thirdPartyReports"
                initialSorting={[{ id: 'publishedAt', desc: true }]}
                hidePagination
                fixedColumnWidths
                emptyState={(
                  <Text variant="content-base" className="text-default-secondary">
                    <Trans>No report you may read in OpenCTI names this organization.</Trans>
                  </Text>
                )}
              />
            </TooltipHintProvider>
          </>
        )}
    </SectionCard>
  );
};

export const ThirdPartyThreatIntelligenceTab: FunctionComponent<{ thirdParty: ThirdParty }> = ({ thirdParty }) => {
  const openctiUrl = useOpenCtiBaseUrl();
  const stixId = thirdParty.openctiOrganizationStixId;
  if (stixId === null) {
    return <UnmatchedCard thirdParty={thirdParty} />;
  }
  return (
    <div className="flex flex-col gap-6">
      <OrganizationCard thirdParty={thirdParty} stixId={stixId} openctiUrl={openctiUrl} />
      <TargetingThreatsCard thirdPartyId={thirdParty.id} openctiUrl={openctiUrl} />
      <ReportsCard thirdPartyId={thirdParty.id} openctiUrl={openctiUrl} />
    </div>
  );
};
