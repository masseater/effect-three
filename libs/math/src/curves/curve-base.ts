import { ONE, TWO, ZERO } from "@effect-three/core/numbers";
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
  for (let step = ZERO; step <= divisions; step += ONE) {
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
    return { low: middle + ONE, high: span.high };
  }
  return { low: span.low, high: middle - ONE };
};

const lastReached = (lengths: readonly number[], target: number): number => {
  let span: SearchSpan = { low: ZERO, high: lengths.length - ONE };
  while (span.low <= span.high) {
    const middle = Math.floor(span.low + (span.high - span.low) / TWO);
    const reached = lengths[middle] ?? ZERO;
    if (reached === target) {
      return middle;
    }
    span = narrowSpan(span, middle, reached < target);
  }
  return span.high;
};

const paramAtLength = (lengths: readonly number[], target: number): number => {
  const index = lastReached(lengths, target);
  const before = lengths[index] ?? ZERO;
  const last = lengths.length - ONE;
  if (before === target) {
    return index / last;
  }
  const after = lengths[index + ONE] ?? before;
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
    return lengths[lengths.length - ONE] ?? ZERO;
  }

  public getLengths(divisions: number = this.arcLengthDivisions): readonly number[] {
    if (Option.isSome(this.#lengths) && this.#lengths.value.length === divisions + ONE) {
      return this.#lengths.value;
    }
    const lengths = this.#measure(divisions);
    this.#lengths = Option.some(lengths);
    return lengths;
  }

  public updateArcLengths(): void {
    this.#lengths = Option.none();
  }

  public getUtoTmapping(fraction: number, distance: number = ZERO): number {
    const lengths = this.getLengths();
    if (distance !== ZERO) {
      return paramAtLength(lengths, distance);
    }
    return paramAtLength(lengths, fraction * (lengths[lengths.length - ONE] ?? ZERO));
  }

  public getTangent(param: number): Point {
    return this.space.heading(
      this.getPoint(Math.max(ZERO, param - TANGENT_DELTA)),
      this.getPoint(Math.min(ONE, param + TANGENT_DELTA)),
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
    const lengths: number[] = [ZERO];
    let last = this.getPoint(ZERO);
    let total = ZERO;
    for (let step = ONE; step <= divisions; step += ONE) {
      const current = this.getPoint(step / divisions);
      total += this.space.distance(current, last);
      lengths.push(total);
      last = current;
    }
    return lengths;
  }
}
