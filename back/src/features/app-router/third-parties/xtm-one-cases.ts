import { newError } from '@app/utils';
import type { XtmOneReaderHeaders } from '../xtm/xtm-providers';
import { errorCategory } from '../../../utils/error-category';
import { createLogger } from '../../../utils/logger';
import { isRecord } from '../xtm/xtm-counterpart-utils';

const { logWarn } = createLogger({ feature: 'third-party-xtm-one-cases' });

export const CTEM_CASES_PATH = '/api/v1/ctem-cases';
/** XTM One's largest page. */
export const CTEM_CASES_PAGE_SIZE = 200;
/** A name holding more cases than these pages is a cut list, said as such. */
const MAX_PAGES = 5;
const CONCURRENCY = 4;
/** Endpoint names asked at most per read, in the third party's endpoint order: a list past it is cut, said as such. */
export const MAX_ASKED_NAMES = 20;
const READ_TIMEOUT_MS = 5_000;

export interface ThirdPartyEndpointNames { id: string, names: Array<string> }

export interface ThirdPartyCtemCase {
  id: string,
  title: string,
  state: string,
  priority: string | null,
  ownerUserId: string | null,
  openedAt: string | null,
  url: string,
  /** The third party's endpoints the case names, in the third party's order. */
  endpointIds: Array<string>,
}

/** `truncated`: some name went unasked, or holds more cases than the pages read. */
export type ThirdPartyCtemCases = { available: true, cases: Array<ThirdPartyCtemCase>, truncated: boolean } | { available: false };

type FetchLike = (input: string, init: RequestInit) => Promise<Response>;

const text = (value: unknown): string | null => (typeof value === 'string' && value !== '' ? value : null);

const validDate = (value: unknown): string | null => {
  const raw = text(value);
  const date = raw === null ? null : new Date(raw);
  return date === null || Number.isNaN(date.getTime()) ? null : date.toISOString();
};

type CaseRow = Omit<ThirdPartyCtemCase, 'url' | 'endpointIds'>;

const toCase = (row: unknown): CaseRow | null => {
  if (!isRecord(row)) {
    return null;
  }
  const id = text(row.id);
  const state = text(row.state);
  if (id === null || state === null) {
    return null;
  }
  return {
    id,
    title: text(row.title) ?? id,
    state,
    priority: text(row.priority),
    ownerUserId: text(row.owner_user_id),
    openedAt: validDate(row.created_at),
  };
};

/**
 * `work` on every item, at most `limit` at once. The first failure fails the whole and aborts the
 * `signal` every call was given, so no lane keeps asking after the answer is lost.
 */
const boundedAll = async <T, R>(
  items: ReadonlyArray<T>,
  limit: number,
  work: (item: T, signal: AbortSignal) => Promise<R>,
): Promise<Array<R>> => {
  const controller = new AbortController();
  const results: Array<R> = [];
  let next = 0;
  const lane = async () => {
    while (next < items.length && !controller.signal.aborted) {
      const index = next++;
      results[index] = await work(items[index], controller.signal);
    }
  };
  try {
    await Promise.all(Array.from({ length: Math.min(limit, items.length) }, lane));
  } catch (err) {
    controller.abort();
    throw err;
  }
  return results;
};

/**
 * Read live, as the reader. XTM One knows no third party, so the cases are the ones naming one of the
 * third party's endpoints by its exact name (XTM One folds case and spaces), one call per name, merged by
 * case id. Any failure, from the reader's headers to one answer, is `available: false`: a partial list
 * would read as every case.
 */
export const readThirdPartyCtemCases = async (
  xtmOneUrl: string | null,
  headers: XtmOneReaderHeaders,
  endpoints: ReadonlyArray<ThirdPartyEndpointNames>,
  fetchImpl: FetchLike = fetch,
): Promise<ThirdPartyCtemCases> => {
  if (!xtmOneUrl) {
    return { available: false };
  }
  const base = xtmOneUrl.replace(/\/+$/, '');
  try {
    const readerHeaders = await headers();
    if (!readerHeaders) {
      return { available: false };
    }
    const readName = async (name: string, aborted: AbortSignal): Promise<{ name: string, rows: Array<CaseRow>, truncated: boolean }> => {
      const rows: Array<CaseRow> = [];
      for (let page = 0; page < MAX_PAGES; page++) {
        const query = new URLSearchParams({ asset: name, limit: String(CTEM_CASES_PAGE_SIZE), offset: String(page * CTEM_CASES_PAGE_SIZE) });
        const res = await fetchImpl(`${base}${CTEM_CASES_PATH}?${query}`, {
          headers: { ...readerHeaders, Accept: 'application/json' },
          signal: AbortSignal.any([aborted, AbortSignal.timeout(READ_TIMEOUT_MS)]),
        });
        if (!res.ok) {
          throw newError('XTM One CTEM cases read failed', { status: res.status });
        }
        const answer: unknown = await res.json();
        if (!isRecord(answer) || !Array.isArray(answer.cases)) {
          throw newError('XTM One CTEM cases read failed', { answer: 'malformed' });
        }
        rows.push(...answer.cases.flatMap((row: unknown) => toCase(row) ?? []));
        if (answer.cases.length < CTEM_CASES_PAGE_SIZE) {
          return { name, rows, truncated: false };
        }
      }
      return { name, rows, truncated: true };
    };
    const allNames = [...new Set(endpoints.flatMap((endpoint) => endpoint.names))];
    const answers = await boundedAll(allNames.slice(0, MAX_ASKED_NAMES), CONCURRENCY, readName);
    const cases = new Map<string, ThirdPartyCtemCase>();
    const naming = new Map<string, Set<string>>();
    for (const { name, rows } of answers) {
      for (const row of rows) {
        cases.set(row.id, { ...row, url: `${base}/ctem/cases/${encodeURIComponent(row.id)}`, endpointIds: [] });
        const names = naming.get(row.id) ?? new Set<string>();
        names.add(name);
        naming.set(row.id, names);
      }
    }
    for (const [id, found] of cases) {
      const names = naming.get(id) ?? new Set<string>();
      found.endpointIds = endpoints.filter((endpoint) => endpoint.names.some((name) => names.has(name))).map((endpoint) => endpoint.id);
    }
    return { available: true, cases: [...cases.values()], truncated: allNames.length > MAX_ASKED_NAMES || answers.some((answer) => answer.truncated) };
  } catch (err) {
    // Never the error's message: it can carry XTM One's output.
    logWarn('XTM One CTEM cases of a third party unreadable', { reason: errorCategory(err) });
    return { available: false };
  }
};
