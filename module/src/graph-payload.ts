/**
 * What a graph endpoint answers: nodes and links the front-end registries resolve by their `type`,
 * with no adapter between the two.
 */
export interface GraphPayloadNode<TType extends string = string, TData = unknown> {
  id: string,
  type: TType,
  data: TData,
}

export interface GraphPayloadLink<TType extends string = string> {
  id: string,
  type: TType,
  source: string,
  target: string,
  /** Computed by the endpoint rather than stored: no row records the link itself. */
  derived: boolean,
}

export interface GraphPayload<TNode extends GraphPayloadNode = GraphPayloadNode, TLink extends GraphPayloadLink = GraphPayloadLink> {
  nodes: Array<TNode>,
  links: Array<TLink>,
}
