import type { Box, Curve } from './column-graph-geometry';
import { curvePoint, trimCurve } from './column-graph-geometry';

/** Graph units: 2.6 for a node of radius 6.5, scaled to ours of 22. */
export const LINK_LABEL_SIZE = 9;
/** The label stops growing past this size on screen, so a zoomed-out view does not blow it up. */
const LINK_LABEL_MAX_PX = 15;
/** The label stops shrinking under this size on screen, as a node's name does: placement drops what does not fit. */
const LINK_LABEL_MIN_PX = 9;
/** Below this zoom the labels of unforced links are left out: crowded together, they name nothing. */
const LINK_LABELS_MIN_SCALE = 0.15;
const CROWDED_LINK_LABELS_MIN_SCALE = 0.3;
const CROWDED_NODE_COUNT = 500;
const SAMPLES_PER_SEGMENT = 24;
/** Under this a line has no direction to read: float noise on a curve of no length. */
const MIN_LENGTH = 1e-6;
/** Where along the link a label is tried, in turn. */
const FRACTIONS = [0.5, 1 / 3, 2 / 3] as const;
/** The label's box is its text plus a size of padding, and one size and a half tall. */
const PADDING_SCALE = 1;
const HEIGHT_SCALE = 1.5;

export interface LabelSpot {
  x: number,
  y: number,
  /** Radians, kept in (-PI/2, PI/2] so the text never reads upside down. */
  angle: number,
}

export interface TurnedBox extends LabelSpot {
  halfLength: number,
  halfThickness: number,
}

export interface LinkLabelRequest {
  linkId: string,
  text: string,
  /** Selected 3, on a path 2, hovered 1, any other 0: a label with some priority is kept even where it overlaps. */
  priority: number,
  spots: ReadonlyArray<LabelSpot>,
}

export interface PlacedLinkLabel {
  linkId: string,
  text: string,
  priority: number,
  spot: LabelSpot,
}

export const linkLabelSize = (globalScale: number): number =>
  Math.min(LINK_LABEL_MAX_PX / globalScale, Math.max(LINK_LABEL_SIZE, LINK_LABEL_MIN_PX / globalScale));

/** Whether a label of an unforced link is worth drawing at this zoom. */
export const linkLabelsReadable = (globalScale: number, nodeCount: number): boolean =>
  globalScale >= (nodeCount > CROWDED_NODE_COUNT ? CROWDED_LINK_LABELS_MIN_SCALE : LINK_LABELS_MIN_SCALE);

export const uprightAngle = (angle: number): number => {
  if (angle > Math.PI / 2) {
    return angle - Math.PI;
  }
  return angle <= -Math.PI / 2 ? angle + Math.PI : angle;
};

/**
 * The curve with each end pulled back along its tangent by the length of the head drawn there, so a
 * label centres on the line that is stroked. The first and last segments of a route are the ones with ends.
 */
export const strokedSegments = (segments: ReadonlyArray<Curve>, atStart: number, atEnd: number): Array<Curve> => {
  if (segments.length === 1) {
    return [trimCurve(segments[0], atStart, atEnd)];
  }
  return segments.map((segment, index) => {
    if (index === 0) {
      return trimCurve(segment, atStart, 0);
    }
    return index === segments.length - 1 ? trimCurve(segment, 0, atEnd) : segment;
  });
};

const polylineOf = (segments: ReadonlyArray<Curve>): Array<{ x: number, y: number }> => {
  const points = [segments[0].start];
  for (const segment of segments) {
    for (let step = 1; step <= SAMPLES_PER_SEGMENT; step += 1) {
      points.push(curvePoint(segment, step / SAMPLES_PER_SEGMENT));
    }
  }
  return points;
};

/** The point at `fraction` of the way along the whole of the segments, by length, and the upright angle of the line there. */
export const spotAlong = (segments: ReadonlyArray<Curve>, fraction: number): LabelSpot | null => {
  if (segments.length === 0) {
    return null;
  }
  const points = polylineOf(segments);
  const lengths: Array<number> = [0];
  for (let index = 1; index < points.length; index += 1) {
    lengths.push(lengths[index - 1] + Math.hypot(points[index].x - points[index - 1].x, points[index].y - points[index - 1].y));
  }
  const total = lengths[lengths.length - 1];
  if (total < MIN_LENGTH) {
    return null;
  }
  const wanted = total * fraction;
  let index = 1;
  while (index < points.length - 1 && lengths[index] < wanted) {
    index += 1;
  }
  const from = points[index - 1];
  const to = points[index];
  const span = lengths[index] - lengths[index - 1];
  const along = span === 0 ? 0 : (wanted - lengths[index - 1]) / span;
  return {
    x: from.x + (to.x - from.x) * along,
    y: from.y + (to.y - from.y) * along,
    angle: uprightAngle(Math.atan2(to.y - from.y, to.x - from.x)),
  };
};

