export interface RadialPlacement {
  x: number,
  y: number,
  /** Radians, clockwise from the right, which is where the node's name runs. */
  angle: number,
  ring: number,
}

export interface RadialLayout {
  placements: Map<string, RadialPlacement>,
  /** The radius of each ring, the centre's 0 first. */
  radii: Array<number>,
}

/** A node placed under its parent, `ring` rings out from the centre. A centre sits on ring 0. */
export interface RadialEntry {
  id: string,
  parentId: string,
  ring: number,
}

/** What a centre's node and the name under it cover about its point, in graph units. */
export interface SourceBox {
  halfWidth: number,
  above: number,
  below: number,
}

const SOURCE_MARGIN = 16;

/** Names are culled where they overlap, so the room a node takes follows its size, not its name's width. */
const RING_GAP_RADII = 4.5;
const ARC_DIAMETERS = 2.5;
/** Graph units kept between two names side by side on a ring of centres. */
const NAME_MARGIN = 16;

export interface RadialSpacing {
  ringGap: number,
  minArc: number,
  maxRingGap: number,
}

/** The spacing of the rings for nodes of `nodeRadius`: 4.5 radii between rings, 2.5 diameters of arc per node. */
export const radialSpacing = (nodeRadius: number): RadialSpacing => {
  const ringGap = Math.round(nodeRadius * RING_GAP_RADII);
  return {
    ringGap,
    minArc: Math.round(nodeRadius * 2 * ARC_DIAMETERS),
    maxRingGap: ringGap * 2,
  };
};

/** Several centres sit on an ellipse this much wider than tall: names run sideways, so they clear each other along it. */
export const SOURCE_ASPECT = 3;

const sourceBoxesOverlap = (first: { x: number, y: number, box: SourceBox }, second: { x: number, y: number, box: SourceBox }): boolean =>
  Math.abs(first.x - second.x) < first.box.halfWidth + second.box.halfWidth + SOURCE_MARGIN
  && first.y - first.box.above < second.y + second.box.below + SOURCE_MARGIN
  && second.y - second.box.above < first.y + first.box.below + SOURCE_MARGIN;

/** The least horizontal radius, from `least`, at which centres at `angles` on an ellipse `aspect` times wider than tall keep their boxes apart. */
export const sourceRingRadius = (angles: ReadonlyArray<number>, boxes: ReadonlyArray<SourceBox>, least: number, aspect = 1): number => {
  let radius = Math.max(1, least);
  for (let attempt = 0; attempt < 60; attempt += 1) {
    const placed = angles.map((angle, index) => ({ x: Math.cos(angle) * radius, y: (Math.sin(angle) * radius) / aspect, box: boxes[index] }));
    if (!placed.some((first, index) => placed.slice(index + 1).some((second) => sourceBoxesOverlap(first, second)))) {
      return radius;
    }
    radius *= 1.1;
  }
  return radius;
};

/** The circumference of an ellipse of horizontal radius 1 and vertical radius `1 / aspect` (Ramanujan). */
const ellipseCircumference = (aspect: number): number => {
  const minor = 1 / aspect;
  return Math.PI * (3 * (1 + minor) - Math.sqrt((3 + minor) * (1 + 3 * minor)));
};

/**
 * The horizontal radius at which centres on an ellipse `aspect` times wider than tall sit side by
 * side along its circumference, each given the width of the widest name and a margin: the ring is
 * never tighter than the names laid end to end.
 */
export const namesRingRadius = (boxes: ReadonlyArray<SourceBox>, aspect = 1): number =>
  boxes.length < 2 ? 0 : (boxes.length * (Math.max(...boxes.map((box) => box.halfWidth)) * 2 + NAME_MARGIN)) / ellipseCircumference(aspect);

/**
 * Each entry on the ring of its distance, in a sector of its parent's proportional to the nodes
 * hanging from it and to the room each needs on its ring, so that no branch crosses another. The
 * siblings of a parent keep the order `entries` lists them in. The rings are evenly spaced, a
 * distance being read as a radius, as far apart as the most crowded ring needs for its neighbours to
 * sit `minArc` apart along it, never closer than `ringGap` and never further than `maxRingGap`: past
 * it a large radius would fit the canvas only at a zoom where nothing reads, and a name too crowded to
 * paint is left to the hover and the list. The first ring alone may reach twice `maxRingGap`, since
 * nodes crowded there are pushed in onto the centre. Entries on ring 0 are several centres, which sit
 * on an ellipse of their own around `rootId`, `SOURCE_ASPECT` times wider than tall and wide enough
 * for `boxes` to keep apart; the rings outside it clear it.
 */
