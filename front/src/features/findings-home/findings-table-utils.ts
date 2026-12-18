import type { AssetCategory, DismissalType, EvidenceHistoryOrigin, EvidenceState, ExpectationFunction, ExpectationType, FindingDefinitionKind, FindingListState, MisconfigurationCheck, MisconfigurationKind, SeverityBand, StaleTest } from '@app/module/client';
import { daysSince, getExpectationTypeLabel } from '../../utils';

/** `StaleTest` as the wire carries it, its date serialised. */
export type FindingStaleTest = Omit<StaleTest, 'since'> & { since: string | Date };

export interface FindingMisconfiguration {
  /** Null on a compliance check, which no check and kind name. */
  check: MisconfigurationCheck | null,
  kind: MisconfigurationKind | null,
  /** A compliance check's name as its definition reads it. */
  title: string | null,
  /** The defect in the check's own words, where its kind alone does not name it (an OpenAEV weakness). */
  detail: string | null,
  /** Whether an enabled rule counts the kind against a control: otherwise the finding has no effect on the engine. */
  counted: boolean,
  /** The check's own line, set on a line the connector does not recognise alone. */
  line: string | null,
}

/** An attack's cell, as its definition holds it: each level below the control set only under the one above it. */
export interface FindingAttackCell {
  /** The control's catalogue id, null on an attack naming none the catalogue holds. */
  control: string | null,
  function: ExpectationFunction | null,
  technique: string | null,
  procedure: string | null,
}

export interface FindingTableRow {
  id: string,
  name: string,
  detail: string | null,
  kind: FindingDefinitionKind,
  /** Set on a misconfiguration alone, whose name and detail the table words from it. */
  misconfiguration: FindingMisconfiguration | null,
  /** Set on an attack simulation alone. */
  attack: FindingAttackCell | null,
  currentState: EvidenceState,
  listState: FindingListState,
  /** How many times a source reported it exposed again after closing it. */
  reappearanceCount: number,
  /** Of the latest history row, which words a dismissed state. */
  stateOrigin: EvidenceHistoryOrigin | null,
  dismissalType: DismissalType | null,
  /** Null on a CVE finding until its first scoring pass or while pending a vector, and always on a technique finding. */
  score: number | null,
  band: SeverityBand | null,
  pendingVector: boolean,
  /** An NVD pass read the CVE and found no usable record: the vector the finding waits on will not come from NVD. */
  nvdRecordMissing: boolean,
  assetName: string | null,
  assetDerivedName: string | null,
  assetCategoryId: AssetCategory | null,
  sources: Array<string>,
  lastEvaluatedAt: string | Date | null,
  staleTest: FindingStaleTest | null,
  ageDays: number | null,
}

export interface FindingTableSource {
  evidenceId: string,
  type: FindingDefinitionKind,
  cveId: string | null,
  cveTitle: string | null,
  mitreTechniqueExternalId: string | null,
  mitreTechniqueName: string | null,
  expectationType: ExpectationType | null,
  misconfigurationCheck: MisconfigurationCheck | null,
  misconfigurationKind: MisconfigurationKind | null,
  misconfigurationDetail?: string | null,
  checkTitle?: string | null,
  misconfigurationCounted: boolean | null,
  misconfigurationLine: string | null,
  attackControl: string | null,
  attackFunction: ExpectationFunction | null,
  attackTechnique: string | null,
  attackProcedure: string | null,
  currentState: EvidenceState,
  listState: FindingListState,
  reappearanceCount: number,
  stateOrigin: EvidenceHistoryOrigin | null,
  dismissalType: DismissalType | null,
  score: number | null,
  band: SeverityBand | null,
  pendingVector: boolean,
  /** An NVD pass read the CVE and found no usable record: the vector the finding waits on will not come from NVD. */
  nvdRecordMissing: boolean,
  assetName: string | null,
  assetDerivedName: string | null,
  assetCategoryId: AssetCategory | null,
  sources: Array<string>,
  lastEvaluatedAt: string | Date | null,
  staleTest: FindingStaleTest | null,
  firstSeenAt: string | Date | null,
}

export type FindingSortKey = 'score' | 'name' | 'kind' | 'currentState' | 'assetName' | 'assetCategoryId' | 'lastEvaluatedAt' | 'firstSeenAt';

/** A column absent from here must declare `enableSorting: false`, or it offers an ordering the server cannot answer. */
const SORT_BY_COLUMN: Record<string, { sortBy: FindingSortKey, reversed?: true } | undefined> = {
  score: { sortBy: 'score' },
  name: { sortBy: 'name' },
  kind: { sortBy: 'kind' },
  currentState: { sortBy: 'currentState' },
  assetName: { sortBy: 'assetName' },
  assetCategoryId: { sortBy: 'assetCategoryId' },
  lastEvaluatedAt: { sortBy: 'lastEvaluatedAt' },
  // The earlier the first sighting, the greater the age.
  ageDays: { sortBy: 'firstSeenAt', reversed: true },
};

/** The server ordering a findings table sort asks for: the highest score first when it names no sortable column. */
export const toFindingSort = (sort: { id: string, desc: boolean } | undefined): { sortBy: FindingSortKey, sortDesc: boolean } => {
  const column = sort === undefined ? undefined : SORT_BY_COLUMN[sort.id];
  if (sort === undefined || column === undefined) {
    return { sortBy: 'score', sortDesc: true };
  }
  return { sortBy: column.sortBy, sortDesc: column.reversed ? !sort.desc : sort.desc };
};

const findingDetail = (finding: FindingTableSource): string | null => {
  if (finding.cveId !== null) {
    return finding.cveTitle;
  }
  if (finding.expectationType === null) {
    return finding.mitreTechniqueName;
  }
  return [finding.mitreTechniqueName, getExpectationTypeLabel(finding.expectationType)].filter((part) => part !== null).join(', ');
};

const misconfigurationOf = (finding: FindingTableSource): FindingMisconfiguration | null =>
  (finding.misconfigurationKind === null && (finding.checkTitle ?? null) === null
    ? null
    : {
      check: finding.misconfigurationCheck,
      kind: finding.misconfigurationKind,
      title: finding.checkTitle ?? null,
      detail: finding.misconfigurationDetail ?? null,
      counted: finding.misconfigurationCounted ?? false,
      line: finding.misconfigurationLine,
    });

export const toFindingTableRow = (finding: FindingTableSource, now: Date = new Date()): FindingTableRow => ({
  id: finding.evidenceId,
  name: finding.cveId ?? finding.mitreTechniqueExternalId ?? finding.misconfigurationCheck ?? finding.checkTitle ?? '',
  detail: findingDetail(finding),
  kind: finding.type,
  misconfiguration: misconfigurationOf(finding),
  attack: finding.type === 'attack_simulation'
    ? { control: finding.attackControl, function: finding.attackFunction, technique: finding.attackTechnique, procedure: finding.attackProcedure }
    : null,
  currentState: finding.currentState,
  listState: finding.listState,
  reappearanceCount: finding.reappearanceCount,
  stateOrigin: finding.stateOrigin,
  dismissalType: finding.dismissalType,
  score: finding.score,
  band: finding.band,
  pendingVector: finding.pendingVector,
  nvdRecordMissing: finding.nvdRecordMissing,
  assetName: finding.assetName,
  assetDerivedName: finding.assetDerivedName,
  assetCategoryId: finding.assetCategoryId,
  sources: finding.sources,
  lastEvaluatedAt: finding.lastEvaluatedAt,
  staleTest: finding.staleTest,
  ageDays: daysSince(finding.firstSeenAt, now),
});
