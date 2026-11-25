import type { Curve, Point } from './column-graph-geometry';
import { trimCurve } from './column-graph-geometry';

/** A node to lay out: its column, and how far its ink and caption reach above and below its centre. */
export interface LayeredNode {
  id: string,
  level: number,
  halfHeight: number,
}

export interface LayeredLink {
  id: string,
  source: string,
  target: string,
}

export interface LayeredLayout {
  positions: Map<string, Point>,
  /**
   * The links running against the reading, which close a cycle, each with the ordinate of the lane
   * under the drawing it runs back along.
   */
  backLanes: Map<string, number>,
  /** The links that skip a column, with the point they cross each column between their ends at, from source to target. */
  waypoints: Map<string, Array<Point>>,
}

interface LayeredOptions {
  /** The abscissa of a column, which the free layout shares so a switch between the two keeps the columns. */
  columnX: (level: number) => number,
  /** The least distance between the centres of two nodes of one column. */
  gap: number,
}

/** Graph units between two neighbours of a column past their own reach, so their captions never touch. */
const NODE_MARGIN = 16;
/** Half the room a link crossing a column takes in it. */
const PASS_HALF_HEIGHT = 10;
const PASS_GAP = 26;
/** Alternate sweeps, as many as OpenCTI's layered layout runs. */
const ORDER_SWEEPS = 12;
const PLACE_SWEEPS = 16;
/** A crossing link weighs more than a node, so its passes line up and the link runs straight. */
const PASS_WEIGHT = 3;
const LANE_FIRST = 70;
const LANE_STEP = 44;

interface Item {
  id: string,
  halfHeight: number,
  isPass: boolean,
}

const byText = (first: string, second: string): number => (first < second ? -1 : first > second ? 1 : 0);

const passId = (linkId: string, level: number): string => `${linkId}\u0000${level}`;

/** Crossings between two adjacent columns, each link given by the ranks of its ends. */
const crossingsBetween = (pairs: ReadonlyArray<readonly [number, number]>): number => {
  let crossings = 0;
  for (let first = 0; first < pairs.length; first += 1) {
    for (let second = first + 1; second < pairs.length; second += 1) {
      const [a1, b1] = pairs[first];
      const [a2, b2] = pairs[second];
      if ((a1 - a2) * (b1 - b2) < 0) {
        crossings += 1;
      }
    }
  }
  return crossings;
};

/**
 * Least squares positions in the given order, each at least `separations[i]` below the previous
 * one: the pool adjacent violators algorithm on the targets shifted by the cumulated separations.
 */
const placeInOrder = (targets: ReadonlyArray<number>, weights: ReadonlyArray<number>, separations: ReadonlyArray<number>): Array<number> => {
  const offsets: Array<number> = [];
  let offset = 0;
  targets.forEach((_, index) => {
    offset += index === 0 ? 0 : separations[index - 1];
    offsets.push(offset);
  });
  const blocks: Array<{ value: number, weight: number, size: number }> = [];
  targets.forEach((target, index) => {
    blocks.push({ value: target - offsets[index], weight: weights[index], size: 1 });
    while (blocks.length > 1 && blocks[blocks.length - 2].value > blocks[blocks.length - 1].value) {
      const last = blocks.pop();
      const previous = blocks[blocks.length - 1];
      if (last === undefined) {
        break;
      }
      const weight = previous.weight + last.weight;
      previous.value = (previous.value * previous.weight + last.value * last.weight) / weight;
      previous.weight = weight;
      previous.size += last.size;
    }
  });
  const positions: Array<number> = [];
  for (const block of blocks) {
    for (let index = 0; index < block.size; index += 1) {
      positions.push(block.value + offsets[positions.length]);
    }
  }
  return positions;
};

