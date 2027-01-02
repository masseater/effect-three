import { Array as EffArray } from "effect";

import type { Vec2 } from "#/types.ts";

import type { Curve } from "./curve-types.ts";
import type { Path } from "./path.ts";
import { PathBase } from "./path.ts";

/** @hime5 effect-three.curves.shape.handle */
export interface Shape extends Path {
  readonly holes: readonly Path[];
  readonly addHole: (hole: Path) => Shape;
  readonly getPointsHoles: (divisions?: number) => readonly (readonly Vec2[])[];
  readonly extractPoints: (
    divisions?: number,
  ) => Readonly<{ shape: readonly Vec2[]; holes: readonly (readonly Vec2[])[] }>;
}

class ShapeBase extends PathBase implements Shape {
  #holes: readonly Path[];

  public constructor(curves: readonly Curve<Vec2>[], holes: readonly Path[]) {
    super(curves);
    this.#holes = holes;
  }

  public get holes(): readonly Path[] {
    return this.#holes;
  }

  public addHole(hole: Path): this {
    this.#holes = [...this.#holes, hole];
    return this;
  }

  public getPointsHoles(divisions?: number): readonly (readonly Vec2[])[] {
    return EffArray.map((hole: Path) => hole.getPoints(divisions))(this.holes);
  }

  public extractPoints(
    divisions?: number,
  ): Readonly<{ shape: readonly Vec2[]; holes: readonly (readonly Vec2[])[] }> {
    return { shape: this.getPoints(divisions), holes: this.getPointsHoles(divisions) };
  }
}

export const shapeFromCurves = (
  curves: readonly Curve<Vec2>[],
  holes: readonly Path[] = [],
): Shape => new ShapeBase(curves, holes);

export const createShape = (points: readonly Vec2[] = []): Shape => {
  const shape = shapeFromCurves([]);
  shape.setFromPoints(points);
  return shape;
};
