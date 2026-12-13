import {
  Button,
  Card,
  CardDescription,
  CardHeader,
  CardMetaBar,
  CardOverview,
  CardTitle,
  Icon,
  Text,
  Thumbnail,
} from '@filigran/design-system';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { Link, useNavigate } from '@tanstack/react-router';
import type { FunctionComponent, ReactNode } from 'react';
import { useState } from 'react';
import type { PushCatalogueListEntry, PushedSourceListEntry } from '../connector-list-utils';
import { CARD_CONTENT_FILLS } from '../../../components/ui/card-content-fills';
import { EMPTY_VALUE, formatCompactCount, formatRelativeTime } from '../../../utils';
import { TokenRevealDialog } from '../../service-accounts/components/service-account-tokens';
import { ConnectorStateChip } from './connector-state-chip';
import { ExternalConnectorDrawer } from './external-connector-drawer';
import { PushedSourceMark } from './pushed-source-identity';

const Figure: FunctionComponent<{ label: string, value: string }> = ({ label, value }) => (
  <span className="flex flex-col">
    <Text variant="content-caption" className="text-default-secondary">{label}</Text>
    <Text as="span" variant="content-compact" className="tabular-nums">{value}</Text>
  </span>
);

const PushHead: FunctionComponent<{ sourceType: string | null, title: string, action?: ReactNode }> = ({ sourceType, title, action }) => (
  <CardHeader
    icon={(
      <Thumbnail>
        <span className="flex size-full items-center justify-center">
          <PushedSourceMark sourceType={sourceType ?? ''} size={24} />
        </span>
      </Thumbnail>
    )}
    action={action}
  >
    <CardOverview>{t`Push`}</CardOverview>
    <CardTitle as="h3">{title}</CardTitle>
  </CardHeader>
);

/** A source that never sent a message has no figure to show, which a zero would misstate. */
const pushedFigures = (entry: PushedSourceListEntry) => (entry.state === 'never_received'
  ? { objects: EMPTY_VALUE, lastMessage: EMPTY_VALUE, refused: EMPTY_VALUE }
  : {
    objects: formatCompactCount(entry.objects),
    lastMessage: entry.lastMessageAt === null ? EMPTY_VALUE : formatRelativeTime(entry.lastMessageAt),
    refused: formatCompactCount(entry.refusedInRetention),
  });

export const usePushedSourceLink = () => {
  const navigate = useNavigate();
  return (sourceType: string) => void navigate({ from: '/$tenantId/{-$organizationId}', to: 'integrations/pushed/$sourceType', params: { sourceType } });
};

export const PushedSourceCard: FunctionComponent<{ entry: PushedSourceListEntry }> = ({ entry }) => {
  const open = usePushedSourceLink();
  const figures = pushedFigures(entry);
  return (
    <Card gap={16} className={`h-full ${CARD_CONTENT_FILLS}`} onClick={() => open(entry.sourceType)}>
      <PushHead sourceType={entry.sourceType} title={entry.name} action={<ConnectorStateChip state={entry.state} enabled />} />
      <CardDescription clamp={2}>{entry.shortDescription}</CardDescription>
      <CardMetaBar>
        <span className="flex flex-1 items-center justify-between gap-6">
          <Figure label={t`Objects`} value={figures.objects} />
          <Figure label={t`Last message`} value={figures.lastMessage} />
          <Figure label={t`Refused (7 days)`} value={figures.refused} />
        </span>
      </CardMetaBar>
    </Card>
  );
};

