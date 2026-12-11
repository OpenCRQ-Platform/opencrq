import type { OpenaevAssetGroup } from './openaev-types';
import type { OpenaevScenario, OpenaevScenarioInject, OpenaevSimulationDetail, OpenaevTag } from './openaev-control-points';
import type { OpenaevExecutionTrace, OpenaevInjectDetail, OpenaevInjectFinding, OpenaevInjectResult, OpenaevInjectStatus } from './openaev-tls-pqc';
import { createOpenaevTransport, OpenaevNotFoundError } from './openaev-api-client';
import { openaevAssetGroupSchema, openaevPageSchema } from './openaev-types';
import { openaevScenarioInjectSchema, openaevScenarioSchema, openaevSimulationDetailSchema, openaevTagSchema } from './openaev-control-points';
import {
  openaevExecutionTraceSchema,
  openaevInjectDetailSchema,
  openaevInjectFindingSchema,
  openaevInjectResultSchema,
  openaevInjectStatusSchema,
  openaevSimulationSchema,
} from './openaev-tls-pqc';

const PAGE_SIZE = 100;

interface Page<T> {
  content: Array<T>,
  last: boolean,
}

/** The OpenAEV calls a `tls-pqc` reading makes, on both sync paths: none of them is a snapshot route. */
export const createOpenaevTlsPqcClient = (baseUrl: string, token: string, signal: AbortSignal) => {
  const { get, post, tenantPath } = createOpenaevTransport(baseUrl, token, signal);

  return {
    searchAtomicTestings: async (tenantId: string, page: number): Promise<Page<OpenaevInjectResult>> => {
      const raw = await post(tenantPath(tenantId, '/atomic-testings/search'), {
        page,
        size: PAGE_SIZE,
        sorts: [{ property: 'inject_updated_at', direction: 'desc' }],
      });
      return openaevPageSchema(openaevInjectResultSchema).parse(raw);
    },

    // The filter engine requires each filter object to carry a unique string `id`.
    searchFinishedSimulations: async (tenantId: string, page: number): Promise<Page<{ exercise_id: string, exercise_updated_at?: string | null }>> => {
      const raw = await post(tenantPath(tenantId, '/exercises/search'), {
        page,
        size: PAGE_SIZE,
        filterGroup: {
          mode: 'and',
          filters: [{ id: '1', key: 'exercise_status', operator: 'eq', mode: 'and', values: ['FINISHED'] }],
        },
        sorts: [{ property: 'exercise_updated_at', direction: 'desc' }],
      });
      return openaevPageSchema(openaevSimulationSchema).parse(raw);
    },

    searchSimulationInjects: async (tenantId: string, simulationId: string, page: number): Promise<Page<OpenaevInjectResult>> => {
      const raw = await post(tenantPath(tenantId, `/exercises/${simulationId}/injects/search`), { page, size: PAGE_SIZE });
      return openaevPageSchema(openaevInjectResultSchema).parse(raw);
    },

    getInject: async (tenantId: string, injectId: string): Promise<OpenaevInjectDetail> => {
      const raw = await get(tenantPath(tenantId, `/injects/${injectId}`));
      return openaevInjectDetailSchema.parse(raw);
    },

    /** `false` on a 404 only, whatever shape the body has. */
    injectExists: async (tenantId: string, injectId: string): Promise<boolean> => {
      try {
        await get(tenantPath(tenantId, `/injects/${injectId}`));
        return true;
      } catch (err) {
        if (err instanceof OpenaevNotFoundError) {
          return false;
        }
        throw err;
      }
    },

    searchInjectFindings: async (tenantId: string, injectId: string, page: number): Promise<Page<OpenaevInjectFinding>> => {
      const raw = await post(tenantPath(tenantId, `/findings/injects/${injectId}/search`), { page, size: PAGE_SIZE });
      return openaevPageSchema(openaevInjectFindingSchema).parse(raw);
    },

    /** The traces one inject left on one asset: those scoped to it, and those of the agents it runs. */
    getAssetExecutionTraces: async (tenantId: string, injectId: string, assetId: string): Promise<Array<OpenaevExecutionTrace>> => {
      const query = new URLSearchParams({ injectId, targetId: assetId, targetType: 'ASSETS' });
      const raw = await get(tenantPath(tenantId, `/injects/execution-traces?${query.toString()}`));
      return openaevExecutionTraceSchema.array().parse(raw);
    },

    /** Every trace of one inject, with the structured output each carries on an OpenAEV that exposes them. */
    getInjectStatusAllTraces: async (tenantId: string, injectId: string): Promise<OpenaevInjectStatus> => {
      const query = new URLSearchParams({ injectId });
      const raw = await get(tenantPath(tenantId, `/injects/status-all-traces?${query.toString()}`));
      return openaevInjectStatusSchema.parse(raw);
    },

    listAssetGroups: async (tenantId: string): Promise<Array<OpenaevAssetGroup>> => {
      const raw = await get(tenantPath(tenantId, '/asset_groups'));
      return openaevAssetGroupSchema.array().parse(raw);
    },

    getSimulation: async (tenantId: string, simulationId: string): Promise<OpenaevSimulationDetail> => {
      const raw = await get(tenantPath(tenantId, `/exercises/${simulationId}`));
      return openaevSimulationDetailSchema.parse(raw);
    },

    getScenario: async (tenantId: string, scenarioId: string): Promise<OpenaevScenario> => {
      const raw = await get(tenantPath(tenantId, `/scenarios/${scenarioId}`));
      return openaevScenarioSchema.parse(raw);
    },

    listScenarioInjects: async (tenantId: string, scenarioId: string): Promise<Array<OpenaevScenarioInject>> => {
      const raw = await get(tenantPath(tenantId, `/scenarios/${scenarioId}/injects/simple`));
      return openaevScenarioInjectSchema.array().parse(raw);
    },

    listTags: async (tenantId: string): Promise<Array<OpenaevTag>> => {
      const raw = await get(tenantPath(tenantId, '/tags'));
      return openaevTagSchema.array().parse(raw);
    },
  };
};

export type OpenaevTlsPqcClient = ReturnType<typeof createOpenaevTlsPqcClient>;
