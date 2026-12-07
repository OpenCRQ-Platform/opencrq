import { Chip } from '@filigran/design-system';
import type { ExpectationType } from '@app/module/client';
import { useQueries } from '@tanstack/react-query';
import type { FunctionComponent } from 'react';
import { useState } from 'react';
import type { UniqueTechniqueEvent } from '../unique-technique-reading-utils';
import { useTRPC } from '../../../lib';
import { FindingMemberEvents, MEMBER_EVENTS_PAGE_SIZE } from '../../finding-detail/ui/finding-member-events';

interface UniqueTechniqueEventsProps {
  externalId: string,
  expectationType: ExpectationType,
  organizationId: string | null,
  /** The connector a sync's change is credited to. */
  connectorName: string,
}

export const UniqueTechniqueEvents: FunctionComponent<UniqueTechniqueEventsProps> = ({ externalId, expectationType, organizationId, connectorName }) => {
  const trpc = useTRPC();
  const [pageCount, setPageCount] = useState(1);
  const pages = useQueries({
    queries: Array.from({ length: pageCount }, (_, index) => trpc.findingScore.listUniqueTechniqueEvents.queryOptions({
      externalId,
      expectationType,
      organizationId,
      page: index + 1,
      limit: MEMBER_EVENTS_PAGE_SIZE,
    })),
  });
  return (
    <FindingMemberEvents<UniqueTechniqueEvent>
      pages={pages}
      onShowOlder={() => setPageCount((count) => count + 1)}
      kind="technique"
      connectorName={connectorName}
      memberDetail={(event) => (event.securityPlatformType === null ? null : <Chip label={event.securityPlatformType} />)}
    />
  );
};
