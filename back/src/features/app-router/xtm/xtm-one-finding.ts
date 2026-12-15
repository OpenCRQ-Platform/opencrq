import type { XtmOneReaderHeaders } from './xtm-providers';
import { errorCategory } from '../../../utils/error-category';
import { createLogger } from '../../../utils/logger';
import { isRecord } from './xtm-counterpart-utils';

const { logWarn } = createLogger({ feature: 'xtm-one-finding' });

const READ_TIMEOUT_MS = 5_000;
/** XTM One's read of one finding (xtm-one #5596): its row and every case its signals joined. */
export const XTM_ONE_FINDING_PATH = '/api/v1/exposure-findings';

/** `xtm_one:<source>:<XTM One finding id>`, the key a pushed finding's source carries (opencrq #713). */
const PUSHED_KEY = /^xtm_one:.+:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;

export interface XtmOneFindingCase { id: string, title: string, state: string, url: string }

export interface XtmOneFindingLinks {
  /** The finding's page in XTM One. */
  findingUrl: string,
  /** The XTM One cases the finding joined, most recently updated first; empty when none or unreadable. */
  cases: Array<XtmOneFindingCase>,
}

type FetchLike = (input: string, init: RequestInit) => Promise<Response>;

/** The XTM One finding id of the first source XTM One pushed, `null` when no source came from XTM One. */
export const xtmOneFindingIdOf = (sourceFindingIds: ReadonlyArray<string | null>): string | null => {
  for (const key of sourceFindingIds) {
    const match = key === null ? null : PUSHED_KEY.exec(key);
    if (match) {
      return match[1].toLowerCase();
    }
  }
  return null;
};

const text = (value: unknown): string | null => (typeof value === 'string' && value !== '' ? value : null);

/**
 * The pivots of a finding XTM One pushed: its XTM One page, built from the configured XTM One URL, and
 * the XTM One cases it joined, read live as the reader (XTM One shows each person what they may read).
 * The finding link never depends on the read: an XTM One that cannot answer leaves the cases empty.
 */
export const readXtmOneFindingLinks = async (
  xtmOneUrl: string | null,
  headers: XtmOneReaderHeaders,
  sourceFindingIds: ReadonlyArray<string | null>,
  fetchImpl: FetchLike = fetch,
): Promise<XtmOneFindingLinks | null> => {
  const findingId = xtmOneFindingIdOf(sourceFindingIds);
  if (!xtmOneUrl || findingId === null) {
    return null;
  }
  const base = xtmOneUrl.replace(/\/+$/, '');
  const links: XtmOneFindingLinks = { findingUrl: `${base}/ctem/findings/${findingId}`, cases: [] };
  try {
    const readerHeaders = await headers();
    if (!readerHeaders) {
      return links;
    }
    const res = await fetchImpl(`${base}${XTM_ONE_FINDING_PATH}/${findingId}`, {
      headers: { ...readerHeaders, Accept: 'application/json' },
      signal: AbortSignal.timeout(READ_TIMEOUT_MS),
    });
    if (!res.ok) {
      return links;
    }
    const answer: unknown = await res.json();
    const cases = isRecord(answer) && Array.isArray(answer.cases) ? answer.cases : [];
    links.cases = cases.flatMap((row: unknown) => {
      if (!isRecord(row)) {
        return [];
      }
      const id = text(row.id);
      if (id === null) {
        return [];
      }
      return [{ id, title: text(row.title) ?? id, state: text(row.state) ?? 'open', url: `${base}/ctem/cases/${encodeURIComponent(id)}` }];
    });
    return links;
  } catch (err) {
    // Never the error's message: it can carry XTM One's output.
    logWarn('XTM One finding cases unreadable', { reason: errorCategory(err) });
    return links;
  }
};
