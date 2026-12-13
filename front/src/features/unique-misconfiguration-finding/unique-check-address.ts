import type { MisconfigurationCheck, MisconfigurationKind } from '@app/module/client';
import { checkFindingType } from '../finding-detail/misconfiguration-vocabulary';

interface LocationParts {
  pathname: string,
  searchStr: string,
  hash: string,
}

/**
 * A check's unique finding is addressed under the type its findings are filed under, so an address
 * naming the other type (one bookmarked before expectations had their own) is sent to the right one,
 * keeping the tab, the search and the hash. Null when the address already names it.
 */
export const canonicalCheckTypeHref = (
  location: LocationParts,
  findingType: string,
  check: MisconfigurationCheck,
  kind: MisconfigurationKind,
): string | null => {
  const canonical = checkFindingType(check, kind);
  if (canonical === findingType || (findingType !== 'misconfiguration' && findingType !== 'expectation')) {
    return null;
  }
  const segments = location.pathname.split('/');
  const index = segments.lastIndexOf('findings') + 1;
  if (index === 0 || segments[index] !== findingType) {
    return null;
  }
  segments[index] = canonical;
  return `${segments.join('/')}${location.searchStr}${location.hash === '' ? '' : `#${location.hash}`}`;
};
