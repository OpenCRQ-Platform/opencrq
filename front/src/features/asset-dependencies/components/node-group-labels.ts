import { t } from '@lingui/core/macro';
import type { NodeGroup } from '../dependency-graph-utils';
import { getAssetCategoryLabel } from '../../../utils';
import { formatList } from '../../../utils/format-list';
import { getLinkRoleLabel } from '../link-role-labels';

export const nodeGroupLabel = (group: NodeGroup): string => {
  switch (group.by) {
    case 'role': return formatList(group.roles.map(getLinkRoleLabel));
    case 'type': return getAssetCategoryLabel(group.categoryId);
    case 'primary': return t`Primary asset`;
  }
};
