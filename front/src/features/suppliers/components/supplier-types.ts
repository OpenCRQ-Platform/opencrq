import type { TRPCRouter } from '@app/back/src/types/trpc-router';
import type { inferRouterOutputs } from '@trpc/server';

type RouterOutputs = inferRouterOutputs<TRPCRouter>;
export type Supplier = NonNullable<RouterOutputs['suppliers']['getSupplier']>;
export type SupplierEndpoint = RouterOutputs['suppliers']['getSupplierEndpoints'][number];
