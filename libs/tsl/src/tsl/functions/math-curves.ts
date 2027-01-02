import {
  FLIPPED,
  MIDPOINT,
  NOTHING,
  QUARTER_SHARE,
  TWICE,
  TWO_PI,
  VEC2_SIZE,
  VEC4_SIZE,
  WHOLE,
} from "@effect-three/numbers";
import { Predicate } from "effect";

import type { TslInput } from "#/tsl/coerce.ts";
import { ensureFluent, tslFloat, tslMat3, tslVec2, tslVec3 } from "#/tsl/constructors.ts";
import type { TslTypeTag } from "#/tsl/contract.ts";
import type { TslExpr } from "#/tsl/fluent/index.ts";
import {
  tslAbs,
  tslCos,
  tslDot,
  tslFloor,
  tslFract,
  tslMod,
  tslPow,
  tslSelect,
  tslSign,
  tslSin,
  tslSqrt,
} from "#/tsl/math-fluent.ts";
import { tslEpsilon, tslNegate, tslOneMinus, tslRound } from "#/tsl/math-functions.ts";
import { tslFn, tslLoop } from "#/tsl/scope.ts";

/** @hime5 effect-three.tsl.math-curves.rand */
const RAND = { x: 12.9898, y: 78.233, scale: 43_758.5453 } as const;

/** @hime5 effect-three.tsl.math-curves.tri-noise */
const TRI_NOISE = {
  octaves: 4,
  weight: 1.4,
  drift: 0.1,
  baseScale: 1.8,
  weightScale: 1.5,
  pointScale: 1.2,
  baseShift: 0.14,
} as const;

/** @hime5 effect-three.tsl.math-curves.golden-angle */
const GOLDEN_ANGLE = 2.399963229728653;

/** @hime5 effect-three.tsl.math-curves.remap-range */
export interface TslRemapRange {
  readonly inLow: TslInput;
  readonly inHigh: TslInput;
  readonly outLow?: TslInput;
  readonly outHigh?: TslInput;
}

export const tslParabola = (val: TslInput, power: TslInput): TslExpr<"float"> => {
  const base = tslFloat(val);
  const arch = base.mul(base.oneMinus()).mul(VEC4_SIZE);
  return tslFloat(tslPow(arch, power));
};

export const tslGain = (val: TslInput, power: TslInput): TslExpr<"float"> => {
  const base = tslFloat(val);
  const rising = tslPow(base.mul(TWICE), power).mul(MIDPOINT);
  const falling = tslPow(base.oneMinus().mul(TWICE), power).mul(MIDPOINT);
  return tslFloat(tslSelect(base.lessThan(MIDPOINT), rising, tslOneMinus(falling)));
};

export const tslPcurve = (val: TslInput, rise: TslInput, fall: TslInput): TslExpr<"float"> => {
  const base = tslFloat(val);
  const risen = tslPow(base, rise);
  const fallen = tslPow(base.oneMinus(), fall);
  const ratio = risen.div(risen.add(fallen));
  return tslFloat(tslPow(ratio, tslFloat(rise).reciprocal()));
};

export const tslSinc = (val: TslInput, frequency: TslInput): TslExpr<"float"> => {
  const phase = tslFloat(frequency).mul(val).sub(WHOLE).mul(Math.PI);
  const arg = tslAbs(phase).max(tslEpsilon());
  return tslFloat(tslSin(arg).div(arg));
};

export const tslRand = (coord: TslInput): TslExpr<"float"> => {
  const projected = tslDot(ensureFluent(coord).xy, tslVec2(RAND.x, RAND.y));
  const wave = tslSin(tslMod(projected, Math.PI)).mul(RAND.scale);
  return tslFloat(tslFract(wave));
};

const triangle = (val: TslInput): TslExpr<TslTypeTag> => tslAbs(tslFract(val).sub(MIDPOINT));

const layeredTriangle = (outer: TslExpr<TslTypeTag>, inner: TslInput): TslExpr<TslTypeTag> => {
  const shifted = outer.add(triangle(inner));
  return triangle(shifted);
};

const triangle3 = (point: TslExpr<"vec3">): TslExpr<"vec3"> =>
  tslVec3(
    layeredTriangle(point.zz, point.y),
    layeredTriangle(point.zz, point.x),
    layeredTriangle(point.y, point.x),
  );

