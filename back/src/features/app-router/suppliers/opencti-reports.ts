import { newError } from '@app/utils';
import type { ProductConnection, ReaderAuthorization } from '../xtm/xtm-providers';
import { errorCategory } from '../../../utils/error-category';
import { createLogger } from '../../../utils/logger';
import { isRecord } from '../xtm/xtm-counterpart-utils';

const { logWarn } = createLogger({ feature: 'supplier-opencti-reports' });

export const SUPPLIER_REPORTS_LIMIT = 100;
const CITED_THREATS_LIMIT = 50;
const READ_TIMEOUT_MS = 5_000;
const THREAT_TYPES = ['Intrusion-Set', 'Threat-Actor', 'Malware', 'Campaign'];

/**
 * `stixCoreObject` resolves a STIX id to the object, and its `reports` are the ones whose objects
 * contain it, both read with the reader's own OpenCTI rights: an organization the reader may not
 * see answers `null`, which names no report.
 */
const REPORTS_QUERY = `
  query SupplierReports($id: String!, $first: Int, $threatTypes: [String], $threatsFirst: Int) {
    stixCoreObject(id: $id) {
      reports(first: $first) {
        edges { node {
          standard_id
          name
          published
          createdBy { name }
          objects(types: $threatTypes, first: $threatsFirst) {
            edges { node { ... on StixCoreObject { standard_id representative { main } } } }
          }
        } }
      }
    }
  }
`;

export interface SupplierReport {
  stixId: string,
  title: string,
  publishedAt: string | null,
  authorName: string | null,
  citedThreats: Array<{ stixId: string, name: string }>,
}

export type SupplierReports = { available: true, reports: Array<SupplierReport> } | { available: false };

type FetchLike = (input: string, init: RequestInit) => Promise<Response>;

const text = (value: unknown): string | null => (typeof value === 'string' && value !== '' ? value : null);

const edgeNodes = (connection: unknown): Array<Record<string, unknown>> => (
  isRecord(connection) && Array.isArray(connection.edges)
    ? connection.edges.flatMap((edge: unknown) => (isRecord(edge) && isRecord(edge.node) ? [edge.node] : []))
    : []
);

const validDate = (value: unknown): string | null => {
  const raw = text(value);
  const date = raw === null ? null : new Date(raw);
  return date === null || Number.isNaN(date.getTime()) ? null : date.toISOString();
};

const toReport = (node: Record<string, unknown>): SupplierReport | null => {
  const stixId = text(node.standard_id);
  if (stixId === null) {
    return null;
  }
  const threats = new Map<string, string>();
  for (const threat of edgeNodes(node.objects)) {
    const threatStixId = text(threat.standard_id);
    const name = isRecord(threat.representative) ? text(threat.representative.main) : null;
    if (threatStixId !== null && name !== null) {
      threats.set(threatStixId, name);
    }
  }
  return {
    stixId,
    title: text(node.name) ?? stixId,
    publishedAt: validDate(node.published),
    authorName: isRecord(node.createdBy) ? text(node.createdBy.name) : null,
    citedThreats: [...threats].map(([threatStixId, name]) => ({ stixId: threatStixId, name })),
  };
};

/** GraphQL refuses with a 200 whose `errors` say so: an unreadable source, never an empty one. */
const reportsOf = (answer: unknown): Array<SupplierReport> => {
  const refused = isRecord(answer) && Array.isArray(answer.errors) && answer.errors.length > 0;
  if (refused || !isRecord(answer) || !isRecord(answer.data)) {
    throw newError('OpenCTI reports read failed', { answer: 'malformed' });
  }
  const organization = answer.data.stixCoreObject;
  if (organization === null) {
    return [];
  }
  if (!isRecord(organization)) {
    throw newError('OpenCTI reports read failed', { answer: 'malformed' });
  }
  return edgeNodes(organization.reports)
    .flatMap((node) => toReport(node) ?? [])
    .sort((a, b) => (b.publishedAt ?? '').localeCompare(a.publishedAt ?? '') || a.stixId.localeCompare(b.stixId));
};

/**
 * Read live, as the reader: the mirror keeps a report only while it cites a threat, and trims its
 * refs to threats. Any failure, from the reader's token to the answer, is `available: false`.
 */
export const readSupplierReports = async (
  connection: ProductConnection | undefined,
  authorization: ReaderAuthorization,
  organizationStixId: string,
  fetchImpl: FetchLike = fetch,
): Promise<SupplierReports> => {
  if (!connection?.url) {
    return { available: false };
  }
  try {
    const bearer = await authorization('opencti', connection);
    if (!bearer) {
      return { available: false };
    }
    const res = await fetchImpl(`${connection.url.replace(/\/+$/, '')}/graphql`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${bearer}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        query: REPORTS_QUERY,
        variables: { id: organizationStixId, first: SUPPLIER_REPORTS_LIMIT, threatTypes: THREAT_TYPES, threatsFirst: CITED_THREATS_LIMIT },
      }),
      signal: AbortSignal.timeout(READ_TIMEOUT_MS),
    });
    if (!res.ok) {
      logWarn('OpenCTI reports of a supplier unreadable', { status: res.status });
      return { available: false };
    }
    return { available: true, reports: reportsOf(await res.json()) };
  } catch (err) {
    // Never the error's message: it can carry OpenCTI's output.
    logWarn('OpenCTI reports of a supplier unreadable', { reason: errorCategory(err) });
    return { available: false };
  }
};
