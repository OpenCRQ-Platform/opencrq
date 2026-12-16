import type { ObservationAnswer, ObservationMessage, ValidObservationMessage } from './observation-message';
import type { PushedEvidenceInput, PushedEvidenceOutcome } from './types';
import { OBSERVATION_MESSAGE_VERSION } from './observation-message';

/** The `source` an XTM One observation carries: it names no connector of the tenant. */
export const XTM_ONE_SOURCE = 'xtm_one';

/** The key of an XTM One finding: the tool it came from and XTM One's own id. */
export const xtmOneFindingId = (finding: { source: string, externalId: string }) => `${XTM_ONE_SOURCE}:${finding.source}:${finding.externalId}`;

/** One message per pushed finding, in the order pushed. A weakness is named by its `name`, else by its own text. */
export const xtmOnePushMessages = (findings: ReadonlyArray<PushedEvidenceInput>): Array<ObservationMessage> => findings.map((f) => {
  const description = f.description?.trim() || null;
  return {
    version: OBSERVATION_MESSAGE_VERSION,
    id: xtmOneFindingId(f),
    observedAt: f.observedAt,
    status: f.status,
    asset: 'sourceAssetId' in f.asset ? { sourceAssetId: f.asset.sourceAssetId } : { assetId: f.asset.supportingAssetId },
    ...(f.cveId === undefined
      ? { kind: 'misconfiguration' as const, subject: { name: f.name?.trim() || f.weakness?.trim() || null, description, cwe: f.cwes === undefined ? null : [...new Set(f.cwes)] } }
      : { kind: 'vulnerability' as const, subject: { code: f.cveId.trim().toUpperCase(), description, cwe: f.cwes === undefined ? null : [...new Set(f.cwes)] } }),
    subSource: f.source,
    scope: f.source,
    provenance: { link: f.externalReference ?? null },
    severity: { reported: f.severity ?? null },
    versions: {
      installed: f.installedVersion ?? null,
      fixed: f.fixedVersion ?? null,
      fixAvailable: f.fixAvailable ?? null,
      read: f.readsVersion ?? false,
    },
  };
});

/**
 * A `withdrawn` message per withdrawn finding XTM One pushed before, dated when it is received, on the
 * asset and the subject its observation is bound to. A finding never pushed sends nothing.
 */
export const xtmOneWithdrawalMessages = ({ findings, heldById }: {
  findings: ReadonlyArray<{ source: string, externalId: string }>,
  heldById: ReadonlyMap<string, { supportingAssetId: string, cveCode: string | null, misconfigurationDetail: string | null }>,
}): Array<ObservationMessage> => findings.flatMap((f): Array<ObservationMessage> => {
  const id = xtmOneFindingId(f);
  const held = heldById.get(id);
  return held === undefined ? [] : [{
    version: OBSERVATION_MESSAGE_VERSION,
    id,
    status: 'withdrawn',
    asset: { assetId: held.supportingAssetId },
    ...(held.cveCode === null
      ? { kind: 'misconfiguration' as const, subject: { name: held.misconfigurationDetail } }
      : { kind: 'vulnerability' as const, subject: { code: held.cveCode } }),
    subSource: f.source,
  }];
});

/** Why XTM One sent a message, kept on its observation and on the history row a withdrawal writes. */
export const xtmOneReason = (message: Pick<ValidObservationMessage, 'status' | 'subSource'>): string => {
  if (message.status === 'withdrawn') {
    return 'Withdrawn by XTM One';
  }
  return message.status === 'open' ? `Reported by ${message.subSource} through XTM One` : `Reported fixed by ${message.subSource} through XTM One`;
};

export interface PushedEvidenceAnswer {
  source: string,
  externalId: string,
  supportingAssetId: string | null,
  outcome: PushedEvidenceOutcome,
  reason?: string,
}

/** The push's answer per finding, in the order pushed, `acceptedAs` telling what an accepted one did. */
export const xtmOnePushAnswers = (
  findings: ReadonlyArray<PushedEvidenceInput>,
  applied: ReadonlyArray<{ id: string, supportingAssetId: string | null, answer: ObservationAnswer }>,
  acceptedAs: (id: string) => 'updated' | 'matched' | 'created',
): Array<PushedEvidenceAnswer> => applied.map((item, index) => {
  const f = findings[index];
  const base = { source: f.source, externalId: f.externalId, supportingAssetId: item.supportingAssetId };
  if (item.answer.outcome === 'asset_unknown') {
    return { ...base, supportingAssetId: null, outcome: 'asset_unknown' };
  }
  if (item.answer.outcome !== 'accepted') {
    return { ...base, outcome: item.answer.outcome, reason: item.answer.reason };
  }
  return { ...base, outcome: acceptedAs(item.id) };
});

/** The withdrawal's answer per finding, in the order sent: a finding never pushed is ignored as never opened. */
export const xtmOneWithdrawalAnswers = (
  findings: ReadonlyArray<{ source: string, externalId: string }>,
  answerById: ReadonlyMap<string, ObservationAnswer>,
) => findings.map((f) => {
  const answer: ObservationAnswer = answerById.get(xtmOneFindingId(f)) ?? { outcome: 'ignored', reason: 'never_opened' };
  return { source: f.source, externalId: f.externalId, ...answer };
});
