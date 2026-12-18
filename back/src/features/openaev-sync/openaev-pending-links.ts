import type { OpenaevObject } from '@app/utils';
import { openaevLink } from '@app/utils';

const PAGE_SIZE = 1_000;

/** The ids an observation held from before its message carried a link keeps to build it from. */
export interface PendingLinkRow {
  assetEvidenceSourceId: string,
  openaevTenantId: string | null,
  injectId: string | null,
  simulationId: string | null,
  findingId: string | null,
  findingsTab: boolean,
}

export interface PendingLinksServices {
  openaevConnector: {
    findPendingLinks: (input: { connectorId: string, limit: number }) => Promise<Array<PendingLinkRow>>,
    clearPendingLinks: (input: { connectorId: string, assetEvidenceSourceIds: Array<string> }) => Promise<void>,
  },
  supportingAssets: {
    fillObservationLinks: (input: { connectorId: string, links: Array<{ id: string, link: string }> }) => Promise<void>,
  },
}

const objectOf = (row: PendingLinkRow): OpenaevObject | null => {
  if (row.injectId !== null) {
    return { kind: 'inject', injectId: row.injectId, simulationId: row.simulationId, findingsTab: row.findingsTab };
  }
  if (row.simulationId !== null) {
    return { kind: 'simulation', simulationId: row.simulationId };
  }
  return row.findingId === null ? null : { kind: 'finding', findingId: row.findingId };
};

/** The links one page of pending rows yields: the inject, else the simulation, else the finding. A row naming none yields none. */
export const linksOfPendingRows = (browserUrl: string, rows: ReadonlyArray<PendingLinkRow>): Array<{ id: string, link: string }> =>
  rows.flatMap((row) => {
    const object = objectOf(row);
    const link = object === null ? null : openaevLink(browserUrl, row.openaevTenantId, object);
    return link === null ? [] : [{ id: row.assetEvidenceSourceId, link }];
  });

/**
 * Writes the links of the observations held from before their message carried one, a page at a time,
 * and clears each page, a row that yields no link included. Nothing is read while the browser URL of
 * OpenAEV is unknown, so the rows wait for a run that knows it.
 */
export const drainPendingLinks = async (svc: PendingLinksServices, connectorId: string, browserUrl: string | null): Promise<number> => {
  if (browserUrl === null) {
    return 0;
  }
  let drained = 0;
  for (;;) {
    const rows = await svc.openaevConnector.findPendingLinks({ connectorId, limit: PAGE_SIZE });
    if (rows.length === 0) {
      return drained;
    }
    const links = linksOfPendingRows(browserUrl, rows);
    if (links.length > 0) {
      await svc.supportingAssets.fillObservationLinks({ connectorId, links });
    }
    await svc.openaevConnector.clearPendingLinks({ connectorId, assetEvidenceSourceIds: rows.map((row) => row.assetEvidenceSourceId) });
    drained += rows.length;
  }
};
