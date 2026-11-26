/** A rectangle given by its centre and its half extents, in graph units. */
export interface QualityBox {
  x: number,
  y: number,
  halfWidth: number,
  halfHeight: number,
}

/** A node as a drawing leaves it: where it stands, its body and the box its name takes, both in absolute graph units. */
export interface QualityNode {
  id: string,
  body: QualityBox,
  label?: QualityBox,
}

export interface QualityLink {
  source: string,
  target: string,
}

export interface LayoutQuality {
  /** Pairs of nodes whose body or name boxes overlap. */
  overlaps: number,
  /** Pairs of links with no node in common whose segments cross. */
  crossings: number,
  /** The box holding every body and name. */
  width: number,
  height: number,
}

const boxesOverlap = (first: QualityBox, second: QualityBox): boolean =>
  Math.abs(first.x - second.x) < first.halfWidth + second.halfWidth && Math.abs(first.y - second.y) < first.halfHeight + second.halfHeight;

const boxesOf = (node: QualityNode): Array<QualityBox> => (node.label === undefined ? [node.body] : [node.body, node.label]);

type Point = { x: number, y: number };

const side = (from: Point, to: Point, point: Point): number => Math.sign((to.x - from.x) * (point.y - from.y) - (to.y - from.y) * (point.x - from.x));

/** Whether two segments cross strictly: a touch at an end, or two collinear segments, is not a crossing. */
const segmentsCross = (a: Point, b: Point, c: Point, d: Point): boolean =>
  side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0;

export const layoutQuality = (nodes: ReadonlyArray<QualityNode>, links: ReadonlyArray<QualityLink>): LayoutQuality => {
  let overlaps = 0;
  for (let first = 0; first < nodes.length; first += 1) {
    const firstBoxes = boxesOf(nodes[first]);
    for (let second = first + 1; second < nodes.length; second += 1) {
      const secondBoxes = boxesOf(nodes[second]);
      if (firstBoxes.some((one) => secondBoxes.some((other) => boxesOverlap(one, other)))) {
        overlaps += 1;
      }
    }
  }
  const centres = new Map(nodes.map((node) => [node.id, { x: node.body.x, y: node.body.y }]));
  const segments = links.flatMap((link) => {
    const from = centres.get(link.source);
    const to = centres.get(link.target);
    return from === undefined || to === undefined || link.source === link.target ? [] : [{ source: link.source, target: link.target, from, to }];
  });
  let crossings = 0;
  for (let first = 0; first < segments.length; first += 1) {
    for (let second = first + 1; second < segments.length; second += 1) {
      const one = segments[first];
      const other = segments[second];
      const shared = one.source === other.source || one.source === other.target || one.target === other.source || one.target === other.target;
      if (!shared && segmentsCross(one.from, one.to, other.from, other.to)) {
        crossings += 1;
      }
    }
  }
  const boxes = nodes.flatMap(boxesOf);
  if (boxes.length === 0) {
    return { overlaps, crossings, width: 0, height: 0 };
  }
  const left = Math.min(...boxes.map((box) => box.x - box.halfWidth));
  const right = Math.max(...boxes.map((box) => box.x + box.halfWidth));
  const top = Math.min(...boxes.map((box) => box.y - box.halfHeight));
  const bottom = Math.max(...boxes.map((box) => box.y + box.halfHeight));
  return { overlaps, crossings, width: right - left, height: bottom - top };
};
