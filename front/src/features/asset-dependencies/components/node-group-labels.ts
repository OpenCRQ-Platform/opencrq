import { plural, t } from '@lingui/core/macro';
import type { AssetCategory } from '@app/module/client';
import type { NodeGroup } from '../dependency-graph-utils';
import { graphEntityType } from '../../../components/shared/graph-entity-types';
import { getAssetCategoryLabel } from '../../../utils';

/** The type's name in the plural a count calls for, "118 web applications". */
export const categoryCountLabel = (categoryId: AssetCategory, count: number): string => {
  switch (categoryId) {
    case 'host': return plural(count, { one: '# host', other: '# hosts' });
    case 'cloud_resource': return plural(count, { one: '# cloud resource', other: '# cloud resources' });
    case 'network_device': return plural(count, { one: '# network device', other: '# network devices' });
    case 'iot_ot_device': return plural(count, { one: '# IoT / OT device', other: '# IoT / OT devices' });
    case 'saas_application': return plural(count, { one: '# SaaS application', other: '# SaaS applications' });
    case 'web_application': return plural(count, { one: '# web application', other: '# web applications' });
    case 'container_workload': return plural(count, { one: '# container / workload', other: '# containers / workloads' });
    case 'mobile_device': return plural(count, { one: '# mobile device', other: '# mobile devices' });
    case 'identity': return plural(count, { one: '# identity', other: '# identities' });
    case 'ai_target': return plural(count, { one: '# AI target', other: '# AI targets' });
    case 'source_code': return plural(count, { one: '# source code', other: '# source codes' });
    case 'security_platform': return plural(count, { one: '# security platform', other: '# security platforms' });
    case 'generic_asset': return plural(count, { one: '# generic asset', other: '# generic assets' });
  }
};

export const nodeGroupLabel = (group: NodeGroup): string => {
  switch (group.by) {
    case 'type': return getAssetCategoryLabel(group.categoryId);
    case 'primary': return t`Primary asset`;
    case 'entity': return graphEntityType(group.type)?.label() ?? group.type;
  }
};

/** What a group node is named on the canvas: its count and type, or the rest of a group part of which is drawn. */
export const groupNodeName = (group: NodeGroup, count: number, isRest: boolean): string => {
  if (isRest) {
    return t`+ ${count} more`;
  }
  switch (group.by) {
    case 'type': return categoryCountLabel(group.categoryId, count);
    case 'primary': return plural(count, { one: '# primary asset', other: '# primary assets' });
    case 'entity': return graphEntityType(group.type)?.countLabel(count) ?? String(count);
  }
};
