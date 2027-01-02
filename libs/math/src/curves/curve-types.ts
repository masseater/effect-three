import type { Vec2, Vec3 } from "#/types.ts";

import type { curveFrenetFrames } from "./frenet.ts";

export interface PointSpace<Point extends Vec2> {
  readonly origin: Point;
  readonly distance: (first: Point, second: Point) => number;
  readonly isSame: (first: Point, second: Point) => boolean;
  readonly heading: (from: Point, to: Point) => Point;
  readonly lift: (point: Point) => Vec3;
  readonly segment: (start: Point, end: Point) => Curve<Point>;
}

export interface Curve<Point extends Vec2> {
  readonly space: PointSpace<Point>;
  readonly closed: boolean;
  readonly arcLengthDivisions: number;
  readonly setArcLengthDivisions: (divisions: number) => void;
  readonly resolution: (divisions: number) => number;
  readonly getPoint: (param: number) => Point;
  readonly getPointAt: (fraction: number) => Point;
  readonly getPoints: (divisions?: number) => readonly Point[];
  readonly getSpacedPoints: (divisions?: number) => readonly Point[];
  readonly getLength: () => number;
  readonly getLengths: (divisions?: number) => readonly number[];
  readonly updateArcLengths: () => void;
  readonly getUtoTmapping: (fraction: number, distance?: number) => number;
  readonly getTangent: (param: number) => Point;
  readonly getTangentAt: (fraction: number) => Point;
  readonly computeFrenetFrames: (
    segments: number,
    closed?: boolean,
  ) => ReturnType<typeof curveFrenetFrames>;
}