export const tslTriNoise3D = (
  position: TslInput,
  speed: TslInput,
  time: TslInput,
): TslExpr<"float"> => {
  const build = tslFn(() => {
    const point = tslVec3(position).toVar();
    const base = tslVec3(position).toVar();
    const weight = tslFloat(TRI_NOISE.weight).toVar();
    const total = tslFloat(NOTHING).toVar();
    const drift = tslFloat(time).mul(tslFloat(speed).mul(TRI_NOISE.drift)).toVar();
    tslLoop(TRI_NOISE.octaves, () => {
      const warped = tslVec3(base.mul(TWICE)).toVar();
      point.addAssign(triangle3(warped).add(drift));
      base.mulAssign(TRI_NOISE.baseScale);
      weight.mulAssign(TRI_NOISE.weightScale);
      point.mulAssign(TRI_NOISE.pointScale);
      const inner = layeredTriangle(point.x, point.y);
      total.addAssign(triangle(point.zz.add(inner)).div(weight));
      base.addAssign(TRI_NOISE.baseShift);
    });
    return total;
  });
  return tslFloat(build());
};

export const tslOrthonormalBasis = (normal: TslInput): TslExpr<"mat3"> => {
  const axis = tslVec3(normal);
  const signZ = tslFloat(tslSelect(axis.zz.greaterThanEqual(NOTHING), WHOLE, FLIPPED));
  const scale = tslFloat(FLIPPED).div(signZ.add(axis.zz));
  const shared = axis.x.mul(axis.y).mul(scale);
  const tangent = tslVec3(
    axis.x.mul(axis.x).mul(scale).mul(signZ).add(WHOLE),
    shared.mul(signZ),
    tslNegate(axis.x.mul(signZ)),
  );
  const bitangent = tslVec3(shared, axis.y.mul(axis.y).mul(scale).add(signZ), tslNegate(axis.y));
  return tslMat3(tangent, bitangent, axis);
};

export const tslOscSine = (time: TslInput): TslExpr<TslTypeTag> =>
  tslSin(
    ensureFluent(time)
      .add(MIDPOINT + QUARTER_SHARE)
      .mul(TWO_PI),
  )
    .mul(MIDPOINT)
    .add(MIDPOINT);

export const tslOscSquare = (time: TslInput): TslExpr<TslTypeTag> => tslRound(tslFract(time));

export const tslOscTriangle = (time: TslInput): TslExpr<TslTypeTag> =>
  tslAbs(tslFract(ensureFluent(time).add(MIDPOINT)).mul(TWICE).sub(WHOLE));

const inputOr = (input: TslInput | undefined, fallback: TslInput): TslInput => {
  if (Predicate.isUndefined(input)) {
    return fallback;
  }
  return input;
};

const remapRatio = (val: TslInput, range: TslRemapRange): TslExpr<TslTypeTag> =>
  ensureFluent(val).sub(range.inLow).div(ensureFluent(range.inHigh).sub(range.inLow));

const remapOut = (ratio: TslExpr<TslTypeTag>, range: TslRemapRange): TslExpr<TslTypeTag> => {
  const outLow = inputOr(range.outLow, NOTHING);
  const outHigh = ensureFluent(inputOr(range.outHigh, WHOLE));
  return ratio.mul(outHigh.sub(outLow)).add(outLow);
};

export const tslRemap = (val: TslInput, range: TslRemapRange): TslExpr<TslTypeTag> =>
  remapOut(remapRatio(val, range), range);

export const tslRemapClamp = (val: TslInput, range: TslRemapRange): TslExpr<TslTypeTag> =>
  remapOut(remapRatio(val, range).clamp(NOTHING, WHOLE), range);

export const tslChecker = (coord: TslInput): TslExpr<"float"> => {
  const cell = tslFloor(tslVec2(coord).mul(TWICE));
  const parity = tslMod(cell.x.add(cell.y), VEC2_SIZE);
  return tslFloat(tslSign(parity));
};

export const tslVogelDiskSample = (
  index: TslInput,
  count: TslInput,
  phi: TslInput,
): TslExpr<"vec2"> => {
  const order = tslFloat(index);
  const ratio = order.add(MIDPOINT).div(tslFloat(count));
  const radius = tslSqrt(ratio);
  const theta = order.mul(GOLDEN_ANGLE).add(phi);
  return tslVec2(tslVec2(tslCos(theta), tslSin(theta)).mul(radius));
};
