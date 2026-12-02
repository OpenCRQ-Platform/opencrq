/** The shape d3-force calls: once per tick with the cooling factor, after `initialize` handed it the nodes. */
export interface GraphForce<N> {
  (alpha: number): void,
  initialize: (nodes: Array<N>) => void,
}

export interface MovingNode {
  x?: number,
  y?: number,
  vx?: number,
  vy?: number,
  fx?: number,
  fy?: number,
}

/** Where a node is drawn back to: a point on either axis, or a circle about the origin. */
export interface Home {
  x?: number,
  y?: number,
  radius?: number,
}

/**
 * Hands the nodes of `ids` back to the forces. The simulation moves these very objects, so they are
 * changed in place.
 */
export const letGo = (nodes: ReadonlyArray<MovingNode & { id: string }>, ids: ReadonlySet<string>): void => {
  for (const node of nodes) {
    if (ids.has(node.id)) {
      node.fx = undefined;
      node.fy = undefined;
    }
  }
};

/** The nodes of the drawing the reader holds nowhere, which a layout that pinned them lets go of. */
export const unheldIds = (nodes: ReadonlyArray<{ id: string }>, heldIds: ReadonlySet<string>): Set<string> =>
  new Set(nodes.filter((node) => !heldIds.has(node.id)).map((node) => node.id));

const isHeld = (node: MovingNode): boolean => node.fx !== undefined && node.fy !== undefined;

/** The nodes pinned on neither axis, whichever way they were pinned: the only ones a re-layout may move. */
export const freeIds = (nodes: ReadonlyArray<MovingNode & { id: string }>): Set<string> =>
  new Set(nodes.filter((node) => node.fx === undefined && node.fy === undefined).map((node) => node.id));

/**
 * Draws each node towards its home by `strength` of the gap per tick, scaled by the cooling factor.
 * A node the reader dropped somewhere stays there, and a node with no home is left alone.
 */
export const homeForce = <N extends MovingNode>(homeOf: (node: N) => Home | null, strength: number): GraphForce<N> => {
  let nodes: Array<N> = [];
  const force = (alpha: number): void => {
    for (const node of nodes) {
      const home = isHeld(node) ? null : homeOf(node);
      if (home === null) {
        continue;
      }
      const x = node.x ?? 0;
      const y = node.y ?? 0;
      const pull = strength * alpha;
      if (home.radius !== undefined) {
        const distance = Math.hypot(x, y);
        const scale = distance === 0 ? 0 : ((home.radius - distance) / distance) * pull;
        node.vx = (node.vx ?? 0) + x * scale;
        node.vy = (node.vy ?? 0) + y * scale;
      }
      if (home.x !== undefined) {
        node.vx = (node.vx ?? 0) + (home.x - x) * pull;
      }
      if (home.y !== undefined) {
        node.vy = (node.vy ?? 0) + (home.y - y) * pull;
      }
    }
  };
  force.initialize = (next: Array<N>): void => {
    nodes = next;
  };
  return force;
};

/**
 * Draws each node towards the centre of the drawing by `strength` times its weight, from 0 to 1, of
 * the gap per tick, scaled by the cooling factor: a weight of 0 leaves it alone, as does a drop.
 */
export const weightedPullForce = <N extends MovingNode>(weightOf: (node: N) => number, strength: number): GraphForce<N> => {
  let nodes: Array<N> = [];
  const force = (alpha: number): void => {
    for (const node of nodes) {
      const weight = isHeld(node) ? 0 : weightOf(node);
      if (weight <= 0) {
        continue;
      }
      const pull = strength * weight * alpha;
      node.vx = (node.vx ?? 0) - (node.x ?? 0) * pull;
      node.vy = (node.vy ?? 0) - (node.y ?? 0) * pull;
    }
  };
  force.initialize = (next: Array<N>): void => {
    nodes = next;
  };
  return force;
};

/** The room a node keeps clear around its centre: a disc, or a box `halfWidth` to either side and `halfHeight` up and down. */
export type Footprint = { radius: number } | { halfWidth: number, halfHeight: number };

