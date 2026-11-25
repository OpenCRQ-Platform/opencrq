import type { NodeGroup } from '../dependency-graph-utils';
import { getAssetCategoryLabel } from '../../../utils';
import { formatList } from '../../../utils/format-list';
import { getLinkRoleLabel } from '../link-role-labels';

export const nodeGroupLabel = (group: NodeGroup): string =>
  (group.by === 'role' ? formatList(group.roles.map(getLinkRoleLabel)) : getAssetCategoryLabel(group.categoryId));
