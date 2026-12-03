import { t } from '@lingui/core/macro';
import type { CategoryView } from './category-view';
import { actorClassLabel } from '../../../../threats/actor-class-label';

export const attackerMixtureView: CategoryView = {
  label: () => t`Attacker mixture`,
  itemName: (item) => {
    if (item.kind === 'actor-class-share') {
      const actorClass = actorClassLabel(item.key);
      return t`Share of ${actorClass}`;
    }
    return item.key === 'admitted-actor-count' ? t`Admitted actors` : item.key;
  },
};
