export type MappingStatus = 'applied' | 'replaced' | 'removed';
export type MappingStatusFilter = 'all' | MappingStatus;

export const MAPPING_STATUS_FILTERS: ReadonlyArray<MappingStatusFilter> = ['all', 'applied', 'replaced', 'removed'];

interface StatusHolder {
  removed: boolean,
  /** A source's value a replace rule keeps out of the mapping. */
  replaced: boolean,
}

/** A person's removal outranks a rule's replacement: restoring it would still leave it replaced. */
export const mappingStatusOf = (value: StatusHolder): MappingStatus => {
  if (value.removed) {
    return 'removed';
  }
  return value.replaced ? 'replaced' : 'applied';
};

export const statusCounts = (values: ReadonlyArray<StatusHolder>): Record<MappingStatusFilter, number> => {
  const counts: Record<MappingStatusFilter, number> = { all: values.length, applied: 0, replaced: 0, removed: 0 };
  for (const value of values) {
    counts[mappingStatusOf(value)] += 1;
  }
  return counts;
};

export const withStatus = <Value extends StatusHolder>(values: ReadonlyArray<Value>, filter: MappingStatusFilter): Array<Value> =>
  values.filter((value) => filter === 'all' || mappingStatusOf(value) === filter);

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

/** The sources whose say a replace rule keeps out, each once, in the order the values name them. */
export const replacedSources = <Source extends string>(
  values: ReadonlyArray<{ replaced: boolean, origins: ReadonlyArray<{ kind: 'rule' | 'source', source: Source | null }> }>,
): Array<Source> => [...new Set(values.filter((value) => value.replaced)
  .flatMap((value) => value.origins.flatMap((origin) => (origin.kind === 'source' && origin.source !== null ? [origin.source] : []))))];
