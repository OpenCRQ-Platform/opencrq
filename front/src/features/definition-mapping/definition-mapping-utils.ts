/** Which values a mapping's tables show: every value, those applied, or those the tenant removed. */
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

/** A reach in percent, whole. */
export const reachPercent = (reach: number): number => Math.round(reach * 100);
