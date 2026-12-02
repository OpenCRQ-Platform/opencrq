import { useQueries } from '@tanstack/react-query';
import { useMemo } from 'react';
import type { SecurityNeedLevel } from '@app/module/client';
import { SECURITY_NEED_LEVELS } from '@app/module/client';
import { useTRPC } from '../../../lib';
import { overallSecurityNeed } from '../../primary-assets/primary-asset-fields-utils';

const ENTRY_SEPARATOR = '|';
const LEVEL_SEPARATOR = '=';

const levelsOf = (key: string): Map<string, SecurityNeedLevel | null> => new Map(key === ''
  ? []
  : key.split(ENTRY_SEPARATOR).map((entry) => {
    const [id = '', level] = entry.split(LEVEL_SEPARATOR);
    return [id, SECURITY_NEED_LEVELS.find((candidate) => candidate === level) ?? null];
  }));

/**
 * The overall level of each primary asset a graph draws, which no dependency graph payload carries:
 * read from each asset's own record, `null` until it arrives or while none of its needs is set.
 */
export const usePrimaryAssetLevels = (ids: ReadonlyArray<string>): ReadonlyMap<string, SecurityNeedLevel | null> => {
  const trpc = useTRPC();
  const results = useQueries({ queries: ids.map((id) => trpc.primaryAssets.getPrimaryAsset.queryOptions({ id })) });
  const key = ids.map((id, index) => {
    const asset = results[index]?.data;
    const level = asset === null || asset === undefined ? null : overallSecurityNeed(asset);
    return `${id}${LEVEL_SEPARATOR}${level ?? ''}`;
  }).join(ENTRY_SEPARATOR);
  // eslint-disable-next-line no-restricted-syntax -- the levels feed a model a simulation owns, which a new map would rebuild.
  return useMemo(() => levelsOf(key), [key]);
};
