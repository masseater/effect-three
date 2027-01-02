import { FLIPPED, MIDPOINT, NOTHING, TWICE, TWO_PI, WHOLE } from "@effect-three/numbers";
import { Array as EffArray } from "effect";

import { varRefNode } from "#/tsl/ast.ts";
import type { TslInput } from "#/tsl/coerce.ts";
import { ensureFluent, tslFloat, tslVec2, tslVec3, tslVec4 } from "#/tsl/constructors.ts";
import type { TslExpr, Vec3Expr } from "#/tsl/fluent/index.ts";
import {
  tslAbs,
  tslAtan,
  tslClamp,
  tslCos,
  tslDot,
  tslFloor,
  tslFwidth,
  tslMax,
  tslMod,
  tslNormalize,
  tslSelect,
  tslSin,
  tslSmoothstep,
  tslSqrt,
} from "#/tsl/math-fluent.ts";
import { tslAsin, tslCeil, tslNegate, tslOneMinus, tslSaturate } from "#/tsl/math-functions.ts";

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
  center: TslInput = MIDPOINT,
): TslExpr<"vec2"> => {
  const pivot = tslVec2(center);
  const offset = tslVec2(tslVec2(uv).sub(pivot));
  return tslVec2(turn2(offset, rotation).add(pivot));
};

export const tslSpherizeUV = (
  uv: TslInput,
  strength: TslInput,
  center: TslInput = MIDPOINT,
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
  frame: TslInput = NOTHING,
): TslExpr<"vec2"> => {
  const grid = tslVec2(count);
  const index = tslFloor(tslMod(tslFloat(frame), grid.x.mul(grid.y)));
  const column = tslMod(index, grid.x);
  const row = grid.y.sub(tslCeil(index.add(WHOLE).div(grid.x)));
  return tslVec2(tslVec2(uv).add(tslVec2(column, row)).mul(grid.reciprocal()));
};

export const tslEquirectUV = (direction: TslInput): TslExpr<"vec2"> => {
  const heading = tslVec3(direction);
  const longitude = tslAtan(heading.zz, heading.x).mul(WHOLE / TWO_PI);
  const latitude = tslAsin(tslClamp(heading.y, FLIPPED, WHOLE)).mul(WHOLE / Math.PI);
  return tslVec2(longitude.add(MIDPOINT), latitude.add(MIDPOINT));
};

export const tslEquirectDirection = (uv: TslInput): Vec3Expr => {
  const coord = tslVec2(uv);
  const theta = coord.x.sub(MIDPOINT).mul(TWO_PI);
  const phi = coord.y.sub(MIDPOINT).mul(Math.PI);
  const ring = tslCos(phi);
  return tslVec3(ring.mul(tslCos(theta)), tslSin(phi), ring.mul(tslSin(theta)));
};

const signNotZero = (val: TslInput): TslExpr<"float"> =>
  tslFloat(tslSelect(ensureFluent(val).greaterThanEqual(NOTHING), WHOLE, FLIPPED));

export const tslPackNormalToOctahedral = (normal: TslInput): TslExpr<"vec2"> => {
  const axis = tslVec3(normal);
  const extent = tslAbs(axis.x).add(tslAbs(axis.y)).add(tslAbs(axis.zz));
  const flat = tslVec2(axis.xy.div(extent));
  const signs = tslVec2(signNotZero(flat.x), signNotZero(flat.y));
  const folded = tslOneMinus(tslAbs(flat.yx)).mul(signs);
  return tslVec2(tslSelect(axis.zz.lessThan(NOTHING), folded, flat));
};

export const tslUnpackOctahedralToNormal = (encoded: TslInput): Vec3Expr => {
  const flat = tslVec2(encoded);
  const height = tslOneMinus(tslAbs(flat.x)).sub(tslAbs(flat.y));
  const fold = tslMax(tslNegate(height), NOTHING);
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
  return flipScreenY(tslVec2(position.xy.div(position.ww).mul(MIDPOINT).add(MIDPOINT)));
};

export const tslGetScreenPosition = (
  viewPosition: TslInput,
  projectionMatrix: TslExpr<"mat4">,
): TslExpr<"vec2"> =>
  tslGetScreenPositionFromClip(projectionMatrix.mul(tslVec4(viewPosition, WHOLE)));

const hardDisc = (spread: TslExpr<"float">): TslExpr<"float"> =>
  tslFloat(tslSelect(spread.greaterThan(WHOLE), NOTHING, WHOLE));

const softDisc = (spread: TslExpr<"float">): TslExpr<"float"> => {
  const slope = tslFloat(tslFwidth(spread));
  return tslFloat(tslSmoothstep(slope.oneMinus(), slope.add(WHOLE), spread).oneMinus());
};

export const tslShapeCircle = (coord: TslInput): TslExpr<"float"> => {
  const centered = tslVec2(coord).mul(TWICE).sub(WHOLE);
  const spread = tslFloat(tslDot(centered, centered));
  const isCovered = ensureFluent(varRefNode("float", "tsl_coverage")).greaterThan(NOTHING);
  return tslFloat(tslSelect(isCovered, softDisc(spread), hardDisc(spread)));
};
