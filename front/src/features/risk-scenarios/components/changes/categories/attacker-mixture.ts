import { t } from '@lingui/core/macro';
import type { CategoryView } from './category-view';
import { actorClassLabel } from '../../../../threats/actor-class-label';

const itemName: CategoryView['itemName'] = (item) => {
  if (item.kind === 'actor-class-share') {
    const actorClass = actorClassLabel(item.key);
    return t`Share of ${actorClass}`;
  }
  switch (item.key) {
    case 'admitted-actor-count':
      return t`Admitted actors`;
    case 'threat-repertoire':
      return t`Actor repertoires`;
    default:
      return item.key;
  }
};

export const attackerMixtureView: CategoryView = {
  label: () => t`Attacker mixture`,
  itemName,
  sentence: (event) => (event.sentence.key === 'threat-repertoire-changed'
    ? t`The techniques, CVEs or weights of the admitted actors changed`
    : itemName(event.item)),
};
