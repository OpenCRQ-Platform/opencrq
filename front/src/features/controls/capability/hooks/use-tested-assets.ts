import type { CapabilityFunction, TestedAssetSortKey } from '@app/module/client';
import { TESTED_ASSET_SORT_KEYS } from '@app/module/client';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useParams } from '@tanstack/react-router';
import { useState } from 'react';
import { usePersistedPageSize, usePersistedSorting } from '../../../../hooks';
import { useTRPC } from '../../../../lib';

export const TESTED_ASSETS_TABLE_ID = 'capability-tested-assets';
export const TESTED_ASSETS_PAGE_LIMIT = 10;
export const TESTED_ASSETS_DEFAULT_SORTING = [{ id: 'tests', desc: true }];

const isSortKey = (id: string): id is TestedAssetSortKey => (TESTED_ASSET_SORT_KEYS as ReadonlyArray<string>).includes(id);

/**
 * One page of the hosts a control's tests of one function reached, read only once the function can
 * be measured. The function's figures read the same answer's total.
 */
export const useTestedAssets = (capabilityId: string, capabilityFunction: CapabilityFunction, enabled: boolean) => {
  const trpc = useTRPC();
  const { organizationId } = useParams({ strict: false });
  const { pageSize } = usePersistedPageSize(`${TESTED_ASSETS_TABLE_ID}-${capabilityFunction}`, TESTED_ASSETS_PAGE_LIMIT);
  const { sorting } = usePersistedSorting(`${TESTED_ASSETS_TABLE_ID}-${capabilityFunction}`, TESTED_ASSETS_DEFAULT_SORTING);
  const [pageIndex, setPageIndex] = useState(0);
  const [activeSort] = sorting;
  const query = useQuery(trpc.controlValidation.listControlTestedAssets.queryOptions(
    {
      capabilityId,
      organizationId,
      function: capabilityFunction,
      page: pageIndex + 1,
      limit: pageSize,
      sortBy: activeSort !== undefined && isSortKey(activeSort.id) ? activeSort.id : undefined,
      sortDesc: activeSort?.desc ?? true,
    },
    { enabled, placeholderData: keepPreviousData },
  ));
  return { ...query, pageIndex, setPageIndex };
};

export type TestedAssetsQuery = ReturnType<typeof useTestedAssets>;
