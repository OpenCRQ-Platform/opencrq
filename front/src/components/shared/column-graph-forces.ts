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

const isHeld = (node: MovingNode): boolean => node.fx !== undefined && node.fy !== undefined;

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
 * Keeps two nodes at least the sum of their `radiusOf` apart, which the repulsion alone does not, so
 * neither the shapes nor the names beside them pile up. Neighbours are found through a grid of the
 * widest pair's cells, which keeps a tick linear in the number of nodes. A node the reader dropped is
 * never moved: its neighbours move away from it instead.
 */
export const collideForce = <N extends MovingNode>(radiusOf: (node: N) => number, strength: number): GraphForce<N> => {
  let nodes: Array<N> = [];
  // Not scaled by the cooling factor, as d3's own collision is not: the links would otherwise win as the layout cools.
  const force = (): void => {
    if (nodes.length < 2) {
      return;
    }
    const radii = nodes.map(radiusOf);
    const cell = Math.max(1, ...radii) * 2;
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
            const gap = radii[index] + radii[other];
            let offsetX = (peer.x ?? 0) - (node.x ?? 0);
            let offsetY = (peer.y ?? 0) - (node.y ?? 0);
            let distance = Math.hypot(offsetX, offsetY);
            if (distance >= gap) {
              continue;
            }
            if (distance === 0) {
              // Two nodes on one spot part along a direction of their own, the same on every run.
              offsetX = ((index * 7919 + other) % 13) - 6 || 1;
              offsetY = ((other * 104729 + index) % 11) - 5 || 1;
              distance = Math.hypot(offsetX, offsetY);
            }
            const nodeHeld = isHeld(node);
            const peerHeld = isHeld(peer);
            if (nodeHeld && peerHeld) {
              continue;
            }
            const push = ((gap - distance) / distance) * strength * (nodeHeld || peerHeld ? 1 : 0.5);
            if (!nodeHeld) {
              node.vx = (node.vx ?? 0) - offsetX * push;
              node.vy = (node.vy ?? 0) - offsetY * push;
            }
            if (!peerHeld) {
              peer.vx = (peer.vx ?? 0) + offsetX * push;
              peer.vy = (peer.vy ?? 0) + offsetY * push;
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
