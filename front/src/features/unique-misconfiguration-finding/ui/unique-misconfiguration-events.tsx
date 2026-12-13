import type { MisconfigurationCheck, MisconfigurationKind } from '@app/module/client';
import { useQueries } from '@tanstack/react-query';
import type { FunctionComponent } from 'react';
import { useState } from 'react';
import type { UniqueMisconfigurationEvent } from '../unique-misconfiguration-finding-utils';
import { useTRPC } from '../../../lib';
import { FindingMemberEvents, MEMBER_EVENTS_PAGE_SIZE } from '../../finding-detail/ui/finding-member-events';
import { misconfigurationFlawKind } from '../../finding-detail/misconfiguration-vocabulary';

interface UniqueMisconfigurationEventsProps {
  check: MisconfigurationCheck,
  kind: MisconfigurationKind,
  detail: string | null,
  organizationId: string | null,
  /** The connector a sync's change is credited to. */
  connectorName: string,
}

export const UniqueMisconfigurationEvents: FunctionComponent<UniqueMisconfigurationEventsProps> = ({ check, kind, detail, organizationId, connectorName }) => {
  const trpc = useTRPC();
  const [pageCount, setPageCount] = useState(1);
  const pages = useQueries({
    queries: Array.from({ length: pageCount }, (_, index) => trpc.findingScore.listUniqueMisconfigurationEvents.queryOptions({
      check,
      kind,
      detail,
      organizationId,
      page: index + 1,
      limit: MEMBER_EVENTS_PAGE_SIZE,
    })),
  });
  return (
    <FindingMemberEvents<UniqueMisconfigurationEvent>
      pages={pages}
      onShowOlder={() => setPageCount((count) => count + 1)}
      kind={misconfigurationFlawKind(check, kind)}
      connectorName={connectorName}
      memberDetail={(event) => (event.port === null ? null : <span className="font-mono">{`:${event.port}`}</span>)}
    />
  );
};