export const radialRings = (
  rootId: string,
  entries: ReadonlyArray<RadialEntry>,
  ringGap: number,
  minArc: number,
  maxRingGap: number = Number.POSITIVE_INFINITY,
  boxes: ReadonlyMap<string, SourceBox> = new Map(),
): RadialLayout => {
  const childrenOf = new Map<string, Array<RadialEntry>>();
  for (const entry of entries) {
    childrenOf.set(entry.parentId, [...(childrenOf.get(entry.parentId) ?? []), entry]);
  }
  // A ring's circumference grows with its distance, so a node further out needs a smaller angle.
  const weight = new Map<string, number>();
  const weigh = (id: string, depth: number): number => {
    const total = (childrenOf.get(id) ?? []).reduce((sum, child) => sum + weigh(child.id, depth + 1), 0);
    const own = Math.max(1 / Math.max(1, depth), total);
    weight.set(id, own);
    return own;
  };
  weigh(rootId, 0);

  const angles = new Map<string, { angle: number, ring: number }>();
  const assign = (id: string, start: number, span: number): void => {
    const children = childrenOf.get(id) ?? [];
    const total = children.reduce((sum, child) => sum + (weight.get(child.id) ?? 1), 0);
    let cursor = start;
    for (const child of children) {
      const share = (span * (weight.get(child.id) ?? 1)) / Math.max(1, total);
      angles.set(child.id, { angle: cursor + share / 2, ring: child.ring });
      assign(child.id, cursor, share);
      cursor += share;
    }
  };
  assign(rootId, -Math.PI / 2, Math.PI * 2);

  const rings = Math.max(0, ...[...angles.values()].map((entry) => entry.ring));
  const needs = Array.from({ length: rings + 1 }, (_, ring) => {
    const onRing = [...angles.values()].filter((entry) => entry.ring === ring).map((entry) => entry.angle).sort((a, b) => a - b);
    if (ring === 0 || onRing.length < 2) {
      return ringGap;
    }
    const gaps = onRing.map((angle, index) => (index === 0 ? angle + Math.PI * 2 - onRing[onRing.length - 1] : angle - onRing[index - 1]));
    return minArc / Math.max(Math.min(...gaps), 1e-3) / ring;
  });
  const cap = Math.max(ringGap, maxRingGap);
  const ringSpacing = Math.min(Math.max(ringGap, ...needs.slice(1)), cap);
  const firstRing = Math.min(Math.max(ringSpacing, needs[1] ?? 0), cap * 2);
  const sources = [...angles].filter(([, entry]) => entry.ring === 0);
  const sourceBoxes = sources.map(([id]) => boxes.get(id) ?? { halfWidth: minArc / 2, above: minArc / 2, below: minArc / 2 });
  const aspect = sources.length > 1 ? SOURCE_ASPECT : 1;
  const inner = sources.length > 1
    ? Math.max(sourceRingRadius(sources.map(([, entry]) => entry.angle), sourceBoxes, ringGap / 2, aspect), namesRingRadius(sourceBoxes, aspect))
    : 0;
  const sourceReach = Math.max(0, ...sources.map(([id]) => boxes.get(id)?.below ?? 0));
  const innerExtent = Math.max(0, ...sources.map(([, entry]) => Math.hypot(Math.cos(entry.angle) * inner, (Math.sin(entry.angle) * inner) / aspect)));
  const radii = Array.from({ length: rings + 1 }, (_, ring) => (ring === 0 ? inner : innerExtent + sourceReach + firstRing + (ring - 1) * ringSpacing));
  const placements = new Map<string, RadialPlacement>([[rootId, { x: 0, y: 0, angle: 0, ring: 0 }]]);
  for (const [id, { angle, ring }] of angles) {
    placements.set(id, { x: Math.cos(angle) * radii[ring], y: (Math.sin(angle) * radii[ring]) / (ring === 0 ? aspect : 1), angle, ring });
  }
  return { placements, radii };
};

export interface PointBounds {
  minX: number,
  maxX: number,
  minY: number,
  maxY: number,
}

/** The smallest rectangle holding every point, or `null` for none. */
export const boundsOf = (points: ReadonlyArray<{ x: number, y: number }>): PointBounds | null =>
  points.length === 0
    ? null
    : {
      minX: Math.min(...points.map((point) => point.x)),
      maxX: Math.max(...points.map((point) => point.x)),
      minY: Math.min(...points.map((point) => point.y)),
      maxY: Math.max(...points.map((point) => point.y)),
    };

/**
 * The angle, among `candidates` spread clockwise from the top, of the first point of the circle of
 * `radius` at least `clearance` from every point, or of the one furthest from them when none is. With
 * `within`, only a point inside it is a candidate, so a label never lands outside the drawing; when
 * no point of the circle is inside, every point is.
 */
export const freestAngle = (
  radius: number,
  points: ReadonlyArray<{ x: number, y: number }>,
  candidates: number,
  clearance: number,
  within?: PointBounds | null,
): number => {
  const angleAt = (index: number): number => -Math.PI / 2 + (index * Math.PI * 2) / candidates;
  const isInside = (angle: number): boolean => {
    const x = Math.cos(angle) * radius;
    const y = Math.sin(angle) * radius;
    return within === undefined || within === null || (x >= within.minX && x <= within.maxX && y >= within.minY && y <= within.maxY);
  };
  const indices = Array.from({ length: candidates }, (_, index) => index);
  const inside = indices.filter((index) => isInside(angleAt(index)));
  let best = { angle: -Math.PI / 2, room: -1 };
  for (const index of inside.length > 0 ? inside : indices) {
    const angle = angleAt(index);
    const x = Math.cos(angle) * radius;
    const y = Math.sin(angle) * radius;
    const room = Math.min(Number.POSITIVE_INFINITY, ...points.map((point) => Math.hypot(point.x - x, point.y - y)));
    if (room >= clearance) {
      return angle;
    }
    if (room > best.room) {
      best = { angle, room };
    }
  }
  return best.angle;
};

