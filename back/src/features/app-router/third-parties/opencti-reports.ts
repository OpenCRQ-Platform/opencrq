import { newError } from '@app/utils';
import type { ProductConnection, ReaderAuthorization } from '../xtm/xtm-providers';
import { errorCategory } from '../../../utils/error-category';
import { createLogger } from '../../../utils/logger';
import { isRecord } from '../xtm/xtm-counterpart-utils';

const { logWarn } = createLogger({ feature: 'third-party-opencti-reports' });

export const THIRD_PARTY_REPORTS_LIMIT = 100;
const CITED_THREATS_LIMIT = 50;
const READ_TIMEOUT_MS = 5_000;
const THREAT_TYPES = ['Intrusion-Set', 'Threat-Actor', 'Malware', 'Campaign'];

/** OpenCTI's `objects` filter matches an internal id only, so the STIX id is resolved first. */
const ORGANIZATION_QUERY = 'query ThirdPartyOrganization($id: String!) { stixCoreObject(id: $id) { id } }';

const REPORTS_QUERY = `
  query ThirdPartyReports($filters: FilterGroup, $first: Int, $threatTypes: [String], $threatsFirst: Int) {
    reports(filters: $filters, first: $first, orderBy: published, orderMode: desc) {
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
`;

export interface ThirdPartyReport {
  stixId: string,
  title: string,
  publishedAt: string | null,
  authorName: string | null,
  citedThreats: Array<{ stixId: string, name: string }>,
}

/** `truncated`: OpenCTI holds more than the `THIRD_PARTY_REPORTS_LIMIT` latest published, which are the ones listed. */
export type ThirdPartyReports = { available: true, reports: Array<ThirdPartyReport>, truncated: boolean } | { available: false };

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

const toReport = (node: Record<string, unknown>): ThirdPartyReport | null => {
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

const malformed = () => newError('OpenCTI reports read failed', { answer: 'malformed' });

/** GraphQL refuses with a 200 whose `errors` say so: an unreadable source, never an empty one. */
const dataOf = (answer: unknown): Record<string, unknown> => {
  const refused = isRecord(answer) && Array.isArray(answer.errors) && answer.errors.length > 0;
  if (refused || !isRecord(answer) || !isRecord(answer.data)) {
    throw malformed();
  }
  return answer.data;
};

/**
 * Read live, as the reader, newest published first: the mirror keeps a report only while it cites a
 * threat, and trims its refs to threats. An organization the reader may not see names no report. Any
 * failure, from the reader's token to the answer, is `available: false`.
 */
export const readThirdPartyReports = async (
  connection: ProductConnection | undefined,
  authorization: ReaderAuthorization,
  organizationStixId: string,
  fetchImpl: FetchLike = fetch,
): Promise<ThirdPartyReports> => {
  if (!connection?.url) {
    return { available: false };
  }
  const graphqlUrl = `${connection.url.replace(/\/+$/, '')}/graphql`;
  try {
    const bearer = await authorization('opencti', connection);
    if (!bearer) {
      return { available: false };
    }
    const ask = async (query: string, variables: Record<string, unknown>): Promise<Record<string, unknown> | number> => {
      const res = await fetchImpl(graphqlUrl, {
        method: 'POST',
        headers: { Authorization: `Bearer ${bearer}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ query, variables }),
        signal: AbortSignal.timeout(READ_TIMEOUT_MS),
      });
      return res.ok ? dataOf(await res.json()) : res.status;
    };
    const organization = await ask(ORGANIZATION_QUERY, { id: organizationStixId });
    if (typeof organization === 'number') {
      logWarn('OpenCTI reports of a third party unreadable', { status: organization });
      return { available: false };
    }
    if (organization.stixCoreObject === null) {
      return { available: true, reports: [], truncated: false };
    }
    const internalId = isRecord(organization.stixCoreObject) ? text(organization.stixCoreObject.id) : null;
    if (internalId === null) {
      throw malformed();
    }
    const answer = await ask(REPORTS_QUERY, {
      filters: { mode: 'and', filterGroups: [], filters: [{ key: ['objects'], values: [internalId], operator: 'eq', mode: 'or' }] },
      first: THIRD_PARTY_REPORTS_LIMIT + 1,
      threatTypes: THREAT_TYPES,
      threatsFirst: CITED_THREATS_LIMIT,
    });
    if (typeof answer === 'number') {
      logWarn('OpenCTI reports of a third party unreadable', { status: answer });
      return { available: false };
    }
    if (!isRecord(answer.reports)) {
      throw malformed();
    }
    const reports = edgeNodes(answer.reports).flatMap((node) => toReport(node) ?? []);
    return { available: true, reports: reports.slice(0, THIRD_PARTY_REPORTS_LIMIT), truncated: reports.length > THIRD_PARTY_REPORTS_LIMIT };
  } catch (err) {
    // Never the error's message: it can carry OpenCTI's output.
    logWarn('OpenCTI reports of a third party unreadable', { reason: errorCategory(err) });
    return { available: false };
  }
};
