import { LAST_OFFSET, NOTHING, STEP, TWICE, WHOLE, Y_OFFSET } from "@effect-three/numbers";
import { Option } from "effect";

import type { Vec2 } from "#/types.ts";

import type { Curve, PointSpace } from "./curve-types.ts";
import { curveFrenetFrames } from "./frenet.ts";

/** @hime5 effect-three.curves.curve-base.arc-divisions */
const ARC_DIVISIONS = 200;

/** @hime5 effect-three.curves.curve-base.point-divisions */
const POINT_DIVISIONS = 5;

/** @hime5 effect-three.curves.curve-base.tangent-delta */
const TANGENT_DELTA = 1e-4;

export const sampleEvenly = <Point>(
  divisions: number,
  sample: (param: number) => Point,
): readonly Point[] => {
  const points: Point[] = [];
  for (let step = 0; step <= divisions; step += STEP) {
    points.push(sample(step / divisions));
  }
  return points;
};

/** @hime5 effect-three.curves.curve-base.search-span */
interface SearchSpan {
  readonly low: number;
  readonly high: number;
}

const narrowSpan = (span: SearchSpan, middle: number, isBelow: boolean): SearchSpan => {
  if (isBelow) {
    return { low: middle + STEP, high: span.high };
  }
  return { low: span.low, high: middle - STEP };
};

const lastReached = (lengths: readonly number[], target: number): number => {
  let span: SearchSpan = { low: 0, high: lengths.length - LAST_OFFSET };
  while (span.low <= span.high) {
    const middle = Math.floor(span.low + (span.high - span.low) / TWICE);
    const reached = lengths[middle] ?? NOTHING;
    if (reached === target) {
      return middle;
    }
    span = narrowSpan(span, middle, reached < target);
  }
  return span.high;
};

const paramAtLength = (lengths: readonly number[], target: number): number => {
  const index = lastReached(lengths, target);
  const before = lengths[index] ?? NOTHING;
  const last = lengths.length - LAST_OFFSET;
  if (before === target) {
    return index / last;
  }
  const after = lengths[index + Y_OFFSET] ?? before;
  return (index + (target - before) / (after - before)) / last;
};

/** @hime5 effect-three.curves.curve-base.traits */
export interface CurveTraits {
  readonly closed?: boolean;
  readonly resolution?: (divisions: number) => number;
}

export abstract class CurveBase<Point extends Vec2> implements Curve<Point> {
  public readonly space: PointSpace<Point>;
  public readonly closed: boolean;
  public readonly resolution: (divisions: number) => number;
  #arcLengthDivisions: number = ARC_DIVISIONS;
  #lengths: Option.Option<readonly number[]> = Option.none();

  public constructor(
    space: PointSpace<Point>,
    { closed = false, resolution = (divisions: number): number => divisions }: CurveTraits = {},
  ) {
    this.space = space;
    this.closed = closed;
    this.resolution = resolution;
  }

  public get arcLengthDivisions(): number {
    return this.#arcLengthDivisions;
  }

  public abstract getPoint(param: number): Point;

  public setArcLengthDivisions(divisions: number): void {
    this.#arcLengthDivisions = divisions;
  }

  public getPointAt(fraction: number): Point {
    return this.getPoint(this.getUtoTmapping(fraction));
  }

  public getPoints(divisions: number = POINT_DIVISIONS): readonly Point[] {
    return sampleEvenly(divisions, (param) => this.getPoint(param));
  }

  public getSpacedPoints(divisions: number = POINT_DIVISIONS): readonly Point[] {
    return sampleEvenly(divisions, (fraction) => this.getPointAt(fraction));
  }

  public getLength(): number {
    const lengths = this.getLengths();
    return lengths[lengths.length - LAST_OFFSET] ?? NOTHING;
  }

  public getLengths(divisions: number = this.arcLengthDivisions): readonly number[] {
    if (Option.isSome(this.#lengths) && this.#lengths.value.length === divisions + STEP) {
      return this.#lengths.value;
    }
    const lengths = this.#measure(divisions);
    this.#lengths = Option.some(lengths);
    return lengths;
  }

  public updateArcLengths(): void {
    this.#lengths = Option.none();
  }

  public getUtoTmapping(fraction: number, distance: number = NOTHING): number {
    const lengths = this.getLengths();
    if (distance !== NOTHING) {
      return paramAtLength(lengths, distance);
    }
    return paramAtLength(lengths, fraction * (lengths[lengths.length - LAST_OFFSET] ?? NOTHING));
  }

  public getTangent(param: number): Point {
    return this.space.heading(
      this.getPoint(Math.max(NOTHING, param - TANGENT_DELTA)),
      this.getPoint(Math.min(WHOLE, param + TANGENT_DELTA)),
    );
  }

  public getTangentAt(fraction: number): Point {
    return this.getTangent(this.getUtoTmapping(fraction));
  }

  public computeFrenetFrames(
    segments: number,
    closed = false,
  ): ReturnType<typeof curveFrenetFrames> {
    const tangents = sampleEvenly(segments, (fraction) =>
      this.space.lift(this.getTangentAt(fraction)),
    );
    return curveFrenetFrames(tangents, closed);
  }

  #measure(divisions: number): readonly number[] {
    const lengths: number[] = [NOTHING];
    let last = this.getPoint(NOTHING);
    let total = 0;
    for (let step = 1; step <= divisions; step += STEP) {
      const current = this.getPoint(step / divisions);
      total += this.space.distance(current, last);
      lengths.push(total);
      last = current;
    }
    return lengths;
  }
}
