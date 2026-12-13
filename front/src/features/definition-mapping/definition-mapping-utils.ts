export type MappingStatusFilter = 'all' | 'applied' | 'removed';

export const MAPPING_STATUS_FILTERS: ReadonlyArray<MappingStatusFilter> = ['all', 'applied', 'removed'];

export const statusCounts = (values: ReadonlyArray<{ removed: boolean }>): Record<MappingStatusFilter, number> => {
  const removed = values.filter((value) => value.removed).length;
  return { all: values.length, applied: values.length - removed, removed };
};

export const withStatus = <Value extends { removed: boolean }>(values: ReadonlyArray<Value>, filter: MappingStatusFilter): Array<Value> =>
  values.filter((value) => filter === 'all' || value.removed === (filter === 'removed'));

/** The techniques removing a control or layer takes along: those opened through it that are still applied. */
export const techniquesThrough = (
  techniques: ReadonlyArray<{ definitionId: string, capabilityId: string, removed: boolean }>,
  control: { definitionId: string, capabilityId: string },
): number => techniques.filter((technique) => technique.definitionId === control.definitionId
  && technique.capabilityId === control.capabilityId && !technique.removed).length;

export const reachPercent = (reach: number): number => Math.round(reach * 100);

/** The rule a value's menu opens: the first rule among its origins, none when only sources assert it. */
export const ruleOf = (origins: ReadonlyArray<{ kind: 'rule' | 'source', ruleId: string | null }>): string | null =>
  origins.find((origin) => origin.kind === 'rule')?.ruleId ?? null;