/** A line of the lines view, holding the same figures as the card, one per cell. */
export const PushedSourceRow: FunctionComponent<{ entry: PushedSourceListEntry }> = ({ entry }) => {
  const figures = pushedFigures(entry);
  return (
    <div className="flex items-center gap-2 border-b border-elevation-subtle-soft">
      <Link
        from="/$tenantId/{-$organizationId}"
        to="integrations/pushed/$sourceType"
        params={{ sourceType: entry.sourceType }}
        className="flex min-w-0 flex-1 items-center gap-4 px-2 py-3 no-underline hover:bg-elevation-hover"
      >
        <span className="flex size-8 shrink-0 items-center justify-center"><PushedSourceMark sourceType={entry.sourceType} size={24} /></span>
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="font-content-base-medium text-content-base-medium truncate">{entry.name}</span>
          <span className="font-content-compact text-content-compact truncate text-default-secondary">{entry.shortDescription}</span>
        </span>
        <span className="grid w-[360px] shrink-0 grid-cols-3 gap-6">
          <Figure label={t`Objects`} value={figures.objects} />
          <Figure label={t`Last message`} value={figures.lastMessage} />
          <Figure label={t`Refused (7 days)`} value={figures.refused} />
        </span>
        <span className="flex w-[140px] shrink-0 justify-end"><ConnectorStateChip state={entry.state} enabled /></span>
      </Link>
    </div>
  );
};

/**
 * The drawer that adds an external connector, then its token shown once, then its page: the token is
 * the one thing the connector's page can never show again.
 */
export const AddExternalConnector: FunctionComponent<{ trigger: (open: () => void) => ReactNode }> = ({ trigger }) => {
  const open = usePushedSourceLink();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [added, setAdded] = useState<{ sourceType: string, plainToken: string } | null>(null);
  return (
    <>
      {trigger(() => setDrawerOpen(true))}
      <ExternalConnectorDrawer open={drawerOpen} onClose={() => setDrawerOpen(false)} edited={null} onAdded={setAdded} />
      {added !== null && (
        <AddedTokenDialog
          added={added}
          onClose={() => {
            setAdded(null);
            open(added.sourceType);
          }}
        />
      )}
    </>
  );
};

const AddedTokenDialog: FunctionComponent<{ added: { sourceType: string, plainToken: string }, onClose: () => void }> = ({ added, onClose }) => {
  const { sourceType } = added;
  return (
    <TokenRevealDialog
      open
      token={added.plainToken}
      title={<Trans>Token of {sourceType}</Trans>}
      description={<Trans>Copy it now: it will not be shown again. It can only post observations to OpenCRQ.</Trans>}
      onClose={onClose}
    />
  );
};

const AddButton: FunctionComponent<{ onClick: () => void }> = ({ onClick }) => (
  <Button
    type="button"
    startIcon={<Icon name="plus" size={16} />}
    onClick={(event) => {
      event.stopPropagation();
      onClick();
    }}
  >
    <Trans>Add</Trans>
  </Button>
);

export const PushCatalogueCard: FunctionComponent<{ entry: PushCatalogueListEntry }> = ({ entry }) => (
  <Card gap={16} className={`h-full ${CARD_CONTENT_FILLS}`}>
    <PushHead sourceType={null} title={entry.name} />
    <CardDescription clamp={2}>{entry.shortDescription}</CardDescription>
    <CardMetaBar>
      <Text variant="content-compact" className="flex-1 text-default-secondary">
        {t`Add one for each tool that posts its findings.`}
      </Text>
      <AddExternalConnector trigger={(openDrawer) => <AddButton onClick={openDrawer} />} />
    </CardMetaBar>
  </Card>
);

export const PushCatalogueRow: FunctionComponent<{ entry: PushCatalogueListEntry }> = ({ entry }) => (
  <div className="flex items-center gap-4 border-b border-elevation-subtle-soft px-2 py-3">
    <span className="flex size-8 shrink-0 items-center justify-center"><PushedSourceMark sourceType="" size={24} /></span>
    <span className="flex min-w-0 flex-1 flex-col">
      <span className="font-content-base-medium text-content-base-medium truncate">{entry.name}</span>
      <span className="font-content-compact text-content-compact truncate text-default-secondary">{entry.shortDescription}</span>
    </span>
    <AddExternalConnector trigger={(openDrawer) => <AddButton onClick={openDrawer} />} />
  </div>
);