/**
 * A layered drawing read left to right, the same for the same nodes and links whatever order they
 * come in. The columns are the callers' levels: a link whose target sits on a column before its
 * source's, against the way most links run, closes a cycle and goes back along a lane under the
 * drawing. A link skipping columns takes a place in each column between its ends, so the crossing
 * reduction and the placement keep nodes off its path. The order in each column comes from
 * barycentre sweeps, keeping the order with the fewest crossings; the placement then draws each
 * node level with its neighbours wherever the columns leave room.
 */
export const layeredLayout = (nodes: ReadonlyArray<LayeredNode>, links: ReadonlyArray<LayeredLink>, options: LayeredOptions): LayeredLayout => {
  const sorted = [...nodes].sort((first, second) => byText(first.id, second.id));
  const levelOf = new Map(sorted.map((node) => [node.id, node.level]));
  const usable = [...links]
    .filter((link) => link.source !== link.target && levelOf.has(link.source) && levelOf.has(link.target))
    .sort((first, second) => byText(first.id, second.id));
  const ahead = usable.filter((link) => (levelOf.get(link.target) ?? 0) > (levelOf.get(link.source) ?? 0)).length;
  const behind = usable.filter((link) => (levelOf.get(link.target) ?? 0) < (levelOf.get(link.source) ?? 0)).length;
  const reading = ahead >= behind ? 1 : -1;

  const columns = new Map<number, Array<Item>>();
  const addItem = (level: number, item: Item): void => {
    const column = columns.get(level) ?? [];
    column.push(item);
    columns.set(level, column);
  };
  for (const node of sorted) {
    addItem(node.level, { id: node.id, halfHeight: node.halfHeight, isPass: false });
  }

  /** Each link joining adjacent columns, from the item on the lower level to the one on the higher. */
  const segments: Array<{ from: string, to: string, level: number }> = [];
  const backLinks: Array<LayeredLink> = [];
  const passLinks: Array<{ link: LayeredLink, levels: Array<number> }> = [];
  for (const link of usable) {
    const from = levelOf.get(link.source) ?? 0;
    const to = levelOf.get(link.target) ?? 0;
    const along = (to - from) * reading;
    if (along < 0) {
      backLinks.push(link);
      continue;
    }
    if (along === 0) {
      continue;
    }
    const low = Math.min(from, to);
    const high = Math.max(from, to);
    const lowEnd = from < to ? link.source : link.target;
    const highEnd = from < to ? link.target : link.source;
    const levels: Array<number> = [];
    let previous = lowEnd;
    for (let level = low + 1; level < high; level += 1) {
      const id = passId(link.id, level);
      addItem(level, { id, halfHeight: PASS_HALF_HEIGHT, isPass: true });
      segments.push({ from: previous, to: id, level: level - 1 });
      previous = id;
      levels.push(level);
    }
    segments.push({ from: previous, to: highEnd, level: high - 1 });
    if (levels.length > 0) {
      passLinks.push({ link, levels });
    }
  }

  const levels = [...columns.keys()].sort((first, second) => first - second);
  const below = new Map<string, Array<string>>();
  const above = new Map<string, Array<string>>();
  for (const { from, to } of segments) {
    below.set(from, [...(below.get(from) ?? []), to]);
    above.set(to, [...(above.get(to) ?? []), from]);
  }

  const orderOf = (order: ReadonlyMap<number, ReadonlyArray<Item>>): Map<string, number> =>
    new Map([...order.values()].flatMap((column) => column.map((item, index) => [item.id, index] as const)));
  const totalCrossings = (order: ReadonlyMap<number, ReadonlyArray<Item>>): number => {
    const rank = orderOf(order);
    let total = 0;
    for (const level of levels) {
      const pairs = segments.filter((segment) => segment.level === level)
        .map((segment) => [rank.get(segment.from) ?? 0, rank.get(segment.to) ?? 0] as const);
      total += crossingsBetween(pairs);
    }
    return total;
  };

  let order = new Map(levels.map((level) => [level, [...(columns.get(level) ?? [])]]));
  let best = new Map(order);
  let fewest = totalCrossings(order);
  for (let sweep = 0; sweep < ORDER_SWEEPS && fewest > 0; sweep += 1) {
    const downwards = sweep % 2 === 0;
    const sequence = downwards ? levels.slice(1) : levels.slice(0, -1).reverse();
    const next = new Map(order);
    for (const level of sequence) {
      const rank = orderOf(next);
      const column = next.get(level) ?? [];
      const keyed = column.map((item, index) => {
        const neighbours = (downwards ? above : below).get(item.id) ?? [];
        const barycentre = neighbours.length === 0
          ? index
          : neighbours.reduce((sum, id) => sum + (rank.get(id) ?? 0), 0) / neighbours.length;
        return { item, barycentre, index };
      });
      keyed.sort((first, second) => first.barycentre - second.barycentre || first.index - second.index);
      next.set(level, keyed.map(({ item }) => item));
    }
    order = next;
    const crossings = totalCrossings(order);
    if (crossings < fewest) {
      fewest = crossings;
      best = new Map(order);
    }
  }

  const ys = new Map<string, number>();
  const separation = (first: Item, second: Item): number => {
    if (first.isPass && second.isPass) {
      return PASS_GAP;
    }
    const reach = first.halfHeight + second.halfHeight + NODE_MARGIN;
    return first.isPass || second.isPass ? reach : Math.max(options.gap, reach);
  };
  for (const level of levels) {
    const column = best.get(level) ?? [];
    let y = 0;
    column.forEach((item, index) => {
      y += index === 0 ? 0 : separation(column[index - 1], item);
      ys.set(item.id, y);
    });
  }
  for (let sweep = 0; sweep < PLACE_SWEEPS; sweep += 1) {
    const downwards = sweep % 2 === 0;
    const sequence = downwards ? levels : [...levels].reverse();
    for (const level of sequence) {
      const column = best.get(level) ?? [];
      if (column.length === 0) {
        continue;
      }
      const targets = column.map((item) => {
        const neighbours = [...(downwards ? above : below).get(item.id) ?? []];
        const placed = neighbours.length === 0 ? [...(downwards ? below : above).get(item.id) ?? []] : neighbours;
        return placed.length === 0
          ? ys.get(item.id) ?? 0
          : placed.reduce((sum, id) => sum + (ys.get(id) ?? 0), 0) / placed.length;
      });
      const weights = column.map((item) => (item.isPass ? PASS_WEIGHT : 1));
      const separations = column.slice(1).map((item, index) => separation(column[index], item));
      placeInOrder(targets, weights, separations).forEach((y, index) => ys.set(column[index].id, y));
    }
  }

  const realYs = sorted.map((node) => ys.get(node.id) ?? 0);
  const middle = realYs.length === 0 ? 0 : (Math.min(...realYs) + Math.max(...realYs)) / 2;
  const positions = new Map(sorted.map((node) => [node.id, { x: options.columnX(node.level), y: (ys.get(node.id) ?? 0) - middle }]));

  const waypoints = new Map(passLinks.map(({ link, levels: passed }) => {
    const points = passed.map((level) => ({ x: options.columnX(level), y: (ys.get(passId(link.id, level)) ?? 0) - middle }));
    const fromLow = (levelOf.get(link.source) ?? 0) < (levelOf.get(link.target) ?? 0);
    return [link.id, fromLow ? points : points.reverse()] as const;
  }));

  const bottom = Math.max(0, ...sorted.map((node) => (positions.get(node.id)?.y ?? 0) + node.halfHeight));
  const span = (link: LayeredLink): number => Math.abs((levelOf.get(link.source) ?? 0) - (levelOf.get(link.target) ?? 0));
  const lanes = [...backLinks].sort((first, second) => span(first) - span(second) || byText(first.id, second.id));
  const backLanes = new Map(lanes.map((link, index) => [link.id, bottom + LANE_FIRST + index * LANE_STEP]));

  return { positions, backLanes, waypoints };
};

