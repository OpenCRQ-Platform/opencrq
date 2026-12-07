import type { TRPCRouter } from '@app/back/src/types/trpc-router';
import { Button, Chip, Text } from '@filigran/design-system';
import { plural, t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { Link } from '@tanstack/react-router';
import type { inferRouterOutputs } from '@trpc/server';
import type { FunctionComponent, ReactElement } from 'react';
import { Fragment } from 'react';
import type { ColumnDefWithOptionsHeader } from '../../../components/ui/data-table-types';
import { CutText, InfoTooltip, SectionCard, TooltipHintProvider } from '../../../components/shared';
import { DataPageLayout } from '../../../components/ui/data-page-layout';
import { EmptyValue } from '../../../components/ui/empty-value';
import { useCopyToClipboard } from '../../../hooks';
import { formatDate, formatDollar } from '../../../utils';
import { assetNameText } from '../../../utils/asset-name-utils';
import { misconfigurationLabel } from '../../finding-detail/misconfiguration-vocabulary';
import { AleReductionFigure } from '../../risk-scenarios/components/ale-reduction-figure';
import { TLS_PQC_VERDICT_SEVERITY, tlsPqcSourceLabel, tlsPqcVerdictLabel } from '../../supporting-assets/components/tls-pqc-verdict-card';
import { thirdPartyRequestText } from '../third-party-request-text';
import { failingEndpoints, POST_QUANTUM_CHECK } from '../third-parties-utils';

export type ThirdPartyPostQuantum = NonNullable<inferRouterOutputs<TRPCRouter>['crqIndicators']['getThirdPartyPostQuantum']>;
type PostQuantumEndpoint = ThirdPartyPostQuantum['endpoints'][number];
type ScenarioLever = ThirdPartyPostQuantum['scenarios'][number];

/**
 * The endpoint's latest post-quantum TLS verdict; where it comes from, and the failure a later skip
 * leaves standing, in its tooltip.
 */
export const EndpointVerdictCell: FunctionComponent<{ endpoint: PostQuantumEndpoint | undefined }> = ({ endpoint }) => {
  const check = endpoint?.checks.find((entry) => entry.checkName === POST_QUANTUM_CHECK);
  if (check === undefined) {
    return <Chip severity="neutral" label={t({ message: 'Untested', context: 'post-quantum TLS check verdict' })} />;
  }
  const counted = check.verdict === 'skipped' ? check.counted : null;
  const countedLabel = counted === null ? null : tlsPqcVerdictLabel(counted.verdict);
  const countedOn = counted === null ? null : formatDate(counted.checkedAt);
  return (
    <div className="flex items-center gap-1">
      <Chip severity={TLS_PQC_VERDICT_SEVERITY[check.verdict]} label={tlsPqcVerdictLabel(check.verdict)} />
      <InfoTooltip label={t`Where this verdict comes from`}>
        <span>{tlsPqcSourceLabel(check.source)}</span>
        {countedLabel !== null && <span><Trans>Still counted as {countedLabel} ({countedOn})</Trans></span>}
      </InfoTooltip>
    </div>
  );
};

/** The date of the endpoint's latest verdict, opening the OpenAEV test behind it when there is one. */
export const EndpointCheckedOnCell: FunctionComponent<{ endpoint: PostQuantumEndpoint | undefined, testHref: string | null }> = ({ endpoint, testHref }) => {
  const check = endpoint?.checks.find((entry) => entry.checkName === POST_QUANTUM_CHECK);
  if (check === undefined) {
    return <EmptyValue />;
  }
  const checkedOn = formatDate(check.checkedAt);
  if (testHref === null) {
    return <span>{checkedOn}</span>;
  }
  return (
    <a
      href={testHref}
      target="_blank"
      rel="noreferrer noopener"
      title={t`Open the test in OpenAEV`}
      className="text-filigran-brand-primary hover:underline focus-visible:underline"
      onClick={(event) => event.stopPropagation()}
    >
      {checkedOn}
    </a>
  );
};

/** The open misconfigurations on one line, each opening its finding, the whole list in the tooltip. */
export const EndpointMisconfigurationsCell: FunctionComponent<{ endpoint: PostQuantumEndpoint | undefined }> = ({ endpoint }) => {
  if (endpoint === undefined || endpoint.misconfigurations.length === 0) {
    return <EmptyValue />;
  }
  const labels = endpoint.misconfigurations.map((misconfiguration) => misconfigurationLabel(misconfiguration.kind, misconfiguration.port));
  return (
    <CutText value={labels.join(', ')}>
      {endpoint.misconfigurations.map((misconfiguration, index) => (
        <Fragment key={misconfiguration.id}>
          {index > 0 && ', '}
          <Link
            to="/$tenantId/{-$organizationId}/findings/$evidenceId"
            params={(prev) => ({ ...prev, tenantId: prev.tenantId ?? '', evidenceId: misconfiguration.id })}
            className="text-filigran-brand-primary hover:underline focus-visible:underline"
            onClick={(event) => event.stopPropagation()}
          >
            {labels[index]}
          </Link>
        </Fragment>
      ))}
    </CutText>
  );
};

const unpricedReason = (lever: ScenarioLever['lever']): ReactElement | null => {
  switch (lever.state) {
    case 'amount':
      return null;
    case 'zero':
      return <Trans>Fixing this third party's failing endpoints does not lower the simulated annual loss of this scenario.</Trans>;
    case 'none-failing':
      return <Trans>The latest simulation of this scenario counted none of this third party's endpoints failing. Recompute the scenario's control levers to price this request.</Trans>;
    case 'no-ale':
      return <Trans>The control levers were computed while this scenario had no annual loss exposure. Give the scenario a threat event frequency and a loss magnitude, then recompute them.</Trans>;
    case 'not-computed':
      return <Trans>No simulation has priced the control levers of this scenario yet. Run a CRQ simulation.</Trans>;
  }
};

const OLDER_THAN_ALE_HINT = (): string => t`Older than the ALE: priced before the scenario's latest simulation.`;

const LeverCell: FunctionComponent<{ row: ScenarioLever }> = ({ row }) => {
  const { lever, aleMean, olderThanHeadline } = row;
  if (lever.state === 'amount') {
    const endpoints = plural(lever.failingAssets, { one: 'If it fixes its # failing endpoint', other: 'If it fixes its # failing endpoints' });
    return (
      <AleReductionFigure
        mean={lever.mean}
        p10={lever.p10}
        p90={lever.p90}
        baselineAle={aleMean}
        oneLine
        hintExtra={(
          <>
            <span>{endpoints}</span>
            {olderThanHeadline && <span>{OLDER_THAN_ALE_HINT()}</span>}
          </>
        )}
      />
    );
  }
  return (
    <div className="flex items-center gap-1">
      {lever.state === 'zero' ? <span>{formatDollar(0)}</span> : <EmptyValue />}
      <InfoTooltip label={t`Why this gain has no figure`}>{unpricedReason(lever)}</InfoTooltip>
    </div>
  );
};

/**
 * The column widths of Ask the third party. The table is laid out fixed (`DataPageLayout`
 * `fixedColumnWidths`) and the widths add up to the card at a 1080 px screen (796 px), so it never
 * scrolls sideways (Design standards s.3); a cut name or list is shown whole in a tooltip.
 */
const ASK_COLUMN_SIZES = { name: 280, endpoints: 260, gain: 256 } as const;

interface AskTheThirdPartyCardProps {
  readout: ThirdPartyPostQuantum | undefined,
  isLoading: boolean,
}

/**
 * Per harvest now, decrypt later scenario whose data the third party's endpoints carry, what the scenario
 * gains if the third party fixed its failing endpoints, and the request to send it, copied to paste in an email.
 */
export const AskTheThirdPartyCard: FunctionComponent<AskTheThirdPartyCardProps> = ({ readout, isLoading }) => {
  const { copied, copy } = useCopyToClipboard();
  const unnamed = t`Unnamed asset`;
  const endpoints = readout?.endpoints ?? [];
  const endpointById = new Map(endpoints.map((endpoint) => [endpoint.id, endpoint]));
  const failing = failingEndpoints(endpoints, POST_QUANTUM_CHECK);
  const request = thirdPartyRequestText(failing.map(({ endpoint, failedAt }) => ({
    name: endpoint.name,
    derivedName: endpoint.derivedName,
    checkedAt: failedAt,
    misconfigurations: endpoint.misconfigurations,
  })));

  const columns: Array<ColumnDefWithOptionsHeader<ScenarioLever, unknown>> = [
    {
      id: 'name',
      header: t`Risk scenario`,
      size: ASK_COLUMN_SIZES.name,
      cell: ({ row }): ReactElement => (
        <Link
          to="/$tenantId/{-$organizationId}/risk-scenarios/$riskScenarioId"
          params={(prev) => ({ ...prev, tenantId: prev.tenantId ?? '', organizationId: row.original.organizationId, riskScenarioId: row.original.id })}
          className="block min-w-0 text-filigran-brand-primary hover:underline focus-visible:underline"
        >
          <CutText value={row.original.name} />
        </Link>
      ),
    },
    {
      id: 'endpoints',
      header: () => <CutText value={t`Failing endpoints carrying its data`}>{t({ message: 'Failing endpoints', context: 'short column header' })}</CutText>,
      size: ASK_COLUMN_SIZES.endpoints,
      cell: ({ row }): ReactElement => (row.original.failingEndpointIds.length === 0
        ? <EmptyValue />
        : (
          <CutText
            value={row.original.failingEndpointIds
              .map((id) => endpointById.get(id))
              .flatMap((endpoint) => (endpoint === undefined ? [] : [assetNameText(endpoint, unnamed)]))
              .join(', ')}
          />
        )),
    },
    {
      id: 'gain',
      header: t`Gain if the third party fixes them`,
      size: ASK_COLUMN_SIZES.gain,
      cell: ({ row }): ReactElement => <LeverCell row={row.original} />,
    },
  ];

  return (
    <SectionCard
      title={t`Ask the third party`}
      titleVariant="inside"
      titleAdornment={(
        <InfoTooltip label={t`What asking the third party gains`}>
          <Trans>The third party's endpoints are theirs to fix, not yours. Each gain is the annual loss the scenario would lose if the third party fixed every one of its endpoints failing the post-quantum TLS check. The request lists those endpoints and their defects, without any figure of yours, to paste in an email.</Trans>
        </InfoTooltip>
      )}
      headerAction={(
        <Button priority="secondary" size="sm" disabled={failing.length === 0} onClick={() => void copy(request)}>
          {copied ? <Trans>Request copied</Trans> : <Trans>Copy the request</Trans>}
        </Button>
      )}
    >
      <TooltipHintProvider>
        <DataPageLayout
          data={readout?.scenarios ?? []}
          columns={columns}
          isLoading={isLoading}
          storageKey="thirdPartyAskTheThirdParty"
          enableSorting={false}
          hideToolbar
          fixedColumnWidths
          emptyState={(
            <Text variant="content-base" className="text-default-secondary">
              <Trans>None of this third party's endpoints carries the data of an encrypted data exfiltration scenario.</Trans>
            </Text>
          )}
        />
      </TooltipHintProvider>
    </SectionCard>
  );
};
