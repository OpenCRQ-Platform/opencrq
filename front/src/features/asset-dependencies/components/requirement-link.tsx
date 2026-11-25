import { t } from '@lingui/core/macro';
import { Link } from '@tanstack/react-router';
import { ChevronRight } from 'lucide-react';
import type { FunctionComponent } from 'react';
import { useTenant } from '../../../providers/tenant-provider';

export const RequirementLink: FunctionComponent<{ id: string, name: string, organizationId: string, className?: string }> = ({ id, name, organizationId, className }) => {
  const { tenantId } = useTenant();
  return (
    <Link
      to="/$tenantId/{-$organizationId}/requirements/$requirementId"
      params={{ tenantId, organizationId, requirementId: id }}
      className={`min-w-0 break-words font-medium text-primary hover:underline ${className ?? ''}`}
    >
      {name}
    </Link>
  );
};

/** A row that selects the requirement on the canvas opens its page from this icon beside it. */
export const RequirementOpenLink: FunctionComponent<{ id: string, name: string, organizationId: string }> = ({ id, name, organizationId }) => {
  const { tenantId } = useTenant();
  return (
    <Link
      to="/$tenantId/{-$organizationId}/requirements/$requirementId"
      params={{ tenantId, organizationId, requirementId: id }}
      aria-label={t`Open ${name}`}
      className="flex size-7 shrink-0 items-center justify-center rounded-[var(--fds-radius-sm)] text-default-secondary hover:bg-hover"
    >
      <ChevronRight className="size-4" aria-hidden />
    </Link>
  );
};
