import { HALF, NEG_ONE, ONE, TWO, TWO_PI, ZERO } from "@effect-three/core/numbers";
import { Array as EffArray } from "effect";

import type { TslInput } from "./coerce.ts";
import { ensureFluent, tslFloat, tslVec2, tslVec3, tslVec4 } from "./constructors.ts";
import type { TslExpr, Vec3Expr } from "./fluent-types.ts";
import {
  tslAbs,
  tslAtan,
  tslClamp,
  tslCos,
  tslDot,
  tslFloor,
  tslMax,
  tslMod,
  tslNormalize,
  tslSelect,
  tslSin,
  tslSqrt,
} from "./math-fluent.ts";
import { tslAsin, tslCeil, tslNegate, tslOneMinus, tslSaturate } from "./math-functions.ts";

const turn2 = (point: TslExpr<"vec2">, angle: TslInput): TslExpr<"vec2"> => {
  const cosine = tslCos(tslFloat(angle));
  const sine = tslSin(tslFloat(angle));
  return tslVec2(
    cosine.mul(point.x).sub(sine.mul(point.y)),
    sine.mul(point.x).add(cosine.mul(point.y)),
  );
};

/** @hime5 effect-three.tsl.coordinates.axis-turn */
type AxisTurn = (point: Vec3Expr, angles: Vec3Expr) => Vec3Expr;

const turnX: AxisTurn = (point, angles) =>
  tslVec3(point.x, turn2(tslVec2(point.y, point.zz), angles.x));

const turnY: AxisTurn = (point, angles) => {
  const turned = turn2(tslVec2(point.zz, point.x), angles.y);
  return tslVec3(turned.y, point.y, turned.x);
};

const turnZ: AxisTurn = (point, angles) =>
  tslVec3(turn2(tslVec2(point.x, point.y), angles.zz), point.zz);

/** @hime5 effect-three.tsl.coordinates.order-turns */
const ORDER_TURNS = {
  XYZ: [turnX, turnY, turnZ],
  XZY: [turnX, turnZ, turnY],
  YXZ: [turnY, turnX, turnZ],
  YZX: [turnY, turnZ, turnX],
  ZXY: [turnZ, turnX, turnY],
  ZYX: [turnZ, turnY, turnX],
} as const;

export const tslRotate2D = (position: TslInput, angle: TslInput): TslExpr<"vec2"> =>
  turn2(tslVec2(position), angle);

export const tslRotate = (
  position: TslInput,
  angles: TslInput,
  order: keyof typeof ORDER_TURNS = "XYZ",
): Vec3Expr => {
  const turns = tslVec3(angles);
  return EffArray.reduceRight(ORDER_TURNS[order], tslVec3(position), (point: Vec3Expr, turn) =>
    turn(point, turns),
  );
};

export const tslRotateUV = (
  uv: TslInput,
  rotation: TslInput,
  center: TslInput = HALF,
): TslExpr<"vec2"> => {
  const pivot = tslVec2(center);
  const offset = tslVec2(tslVec2(uv).sub(pivot));
  return tslVec2(turn2(offset, rotation).add(pivot));
};

export const tslSpherizeUV = (
  uv: TslInput,
  strength: TslInput,
  center: TslInput = HALF,
): TslExpr<"vec2"> => {
  const coord = tslVec2(uv);
  const delta = coord.sub(tslVec2(center));
  const squared = tslDot(delta, delta);
  const bulge = squared.mul(squared).mul(strength);
  return tslVec2(coord.add(delta.mul(bulge)));
};

export const tslSpritesheetUV = (
  count: TslInput,
  uv: TslInput,
  frame: TslInput = ZERO,
): TslExpr<"vec2"> => {
  const grid = tslVec2(count);
  const index = tslFloor(tslMod(tslFloat(frame), grid.x.mul(grid.y)));
  const column = tslMod(index, grid.x);
  const row = grid.y.sub(tslCeil(index.add(ONE).div(grid.x)));
  return tslVec2(tslVec2(uv).add(tslVec2(column, row)).mul(grid.reciprocal()));
};

export const tslEquirectUV = (direction: TslInput): TslExpr<"vec2"> => {
  const heading = tslVec3(direction);
  const longitude = tslAtan(heading.zz, heading.x).mul(ONE / TWO_PI);
  const latitude = tslAsin(tslClamp(heading.y, NEG_ONE, ONE)).mul(ONE / Math.PI);
  return tslVec2(longitude.add(HALF), latitude.add(HALF));
};

export const tslEquirectDirection = (uv: TslInput): Vec3Expr => {
  const coord = tslVec2(uv);
  const theta = coord.x.sub(HALF).mul(TWO_PI);
  const phi = coord.y.sub(HALF).mul(Math.PI);
  const ring = tslCos(phi);
  return tslVec3(ring.mul(tslCos(theta)), tslSin(phi), ring.mul(tslSin(theta)));
};

const signNotZero = (val: TslInput): TslExpr<"float"> =>
  tslFloat(tslSelect(ensureFluent(val).greaterThanEqual(ZERO), ONE, NEG_ONE));

export const tslPackNormalToOctahedral = (normal: TslInput): TslExpr<"vec2"> => {
  const axis = tslVec3(normal);
  const extent = tslAbs(axis.x).add(tslAbs(axis.y)).add(tslAbs(axis.zz));
  const flat = tslVec2(axis.xy.div(extent));
  const signs = tslVec2(signNotZero(flat.x), signNotZero(flat.y));
  const folded = tslOneMinus(tslAbs(flat.yx)).mul(signs);
  return tslVec2(tslSelect(axis.zz.lessThan(ZERO), folded, flat));
};

export const tslUnpackOctahedralToNormal = (encoded: TslInput): Vec3Expr => {
  const flat = tslVec2(encoded);
  const height = tslOneMinus(tslAbs(flat.x)).sub(tslAbs(flat.y));
  const fold = tslMax(tslNegate(height), ZERO);
  const foldedX = flat.x.sub(signNotZero(flat.x).mul(fold));
  const foldedY = flat.y.sub(signNotZero(flat.y).mul(fold));
  return tslVec3(tslNormalize(tslVec3(foldedX, foldedY, height)));
};

export const tslUnpackNormal = (xy: TslInput): Vec3Expr => {
  const flat = tslVec2(xy);
  const height = tslSaturate(tslOneMinus(tslDot(flat, flat)));
  return tslVec3(flat, tslSqrt(height));
};

const flipScreenY = (coord: TslExpr<"vec2">): TslExpr<"vec2"> =>
  tslVec2(coord.x, tslOneMinus(coord.y));

export const tslGetScreenPositionFromClip = (clip: TslInput): TslExpr<"vec2"> => {
  const position = tslVec4(clip);
  return flipScreenY(tslVec2(position.xy.div(position.ww).mul(HALF).add(HALF)));
};

export const tslGetScreenPosition = (
  viewPosition: TslInput,
  projectionMatrix: TslExpr<"mat4">,
): TslExpr<"vec2"> =>
  tslGetScreenPositionFromClip(projectionMatrix.mul(tslVec4(viewPosition, ONE)));

export const tslShapeCircle = (coord: TslInput): TslExpr<"float"> => {
  const centered = tslVec2(coord).mul(TWO).sub(ONE);
  return tslFloat(tslSelect(tslDot(centered, centered).greaterThan(ONE), ZERO, ONE));
};
