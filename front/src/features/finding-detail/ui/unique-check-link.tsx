import { Link } from '@tanstack/react-router';
import type { MouseEventHandler, ReactElement, ReactNode } from 'react';
import type { MisconfigurationAssetStateFilter } from '../../unique-misconfiguration-finding/unique-misconfiguration-finding-list-search';
import type { CheckRef } from '../check-ref';
import { isCheckNameRef } from '../check-ref';

interface UniqueCheckLinkOptions {
  page?: 'overview' | 'assets',
  /** Narrows the assets page. */
  assetsSearch?: { state?: MisconfigurationAssetStateFilter, protectedBy?: string },
  className?: string,
  label?: string,
  onClick?: MouseEventHandler<HTMLAnchorElement>,
}

/**
 * The unique finding page of a check: by its name for a compliance check, by its check, kind and wording
 * for a misconfiguration. A function and not a component so that `asChild` parents slot into the link itself.
 */
export const uniqueCheckLink = (checkRef: CheckRef, { page = 'overview', assetsSearch, className, label, onClick }: UniqueCheckLinkOptions = {}, children?: ReactNode): ReactElement => (isCheckNameRef(checkRef)
  ? (
    <Link
      to={page === 'assets' ? '/$tenantId/{-$organizationId}/findings/compliance_check/$checkName/assets' : '/$tenantId/{-$organizationId}/findings/compliance_check/$checkName/overview'}
      params={(prev) => ({ ...prev, tenantId: prev.tenantId ?? '', checkName: checkRef.checkName })}
      search={page === 'assets' ? assetsSearch : undefined}
      className={className}
      aria-label={label}
      onClick={onClick}
    >
      {children}
    </Link>
  )
  : (
    <Link
      to={page === 'assets' ? '/$tenantId/{-$organizationId}/findings/$findingType/$check/$kind/assets' : '/$tenantId/{-$organizationId}/findings/$findingType/$check/$kind/overview'}
      params={(prev) => ({ ...prev, tenantId: prev.tenantId ?? '', findingType: 'misconfiguration', check: checkRef.check, kind: checkRef.kind })}
      search={{ detail: checkRef.detail ?? undefined, ...(page === 'assets' ? assetsSearch : undefined) }}
      className={className}
      aria-label={label}
      onClick={onClick}
    >
      {children}
    </Link>
  )
);
