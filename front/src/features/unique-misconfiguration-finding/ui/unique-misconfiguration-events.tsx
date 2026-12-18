import { useQueries } from '@tanstack/react-query';
import type { FunctionComponent } from 'react';
import { useState } from 'react';
import type { CheckRef } from '../../finding-detail/check-ref';
import { useTRPC } from '../../../lib';
import { FindingMemberEvents, MEMBER_EVENTS_PAGE_SIZE } from '../../finding-detail/ui/finding-member-events';
import { checkRefInput } from '../../finding-detail/check-ref';
import { checkRefFlawKind } from '../../finding-detail/misconfiguration-vocabulary';

interface UniqueMisconfigurationEventsProps {
  checkRef: CheckRef,
  organizationId: string | null,
  /** The connector a sync's change is credited to. */
  connectorName: string,
}

export const UniqueMisconfigurationEvents: FunctionComponent<UniqueMisconfigurationEventsProps> = ({ checkRef, organizationId, connectorName }) => {
  const trpc = useTRPC();
  const [pageCount, setPageCount] = useState(1);
  const pages = useQueries({
    queries: Array.from({ length: pageCount }, (_, index) => trpc.findingScore.listUniqueMisconfigurationEvents.queryOptions({
      ...checkRefInput(checkRef),
      organizationId,
      page: index + 1,
      limit: MEMBER_EVENTS_PAGE_SIZE,
    })),
  });
  return (
    <FindingMemberEvents
      pages={pages}
      onShowOlder={() => setPageCount((count) => count + 1)}
      kind={checkRefFlawKind(checkRef)}
      connectorName={connectorName}
    />
  );
};
