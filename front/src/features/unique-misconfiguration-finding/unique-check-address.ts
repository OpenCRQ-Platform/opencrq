import type { MisconfigurationCheck, MisconfigurationKind } from '@app/module/client';
import { TESTED_MISCONFIGURATION_CHECK } from '@app/module/client';
import { tlsPqcFoldedCheckName } from '../finding-detail/check-ref';

interface LocationParts {
  pathname: string,
  searchStr: string,
  hash: string,
}

const MISCONFIGURATION_TYPE = 'misconfiguration';

const SAVED_TYPES: ReadonlyArray<string> = [MISCONFIGURATION_TYPE, 'compliance_check', 'expectation'];

/**
 * A misconfiguration's unique finding is addressed under `misconfiguration`, a compliance check's under
 * its folded name. A saved address may name another type, or a `tls-pqc` check by its kind: both are
 * sent to the right address, keeping the tab, the search and the hash. Null when the address already is
 * the right one.
 */
export const canonicalCheckHref = (
  location: LocationParts,
  findingType: string,
  check: MisconfigurationCheck,
  kind: MisconfigurationKind,
): string | null => {
  if (!SAVED_TYPES.includes(findingType)) {
    return null;
  }
  const segments = location.pathname.split('/');
  const index = segments.lastIndexOf('findings') + 1;
  if (index === 0 || segments[index] !== findingType) {
    return null;
  }
  const checkName = check === TESTED_MISCONFIGURATION_CHECK ? tlsPqcFoldedCheckName(kind) : null;
  if (checkName !== null) {
    segments.splice(index, 3, 'compliance_check', encodeURIComponent(checkName));
  } else if (findingType !== MISCONFIGURATION_TYPE) {
    segments[index] = MISCONFIGURATION_TYPE;
  } else {
    return null;
  }
  return `${segments.join('/')}${location.searchStr}${location.hash === '' ? '' : `#${location.hash}`}`;
};
