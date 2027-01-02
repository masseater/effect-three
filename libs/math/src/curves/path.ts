import { NOTHING, NO_ITEMS, WHOLE } from "@effect-three/numbers";
import { Array as EffArray, Option } from "effect";

import { vec2, vec2Add, vec2Equals } from "#/math/index.ts";
import type { Vec2 } from "#/types.ts";

import type { CurvePath } from "./curve-path.ts";
import { CurvePathBase } from "./curve-path.ts";
import type { Curve } from "./curve-types.ts";
import type { ArcOptions } from "./formula-curve.ts";
import {
  cubicBezierCurve,
  ellipseCurve,
  lineCurve,
  quadraticBezierCurve,
  splineCurve,
} from "./formula-curve.ts";

/** @hime5 effect-three.curves.path.handle */
export interface Path extends CurvePath<Vec2> {
  readonly currentPoint: Vec2;
  readonly setFromPoints: (points: readonly Vec2[]) => Path;
  readonly moveTo: (point: Vec2) => Path;
  readonly lineTo: (point: Vec2) => Path;
  readonly quadraticCurveTo: (control: Vec2, end: Vec2) => Path;
  readonly bezierCurveTo: (first: Vec2, second: Vec2, end: Vec2) => Path;
  readonly splineThru: (points: readonly Vec2[]) => Path;
  readonly arc: (options: ArcOptions) => Path;
  readonly absarc: (options: ArcOptions) => Path;
  readonly ellipse: (options: NonNullable<Parameters<typeof ellipseCurve>[0]>) => Path;
  readonly absellipse: (options: NonNullable<Parameters<typeof ellipseCurve>[0]>) => Path;
}

export class PathBase extends CurvePathBase<Vec2> implements Path {
  #current: Vec2 = vec2();

  public constructor(curves: readonly Curve<Vec2>[] = []) {
    super(lineCurve(vec2(), vec2()).space, curves);
  }

  public get currentPoint(): Vec2 {
    return this.#current;
  }

  public setFromPoints(points: readonly Vec2[]): this {
    for (const point of points.slice(NOTHING, WHOLE)) {
      this.moveTo(point);
    }
    for (const point of points.slice(WHOLE)) {
      this.lineTo(point);
    }
    return this;
  }

  public moveTo(point: Vec2): this {
    this.#current = vec2(point.x, point.y);
    return this;
  }

  public lineTo(point: Vec2): this {
    return this.#extend(lineCurve(this.#current, vec2(point.x, point.y)), point);
  }

  public quadraticCurveTo(control: Vec2, end: Vec2): this {
    return this.#extend(quadraticBezierCurve(this.#current, control, end), end);
  }

  public bezierCurveTo(first: Vec2, second: Vec2, end: Vec2): this {
    return this.#extend(cubicBezierCurve(this.#current, first, second, end), end);
  }

  public splineThru(points: readonly Vec2[]): this {
    const end = EffArray.last(points).pipe(Option.getOrElse(() => this.#current));
    return this.#extend(splineCurve([this.#current, ...points]), end);
  }

  public arc(options: ArcOptions): this {
    return this.absarc({ ...options, ...this.#offsetCenter(options) });
  }

  public absarc({ radius = WHOLE, ...options }: ArcOptions): this {
    return this.absellipse({ ...options, radiusX: radius, radiusY: radius });
  }

  public ellipse(options: NonNullable<Parameters<typeof ellipseCurve>[0]>): this {
    return this.absellipse({ ...options, ...this.#offsetCenter(options) });
  }

  public absellipse(options: NonNullable<Parameters<typeof ellipseCurve>[0]>): this {
    const curve = ellipseCurve(options);
    const start = curve.getPoint(NOTHING);
    if (this.curves.length > NO_ITEMS && !vec2Equals(start, this.#current)) {
      this.lineTo(start);
    }
    return this.#extend(curve, curve.getPoint(WHOLE));
  }

  #offsetCenter({
    centerX = NOTHING,
    centerY = NOTHING,
  }: Readonly<{ centerX?: number; centerY?: number }>): Readonly<{
    centerX: number;
    centerY: number;
  }> {
    const center = vec2Add(this.#current, vec2(centerX, centerY));
    return { centerX: center.x, centerY: center.y };
  }

  #extend(curve: Curve<Vec2>, end: Vec2): this {
    this.add(curve);
    return this.moveTo(end);
  }
}

export const createPath = (points: readonly Vec2[] = []): Path =>
  new PathBase().setFromPoints(points);
