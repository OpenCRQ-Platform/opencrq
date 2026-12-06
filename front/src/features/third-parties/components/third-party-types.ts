import type { TRPCRouter } from '@app/back/src/types/trpc-router';
import type { inferRouterOutputs } from '@trpc/server';

type RouterOutputs = inferRouterOutputs<TRPCRouter>;
export type ThirdParty = NonNullable<RouterOutputs['thirdParties']['getThirdParty']>;
export type ThirdPartyEndpoint = RouterOutputs['thirdParties']['getThirdPartyEndpoints'][number];
export type ThirdPartyTargetingThreat = RouterOutputs['thirdParties']['getThirdPartyTargetingThreats'][number];
export type ThirdPartyCtemCase = Extract<RouterOutputs['thirdParties']['getThirdPartyCtemCases'], { available: true }>['cases'][number];
export type ThirdPartyReport = Extract<RouterOutputs['thirdParties']['getThirdPartyReports'], { available: true }>['reports'][number];