interface RouteEnd extends Point {
  reach: number,
}

/** Rounds the corners of a route without a handle overshooting the leg it turns into. */
const CORNER_SHARE = 0.55;

const sideways = (from: Point, to: Point): Curve => {
  const handle = (to.x - from.x) * CORNER_SHARE;
  return { start: from, c1: { x: from.x + handle, y: from.y }, c2: { x: to.x - handle, y: to.y }, end: to };
};

/**
 * A link skipping columns through the place each of them keeps for it, one smooth segment per gap,
 * leaving and entering every column level, so the link runs between the nodes rather than over them.
 */
export const passRoute = (from: RouteEnd, to: RouteEnd, waypoints: ReadonlyArray<Point>): Array<Curve> | null => {
  const direction = Math.sign(to.x - from.x);
  if (direction === 0) {
    return null;
  }
  const points = [{ x: from.x + direction * from.reach, y: from.y }, ...waypoints, { x: to.x - direction * to.reach, y: to.y }];
  return points.slice(1).map((point, index) => sideways(points[index], point));
};

/**
 * A link closing a cycle, back along a lane under the drawing: it leaves its source towards the
 * reading, goes down in the gap past that column, runs back along the lane, and comes up in the gap
 * before its target's column to enter it the way every other link does.
 */
export const laneRoute = (from: RouteEnd, to: RouteEnd, laneY: number, levelDistance: number): Array<Curve> => {
  const direction = Math.sign(from.x - to.x) || 1;
  const start = { x: from.x + direction * from.reach, y: from.y };
  const end = { x: to.x - direction * to.reach, y: to.y };
  const outX = from.x + (direction * levelDistance) / 2;
  const inX = to.x - (direction * levelDistance) / 2;
  const corner = Math.min(LANE_STEP, Math.abs(laneY - Math.max(from.y, to.y)) / 2);
  const downAt = { x: outX, y: laneY - corner };
  const upAt = { x: inX, y: laneY - corner };
  return [
    { start, c1: { x: outX, y: from.y }, c2: { x: outX, y: from.y }, end: downAt },
    { start: downAt, c1: { x: outX, y: laneY + corner / 3 }, c2: { x: inX, y: laneY + corner / 3 }, end: upAt },
    { start: upAt, c1: { x: inX, y: to.y }, c2: { x: inX, y: to.y }, end },
  ];
};