const halfExtents = (footprint: Footprint): { halfWidth: number, halfHeight: number } =>
  ('radius' in footprint ? { halfWidth: footprint.radius, halfHeight: footprint.radius } : footprint);

/**
 * Draws each node of a group towards the centroid of its group by `strength` of the gap per tick,
 * scaled by the cooling factor, so a group reads as a cluster without a hull. A node with no group,
 * alone in its group or dropped by the reader is left alone. With `acrossOnly` the pull runs on the
 * vertical axis, for a layout whose columns already hold the horizontal one.
 */
export const clusterForce = <N extends MovingNode>(groupOf: (node: N) => string | undefined, strength: number, acrossOnly: () => boolean): GraphForce<N> => {
  let nodes: Array<N> = [];
  const force = (alpha: number): void => {
    const sums = new Map<string, { x: number, y: number, count: number }>();
    for (const node of nodes) {
      const group = groupOf(node);
      if (group !== undefined) {
        const sum = sums.get(group) ?? { x: 0, y: 0, count: 0 };
        sums.set(group, { x: sum.x + (node.x ?? 0), y: sum.y + (node.y ?? 0), count: sum.count + 1 });
      }
    }
    const pull = strength * alpha;
    const vertical = acrossOnly();
    for (const node of nodes) {
      const group = groupOf(node);
      const sum = group === undefined ? undefined : sums.get(group);
      if (sum === undefined || sum.count < 2 || isHeld(node)) {
        continue;
      }
      if (!vertical) {
        node.vx = (node.vx ?? 0) + (sum.x / sum.count - (node.x ?? 0)) * pull;
      }
      node.vy = (node.vy ?? 0) + (sum.y / sum.count - (node.y ?? 0)) * pull;
    }
  };
  force.initialize = (next: Array<N>): void => {
    nodes = next;
  };
  return force;
};

/** The room a node and the name drawn under it keep clear: the box round both, `margin` past the widest of the two. */
export const nameFootprint = (reach: number, captionDepth: number, nameHalfWidth: number, margin: number): Footprint => ({
  halfWidth: Math.max(reach + margin, nameHalfWidth) + margin,
  halfHeight: reach + captionDepth / 2 + margin,
});

/** Two nodes on one spot part along a direction of their own, the same on every run. */
const partingOffset = (index: number, other: number): { x: number, y: number } => ({
  x: ((index * 7919 + other) % 13) - 6 || 1,
  y: ((other * 104729 + index) % 11) - 5 || 1,
});

/**
 * Keeps the footprints of two nodes from overlapping, which the repulsion alone does not, so neither
 * the shapes nor the names beside them pile up. Two discs part along the line between their centres;
 * a pair with a box parts along the axis the boxes overlap least on for their size, so a column of
 * names wider than tall stacks rather than zigzags, and a cluster spreads in the boxes' own shape.
 * Neighbours are found through a grid of the widest pair's cells, which keeps a tick linear in the
 * number of nodes. A node the reader dropped is never moved: its neighbours move away from it instead.
 */
