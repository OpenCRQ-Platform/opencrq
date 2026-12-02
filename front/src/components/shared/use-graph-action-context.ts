import { useNavigate, useRouter } from '@tanstack/react-router';
import type { GraphActionContext } from './graph-node-actions';
import { useOptionalTenant } from '../../providers/tenant-provider';

export interface GraphActionPlace {
  surface: string,
  organizationId?: string,
  currentId?: string,
}

export const useGraphActionContext = ({ surface, organizationId, currentId }: GraphActionPlace): GraphActionContext => {
  const navigate = useNavigate();
  const router = useRouter();
  const tenantId = useOptionalTenant()?.tenantId ?? '';
  return {
    surface,
    tenantId,
    organizationId,
    currentId,
    openRoute: (route, inNewTab) => {
      if (inNewTab) {
        window.open(router.buildLocation(route).href, '_blank', 'noopener,noreferrer');
      } else {
        void navigate(route);
      }
    },
  };
};