/** How the layered layout draws a link that is not a single curve: its segments end to end, from source to target. */
export interface LinkRoute {
  segments: ReadonlyArray<Curve>,
  /** Runs back along a lane because it closes a cycle. */
  closesLoop: boolean,
}

/**
 * Traces the segments of a route as one path, the first pulled back from its start and the last from
 * its end by the length of the heads drawn there; the caller strokes it.
 */
export const traceRoute = (ctx: CanvasRenderingContext2D, segments: ReadonlyArray<Curve>, trimStart: number, trimEnd: number): void => {
  ctx.beginPath();
  segments.forEach((segment, index) => {
    const line = trimCurve(segment, index === 0 ? trimStart : 0, index === segments.length - 1 ? trimEnd : 0);
    if (index === 0) {
      ctx.moveTo(line.start.x, line.start.y);
    } else {
      ctx.lineTo(line.start.x, line.start.y);
    }
    ctx.bezierCurveTo(line.c1.x, line.c1.y, line.c2.x, line.c2.y, line.end.x, line.end.y);
  });
};

/** A node sliding to its place in the layered layout; the simulation owns the object, which is moved in place. */
export interface Slide {
  node: { x?: number, y?: number, fx?: number, fy?: number },
  from: Point,
  to: Point,
}

/** Puts each node `progress` of the way, eased, and pins it there so the forces leave it. */
export const slideAlong = (slides: ReadonlyArray<Slide>, progress: number): void => {
  const eased = 1 - (1 - progress) ** 3;
  for (const { node, from, to } of slides) {
    node.x = from.x + (to.x - from.x) * eased;
    node.y = from.y + (to.y - from.y) * eased;
    node.fx = node.x;
    node.fy = node.y;
  }
};
