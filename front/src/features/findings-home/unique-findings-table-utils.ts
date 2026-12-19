import type { ExpectationType, FindingDefinitionKind, MisconfigurationCheck, MisconfigurationKind, SeverityBand } from '@app/module/client';
import { roundPercentPoints } from '@app/utils/decimals';
import { daysSince } from '../../utils';
import { formatVulnerabilityToken, vulnerabilityFilterOf } from './vulnerability-filter-utils';

export type UniqueFindingKind = 'cve' | 'technique' | 'misconfiguration';

export interface UniqueFindingTableRow {
  id: string,
  /** The CVE id, the technique's ATT&CK id, or the misconfiguration's kind. */
  name: string,
  /** The CVE title, the technique's name, or the check that found the misconfiguration. */
  detail: string | null,
  kind: UniqueFindingKind,
  type: FindingDefinitionKind,
  expectationType: ExpectationType | null,
  misconfigurationCheck: MisconfigurationCheck | null,
  misconfigurationKind: MisconfigurationKind | null,
  misconfigurationDetail: string | null,
  /** A compliance check's folded name, which its unique finding is addressed by. */
  checkName: string | null,
  /** A compliance check's name as its definition reads it. */
  checkTitle: string | null,
  /** Null on a technique or misconfiguration group, whose findings carry no score, and on a CVE group pending a vector. */
  score: number | null,
  band: SeverityBand | null,
  worstScore: number | null,
  worstBand: SeverityBand | null,
  pendingVector: boolean,
  /** An NVD pass read the CVE and found no usable record: the vector the group waits on will not come from NVD. */
  nvdRecordMissing: boolean,
  affectedAssetCount: number,
  /** Null on a technique or misconfiguration group, which no catalogue lists. */
  knownExploited: boolean | null,
  epssPercent: number | null,
  sources: Array<string>,
  /** An attack group's controls by catalogue id and procedures by name, among its findings; empty on any other group. */
  attackControls: Array<string>,
  attackProcedures: Array<string>,
  ageDays: number | null,
  vulnerabilityToken: string | null,
}

export interface UniqueFindingTableSource {
  key: string,
  type: FindingDefinitionKind,
  cveId: string | null,
  cveTitle: string | null,
  knownExploited: boolean | null,
  epss: number | null,
  mitreTechniqueExternalId: string | null,
  mitreTechniqueName: string | null,
  expectationType: ExpectationType | null,
  misconfigurationCheck: MisconfigurationCheck | null,
  misconfigurationKind: MisconfigurationKind | null,
  misconfigurationDetail: string | null,
  checkName: string | null,
  checkTitle: string | null,
  score: number | null,
  band: SeverityBand | null,
  worstScore: number | null,
  worstBand: SeverityBand | null,
  pendingVector: boolean,
  /** An NVD pass read the CVE and found no usable record: the vector the group waits on will not come from NVD. */
  nvdRecordMissing: boolean,
  affectedAssetCount: number,
  sources: Array<string>,
  /** Absent from the lists that never show an attack's cell. */
  attackControls?: Array<string>,
  attackProcedures?: Array<string>,
  /** Null on a CVE the estate does not carry. */
  firstSeenAt: string | Date | null,
}

const kindOf = (group: UniqueFindingTableSource): UniqueFindingKind => {
  if (group.cveId !== null) {
    return 'cve';
  }
  return group.misconfigurationKind === null && group.checkName === null ? 'technique' : 'misconfiguration';
};

const nameOf = (group: UniqueFindingTableSource, kind: UniqueFindingKind): { name: string, detail: string | null } => {
  switch (kind) {
    case 'cve': return { name: group.cveId ?? '', detail: group.cveTitle };
    case 'technique': return { name: group.mitreTechniqueExternalId ?? '', detail: group.mitreTechniqueName };
    case 'misconfiguration': return { name: group.misconfigurationKind ?? group.checkTitle ?? '', detail: group.misconfigurationCheck };
  }
};

export const toUniqueFindingTableRow = (group: UniqueFindingTableSource, now: Date = new Date()): UniqueFindingTableRow => {
  const filter = vulnerabilityFilterOf(group);
  const kind = kindOf(group);
  return {
    id: group.key,
    ...nameOf(group, kind),
    kind,
    type: group.type,
    expectationType: group.expectationType,
    misconfigurationCheck: group.misconfigurationCheck,
    misconfigurationKind: group.misconfigurationKind,
    misconfigurationDetail: group.misconfigurationDetail,
    checkName: group.checkName,
    checkTitle: group.checkTitle,
    score: group.score,
    band: group.band,
    worstScore: group.worstScore,
    worstBand: group.worstBand,
    pendingVector: group.pendingVector,
    nvdRecordMissing: group.nvdRecordMissing,
    affectedAssetCount: group.affectedAssetCount,
    knownExploited: group.knownExploited,
    epssPercent: group.epss === null ? null : roundPercentPoints(group.epss, 0),
    sources: group.sources,
    attackControls: group.attackControls ?? [],
    attackProcedures: group.attackProcedures ?? [],
    ageDays: daysSince(group.firstSeenAt, now),
    vulnerabilityToken: filter === null ? null : formatVulnerabilityToken(filter),
  };
};
