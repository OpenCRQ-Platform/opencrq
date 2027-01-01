/**
 * Whether a connector still stands behind the verdict its provenance row carries, whichever it is:
 * comparing its sync clock to the mark left by the run that walked that asset under that scope
 * turns silence into an answer, without any arbitrary window. A withdrawn source stands behind nothing.
 */
export const isSourceStillReporting = (source: {
  connectorId: string | null,
  /** An XTM One push stands until XTM One withdraws it (opencrq #713). */
  origin?: 'connector' | 'xtm_one',
  /** When XTM One withdrew its push, or a synchronization rule left a connector's report out. */
  withdrawnAt?: Date | null,
  sourceReportedAt: Date,
  enumerationReportedAt: Date | null,
}): boolean => {
  if (source.withdrawnAt != null) {
    return false;
  }
  if (source.origin === 'xtm_one') {
    return true;
  }
  // No connector left to ever refresh the row, so its verdict would outlive every sync.
  if (source.connectorId === null) {
    return false;
  }
  // Nothing ever walked this asset under this scope, so nothing can be read into the silence.
  if (source.enumerationReportedAt === null) {
    return true;
  }
  return source.sourceReportedAt.getTime() >= source.enumerationReportedAt.getTime();
};

/**
 * When a source last said where it stands: the observation it carries, or the later run over its
 * asset that left it out. A source with no observation time is dated by the sync that sent it,
 * as the history dates the same observation.
 */
export const sourceVerdictAt = (source: {
  sourceReportedAt: Date,
  evaluatedAt: Date | null,
  enumerationReportedAt: Date | null,
  /** A withdrawal is the source's last word, like the run that leaves a connector's source out. */
  withdrawnAt?: Date | null,
}): Date => {
  const observedAt = source.evaluatedAt ?? source.sourceReportedAt;
  if (source.withdrawnAt != null && source.withdrawnAt.getTime() > observedAt.getTime()) {
    return source.withdrawnAt;
  }
  const retiredAt = source.enumerationReportedAt !== null && source.sourceReportedAt.getTime() < source.enumerationReportedAt.getTime()
    ? source.enumerationReportedAt
    : null;
  return retiredAt !== null && retiredAt.getTime() > observedAt.getTime() ? retiredAt : observedAt;
};