export const collideForce = <N extends MovingNode>(footprintOf: (node: N) => Footprint, strength: number): GraphForce<N> => {
  let nodes: Array<N> = [];
  // Not scaled by the cooling factor, as d3's own collision is not: the links would otherwise win as the layout cools.
  const force = (): void => {
    if (nodes.length < 2) {
      return;
    }
    const footprints = nodes.map(footprintOf);
    const extents = footprints.map(halfExtents);
    const cell = Math.max(1, ...extents.map((extent) => Math.max(extent.halfWidth, extent.halfHeight))) * 2;
    const grid = new Map<string, Array<number>>();
    nodes.forEach((node, index) => {
      const key = `${Math.floor((node.x ?? 0) / cell)}:${Math.floor((node.y ?? 0) / cell)}`;
      const bucket = grid.get(key);
      if (bucket === undefined) {
        grid.set(key, [index]);
      } else {
        bucket.push(index);
      }
    });
    const push = (node: N, peer: N, x: number, y: number): void => {
      const nodeHeld = isHeld(node);
      const peerHeld = isHeld(peer);
      if (nodeHeld && peerHeld) {
        return;
      }
      const share = nodeHeld || peerHeld ? 1 : 0.5;
      if (!nodeHeld) {
        node.vx = (node.vx ?? 0) - x * share;
        node.vy = (node.vy ?? 0) - y * share;
      }
      if (!peerHeld) {
        peer.vx = (peer.vx ?? 0) + x * share;
        peer.vy = (peer.vy ?? 0) + y * share;
      }
    };
    nodes.forEach((node, index) => {
      const column = Math.floor((node.x ?? 0) / cell);
      const row = Math.floor((node.y ?? 0) / cell);
      for (let dx = -1; dx <= 1; dx += 1) {
        for (let dy = -1; dy <= 1; dy += 1) {
          for (const other of grid.get(`${column + dx}:${row + dy}`) ?? []) {
            if (other <= index) {
              continue;
            }
            const peer = nodes[other];
            const offsetX = (peer.x ?? 0) - (node.x ?? 0);
            const offsetY = (peer.y ?? 0) - (node.y ?? 0);
            const first = footprints[index];
            const second = footprints[other];
            if ('radius' in first && 'radius' in second) {
              const gap = first.radius + second.radius;
              const distance = Math.hypot(offsetX, offsetY);
              if (distance >= gap) {
                continue;
              }
              const along = distance === 0 ? partingOffset(index, other) : { x: offsetX, y: offsetY };
              const length = Math.hypot(along.x, along.y);
              const scale = ((gap - distance) / length) * strength;
              push(node, peer, along.x * scale, along.y * scale);
              continue;
            }
            const spanX = extents[index].halfWidth + extents[other].halfWidth;
            const spanY = extents[index].halfHeight + extents[other].halfHeight;
            const overlapX = spanX - Math.abs(offsetX);
            const overlapY = spanY - Math.abs(offsetY);
            if (overlapX <= 0 || overlapY <= 0) {
              continue;
            }
            const parting = partingOffset(index, other);
            if (overlapX / spanX < overlapY / spanY) {
              push(node, peer, (Math.sign(offsetX) || Math.sign(parting.x)) * overlapX * strength, 0);
            } else {
              push(node, peer, 0, (Math.sign(offsetY) || Math.sign(parting.y)) * overlapY * strength);
            }
          }
        }
      }
    });
  };
  force.initialize = (next: Array<N>): void => {
    nodes = next;
  };
  return force;
};

export interface SettleOptions {
  alphaMin: number,
  alphaDecay: number,
  /** The share of its velocity a node loses each tick, as d3 takes it. */
  velocityDecay: number,
  maxTicks: number,
}

/**
 * Ticks `forces` until the cooling factor falls under `alphaMin`, the way d3's own simulation does,
 * without painting: where the layout comes to rest, which a glide can then run to. The forces must
 * already be initialised with these very nodes, whose positions and velocities are moved in place. A
 * node with `fx` and `fy` stays where they say.
 */
export const settle = (nodes: ReadonlyArray<MovingNode>, forces: ReadonlyArray<(alpha: number) => void>, options: SettleOptions): void => {
  let alpha = 1;
  for (let tick = 0; tick < options.maxTicks && alpha >= options.alphaMin; tick += 1) {
    alpha -= alpha * options.alphaDecay;
    for (const force of forces) {
      force(alpha);
    }
    for (const node of nodes) {
      if (node.fx === undefined) {
        node.vx = (node.vx ?? 0) * (1 - options.velocityDecay);
        node.x = (node.x ?? 0) + node.vx;
      } else {
        node.x = node.fx;
        node.vx = 0;
      }
      if (node.fy === undefined) {
        node.vy = (node.vy ?? 0) * (1 - options.velocityDecay);
        node.y = (node.y ?? 0) + node.vy;
      } else {
        node.y = node.fy;
        node.vy = 0;
      }
    }
  }
};
