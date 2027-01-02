import { BOX_EDGES, LONE_ITEM, NOTHING, NO_ITEMS, WHOLE } from "@effect-three/numbers";
import { Array as EffArray, Option } from "effect";

import type { Vec2 } from "#/types.ts";

import { CurveBase, sampleEvenly } from "./curve-base.ts";
import type { Curve, PointSpace } from "./curve-types.ts";

/** @hime5 effect-three.curves.curve-path.spaced-divisions */
const SPACED_DIVISIONS = 40;

export interface CurvePath<Point extends Vec2> extends Curve<Point> {
  readonly curves: readonly Curve<Point>[];
  readonly autoClose: boolean;
  readonly setAutoClose: (isClosed: boolean) => void;
  readonly add: (curve: Curve<Point>) => void;
  readonly closePath: () => void;
  readonly getCurveLengths: () => readonly number[];
}

const fractionWithin = (length: number, remaining: number): number => {
  if (length === NO_ITEMS) {
    return NOTHING;
  }
  return WHOLE - remaining / length;
};

export class CurvePathBase<Point extends Vec2>
  extends CurveBase<Point>
  implements CurvePath<Point>
{
  #autoClose = false;
  #curves: readonly Curve<Point>[];
  #sums: Option.Option<readonly number[]> = Option.none();

  public constructor(space: PointSpace<Point>, curves: readonly Curve<Point>[] = []) {
    super(space);
    this.#curves = curves;
  }

  public get curves(): readonly Curve<Point>[] {
    return this.#curves;
  }

  public get autoClose(): boolean {
    return this.#autoClose;
  }

  public setAutoClose(isClosed: boolean): void {
    this.#autoClose = isClosed;
  }

  public add(curve: Curve<Point>): void {
    this.#curves = [...this.#curves, curve];
    this.updateArcLengths();
  }

  public closePath(): void {
    const start = this.#endPoint(EffArray.head(this.#curves), NOTHING);
    const end = this.#endPoint(EffArray.last(this.#curves), WHOLE);
    if (!this.space.isSame(start, end)) {
      this.add(this.space.segment(end, start));
    }
  }

  public override updateArcLengths(): void {
    super.updateArcLengths();
    this.#sums = Option.none();
  }

  public getCurveLengths(): readonly number[] {
    if (Option.isSome(this.#sums)) {
      return this.#sums.value;
    }
    const sums: number[] = [];
    let total = 0;
    for (const curve of this.#curves) {
      total += curve.getLength();
      sums.push(total);
    }
    this.#sums = Option.some(sums);
    return sums;
  }

  public override getLength(): number {
    return EffArray.last(this.getCurveLengths()).pipe(Option.getOrElse(() => NOTHING));
  }

  public getPoint(param: number): Point {
    const target = param * this.getLength();
    for (const [index, reached] of this.getCurveLengths().entries()) {
      const curve = this.#curves[index];
      if (reached >= target && typeof curve === "object") {
        return curve.getPointAt(fractionWithin(curve.getLength(), reached - target));
      }
    }
    return this.#endPoint(EffArray.last(this.#curves), WHOLE);
  }

  public override getSpacedPoints(divisions: number = SPACED_DIVISIONS): readonly Point[] {
    const points = sampleEvenly(divisions, (param) => this.getPoint(param));
    if (this.autoClose) {
      return [...points, ...points.slice(NOTHING, WHOLE)];
    }
    return points;
  }

  public override getPoints(divisions: number = BOX_EDGES): readonly Point[] {
    const points: Point[] = [];
    for (const curve of this.#curves) {
      for (const point of curve.getPoints(curve.resolution(divisions))) {
        if (!this.#isRepeat(EffArray.last(points), point)) {
          points.push(point);
        }
      }
    }
    return this.#closeLoop(points);
  }

  #closeLoop(points: readonly Point[]): readonly Point[] {
    const last = EffArray.last(points);
    const isOpen = Option.exists(EffArray.head(points), (point) => !this.#isRepeat(last, point));
    if (this.autoClose && points.length > LONE_ITEM && isOpen) {
      return [...points, ...points.slice(NOTHING, WHOLE)];
    }
    return points;
  }

  #isRepeat(last: Option.Option<Point>, point: Point): boolean {
    return Option.exists(last, (previous) => this.space.isSame(previous, point));
  }

  #endPoint(curve: Option.Option<Curve<Point>>, param: number): Point {
    return curve.pipe(
      Option.map((found) => found.getPoint(param)),
      Option.getOrElse(() => this.space.origin),
    );
  }
}

export const createCurvePath = <Point extends Vec2>(
  first: Curve<Point>,
  ...rest: readonly Curve<Point>[]
): CurvePath<Point> => new CurvePathBase(first.space, [first, ...rest]);