/** The places a label of a link is tried at, in order: the middle, then a third, then two thirds. */
export const labelSpots = (segments: ReadonlyArray<Curve>): Array<LabelSpot> =>
  FRACTIONS.flatMap((fraction) => {
    const spot = spotAlong(segments, fraction);
    return spot === null ? [] : [spot];
  });

const turnedBox = (spot: LabelSpot, width: number, height: number): TurnedBox => ({
  ...spot,
  halfLength: width / 2,
  halfThickness: height / 2,
});

const axisAligned = (box: Box): TurnedBox => ({ x: box.x, y: box.y, angle: 0, halfLength: box.halfWidth, halfThickness: box.halfHeight });

/** Half the extent of the box along the unit axis `(x, y)`. */
const reachAlong = (box: TurnedBox, x: number, y: number): number => {
  const cos = Math.cos(box.angle);
  const sin = Math.sin(box.angle);
  return box.halfLength * Math.abs(cos * x + sin * y) + box.halfThickness * Math.abs(-sin * x + cos * y);
};

/** Separating axes: two turned rectangles apart on one of their own axes do not overlap, though their bounding boxes may. */
export const turnedBoxesOverlap = (first: TurnedBox, second: TurnedBox): boolean => {
  const dx = second.x - first.x;
  const dy = second.y - first.y;
  return [first, second].every(({ angle }) => [[Math.cos(angle), Math.sin(angle)], [-Math.sin(angle), Math.cos(angle)]]
    .every(([x, y]) => Math.abs(dx * x + dy * y) < reachAlong(first, x, y) + reachAlong(second, x, y)));
};

/** A label's box, for a caller measuring where one would fall. */
const labelBox = (spot: LabelSpot, textWidth: number, size: number): TurnedBox =>
  turnedBox(spot, textWidth + size * PADDING_SCALE, size * HEIGHT_SCALE);

/** The extent of the box on each axis, which a grid indexes it by. */
const extentOf = (box: TurnedBox): { halfWidth: number, halfHeight: number } => ({
  halfWidth: reachAlong(box, 1, 0),
  halfHeight: reachAlong(box, 0, 1),
});

const createIndex = (cell: number) => {
  const cells = new Map<string, Array<TurnedBox>>();
  const visit = (box: TurnedBox, each: (key: string) => void): void => {
    const { halfWidth, halfHeight } = extentOf(box);
    for (let cx = Math.floor((box.x - halfWidth) / cell); cx <= Math.floor((box.x + halfWidth) / cell); cx += 1) {
      for (let cy = Math.floor((box.y - halfHeight) / cell); cy <= Math.floor((box.y + halfHeight) / cell); cy += 1) {
        each(`${cx}:${cy}`);
      }
    }
  };
  return {
    add: (box: TurnedBox): void => visit(box, (key) => {
      const members = cells.get(key);
      if (members === undefined) {
        cells.set(key, [box]);
      } else {
        members.push(box);
      }
    }),
    overlaps: (box: TurnedBox): boolean => {
      let found = false;
      visit(box, (key) => {
        if (!found) {
          found = (cells.get(key) ?? []).some((other) => turnedBoxesOverlap(other, box));
        }
      });
      return found;
    },
  };
};

/**
 * The most important label first, each at the first of its spots clear of every obstacle and of the
 * labels already placed. A label with no clear spot is dropped, since a half-covered label names
 * nothing, unless it has some priority, which keeps it at its first spot.
 */
export const placeLinkLabels = (
  requests: ReadonlyArray<LinkLabelRequest>,
  measure: (text: string) => number,
  size: number,
  obstacles: ReadonlyArray<Box>,
): Array<PlacedLinkLabel> => {
  const taken = createIndex(Math.max(size * 8, 4));
  obstacles.forEach((obstacle) => taken.add(axisAligned(obstacle)));
  const placed: Array<PlacedLinkLabel> = [];
  [...requests].sort((first, second) => second.priority - first.priority).forEach((request) => {
    const width = measure(request.text);
    const boxes = request.spots.map((spot) => ({ spot, box: labelBox(spot, width, size) }));
    const chosen = boxes.find(({ box }) => !taken.overlaps(box)) ?? (request.priority > 0 ? boxes[0] : undefined);
    if (chosen === undefined) {
      return;
    }
    taken.add(chosen.box);
    placed.push({ linkId: request.linkId, text: request.text, priority: request.priority, spot: chosen.spot });
  });
  return placed;
};
