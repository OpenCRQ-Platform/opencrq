import { z } from 'zod';

/** A node of a graph endpoint's answer, `GraphPayloadNode` of `@app/module`, its type fixed. */
export const graphNodeSchema = <TType extends string, TData extends z.ZodType>(type: TType, data: TData) => z.object({
  id: z.string(),
  type: z.literal(type),
  data,
});

/** A link of a graph endpoint's answer, `GraphPayloadLink` of `@app/module`, its type fixed. */
export const graphLinkSchema = <TType extends string>(type: TType) => z.object({
  id: z.string(),
  type: z.literal(type),
  source: z.string(),
  target: z.string(),
  derived: z.boolean(),
});
