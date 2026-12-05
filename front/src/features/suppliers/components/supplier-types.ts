import type { TRPCRouter } from '@app/back/src/types/trpc-router';
import type { inferRouterOutputs } from '@trpc/server';

type RouterOutputs = inferRouterOutputs<TRPCRouter>;
export type Supplier = NonNullable<RouterOutputs['suppliers']['getSupplier']>;
export type SupplierEndpoint = RouterOutputs['suppliers']['getSupplierEndpoints'][number];
export type SupplierTargetingThreat = RouterOutputs['suppliers']['getSupplierTargetingThreats'][number];
export type SupplierCtemCase = Extract<RouterOutputs['suppliers']['getSupplierCtemCases'], { available: true }>['cases'][number];
export type SupplierReport = Extract<RouterOutputs['suppliers']['getSupplierReports'], { available: true }>['reports'][number];