/** The point several centres sit around, which no node stands on. */
const CENTRES_ROOT = '\u0000centres';

export interface CentredLayout extends RadialLayout {
  /** The centres that are among the nodes, in the order given: empty when none is. */
  centreIds: ReadonlyArray<string>,
  /** The nodes no link reaches from a centre, on a ring outside the others. */
  unreachableIds: ReadonlyArray<string>,
  /** The radius of the ring of unreachable nodes; zero when there are none. */
  unreachableRadius: number,
  /** By ring, the links a node on it is from the centres by the count `passesThrough` gives, `null` for a ring of stops alone. */
  ringHops: ReadonlyArray<number | null>,
}

export interface CentredSpacing {
  ringGap: number,
  minArc: number,
  maxRingGap?: number,
  /** What each centre covers, which several centres are kept apart by. */
  boxes?: ReadonlyMap<string, SourceBox>,
}

/**
 * The nodes arranged by their distance in links from the nearest of `centreIds`, the links read
 * both ways: one centre sits at the origin, several on an inner ring around it, and every other
 * node on the ring of its distance, in the sector of the branch that reaches it first. A node no link
 * reaches goes on an outer ring. Rings keep the radii `radialRings` gives them, ring 1 being one link
 * out. A node `passesThrough` is a stop on the way: it takes a ring, but no link is counted for reaching it.
 */
export const layOutAroundCentres = (
  nodeIds: ReadonlyArray<string>,
  links: ReadonlyArray<{ source: string, target: string }>,
  centreIds: ReadonlyArray<string>,
  spacing: CentredSpacing,
  passesThrough: (nodeId: string) => boolean = () => false,
): CentredLayout => {
  const present = new Set(nodeIds);
  const centres = [...new Set(centreIds)].filter((id) => present.has(id));
  if (centres.length === 0) {
    return { placements: new Map(), radii: [], centreIds: [], unreachableIds: [], unreachableRadius: 0, ringHops: [] };
  }
  const neighboursOf = new Map<string, Array<string>>();
  for (const { source, target } of links) {
    if (source !== target && present.has(source) && present.has(target)) {
      neighboursOf.set(source, [...(neighboursOf.get(source) ?? []), target]);
      neighboursOf.set(target, [...(neighboursOf.get(target) ?? []), source]);
    }
  }
  const several = centres.length > 1;
  const rootId = several ? CENTRES_ROOT : centres[0];
  const reached = new Map<string, number>(centres.map((id) => [id, 0]));
  const hopsTo = new Map<string, number>(centres.map((id) => [id, 0]));
  const entries: Array<RadialEntry> = several ? centres.map((id) => ({ id, parentId: rootId, ring: 0 })) : [];
  const queue = [...centres];
  // The queue grows as it is read: a for-of over an array visits what is appended meanwhile.
  for (const id of queue) {
    const distance = reached.get(id) ?? 0;
    for (const next of neighboursOf.get(id) ?? []) {
      if (!reached.has(next)) {
        reached.set(next, distance + 1);
        hopsTo.set(next, (hopsTo.get(id) ?? 0) + (passesThrough(next) ? 0 : 1));
        entries.push({ id: next, parentId: id, ring: distance + 1 });
        queue.push(next);
      }
    }
  }
  const { placements, radii } = radialRings(rootId, entries, spacing.ringGap, spacing.minArc, spacing.maxRingGap, spacing.boxes);
  placements.delete(CENTRES_ROOT);
  const unreachableIds = nodeIds.filter((id) => !reached.has(id));
  const unreachableRadius = unreachableIds.length === 0
    ? 0
    : Math.max((radii.at(-1) ?? 0) + spacing.ringGap, (unreachableIds.length * spacing.minArc) / (Math.PI * 2));
  unreachableIds.forEach((id, index) => {
    const angle = -Math.PI / 2 + (index * Math.PI * 2) / unreachableIds.length;
    placements.set(id, { x: Math.cos(angle) * unreachableRadius, y: Math.sin(angle) * unreachableRadius, angle, ring: radii.length });
  });
  const ringHops = radii.map((): number | null => null);
  for (const { id, ring } of entries) {
    const hops = hopsTo.get(id) ?? ring;
    if (ring > 0 && !passesThrough(id)) {
      ringHops[ring] = Math.min(ringHops[ring] ?? hops, hops);
    }
  }
  return { placements, radii, centreIds: centres, unreachableIds, unreachableRadius, ringHops };
};
