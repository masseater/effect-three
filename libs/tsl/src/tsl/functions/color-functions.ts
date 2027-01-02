import {
  BYTE_MAX,
  COLOR_CHANNELS,
  LINEAR_TO_SRGB_THRESHOLD,
  MIDPOINT,
  NOTHING,
  SRGB_GAMMA,
  SRGB_OFFSET,
  SRGB_SCALE,
  SRGB_SLOPE,
  SRGB_TO_LINEAR_THRESHOLD,
  TWICE,
  VEC3_SIZE,
  WHOLE,
} from "@effect-three/numbers";

import type { TslInput } from "#/tsl/coerce.ts";
import { ensureFluent, tslFloat, tslVec2, tslVec3, tslVec4 } from "#/tsl/constructors.ts";
import type { TslTypeTag } from "#/tsl/contract.ts";
import type { TslExpr, Vec3Expr, Vec4Expr } from "#/tsl/fluent/index.ts";
import {
  tslCos,
  tslCross,
  tslDot,
  tslFloor,
  tslFract,
  tslMax,
  tslMin,
  tslMix,
  tslPow,
  tslSelect,
  tslSin,
  tslStep,
} from "#/tsl/math-fluent.ts";
import { tslOneMinus } from "#/tsl/math-functions.ts";
import { tslLuminance, tslScreenCoordinate } from "#/tsl/resources/index.ts";

/** @hime5 effect-three.tsl.color-functions.luminance */
const LUMINANCE = { red: 0.2126, green: 0.7152, blue: 0.0722 } as const;

/** @hime5 effect-three.tsl.color-functions.hue-axis */
const HUE_AXIS = 0.57735;

/** @hime5 effect-three.tsl.color-functions.srgb-inverse */
const SRGB_INVERSE = { scale: 0.9478672986, offset: 0.0521327014, slope: 0.0773993808 } as const;

/** @hime5 effect-three.tsl.color-functions.srgb-exponent */
const SRGB_EXPONENT = 0.41666;

/** @hime5 effect-three.tsl.color-functions.half-float-max */
const HALF_FLOAT_MAX = 65_504;

/** @hime5 effect-three.tsl.color-functions.dither-weights */
const DITHER = { x: 171, y: 231, red: 103, green: 71, blue: 97 } as const;

/** @hime5 effect-three.tsl.color-functions.cdl-options */
export interface TslCdlOptions {
  readonly slope?: TslInput;
  readonly offset?: TslInput;
  readonly power?: TslInput;
  readonly saturation?: TslInput;
}

export const tslWorkingLuminanceCoefficients = (): Vec3Expr =>
  tslVec3(LUMINANCE.red, LUMINANCE.green, LUMINANCE.blue);

const invertColor = (color: TslInput): Vec3Expr => tslVec3(tslOneMinus(tslVec3(color)));

export const tslBlendBurn = (base: TslInput, blend: TslInput): Vec3Expr => {
  const burned = tslMin(invertColor(base).div(tslVec3(blend)), WHOLE);
  return invertColor(burned);
};

export const tslBlendDodge = (base: TslInput, blend: TslInput): Vec3Expr => {
  const dodged = tslVec3(base).div(invertColor(blend));
  return tslVec3(tslMin(dodged, WHOLE));
};

export const tslBlendScreen = (base: TslInput, blend: TslInput): Vec3Expr =>
  invertColor(invertColor(base).mul(invertColor(blend)));

export const tslBlendOverlay = (base: TslInput, blend: TslInput): Vec3Expr => {
  const low = tslVec3(base).mul(TWICE).mul(tslVec3(blend));
  const high = invertColor(base).mul(TWICE).mul(invertColor(blend));
  const factor = tslStep(MIDPOINT, tslVec3(base));
  return tslVec3(tslMix(low, tslOneMinus(high), factor));
};

export const tslBlendColor = (base: TslInput, blend: TslInput): Vec4Expr => {
  const under = tslVec4(base);
  const over = tslVec4(blend);
  const rest = under.ww.mul(tslOneMinus(over.ww));
  const alpha = over.ww.add(rest);
  const color = over.xyz.mul(over.ww).add(under.xyz.mul(rest)).div(alpha);
  return tslVec4(color, alpha);
};

export const tslGrayscale = (color: TslInput, coefficients?: TslInput): TslExpr<"float"> =>
  tslLuminance(tslVec3(color), coefficients);

export const tslSaturation = (
  color: TslInput,
  adjustment: TslInput = WHOLE,
  coefficients?: TslInput,
): Vec3Expr => {
  const source = tslVec3(color);
  const gray = tslVec3(tslLuminance(source, coefficients));
  return tslVec3(tslMax(tslMix(gray, source, adjustment), NOTHING));
};

export const tslVibrance = (color: TslInput, adjustment: TslInput = NOTHING): Vec3Expr => {
  const source = tslVec3(color);
  const average = source.x.add(source.y).add(source.zz).div(COLOR_CHANNELS);
  const peak = tslMax(source.x, source.y, source.zz);
  const amount = peak.sub(average).mul(adjustment).mul(-VEC3_SIZE);
  const mixed = tslMix(source, tslVec3(peak), amount);
  return tslVec3(tslMax(mixed, NOTHING));
};

export const tslHue = (color: TslInput, adjustment: TslInput = WHOLE): Vec3Expr => {
  const source = tslVec3(color);
  const axis = tslVec3(HUE_AXIS);
  const cosine = tslCos(tslFloat(adjustment));
  const turned = tslCross(axis, source).mul(tslSin(tslFloat(adjustment)));
  const weight = tslDot(axis, source).mul(tslOneMinus(cosine));
  const along = axis.mul(weight);
  return tslVec3(tslMax(source.mul(cosine).add(turned).add(along), NOTHING));
};

export const tslPosterize = (source: TslInput, steps: TslInput): TslExpr<TslTypeTag> =>
  tslFloor(ensureFluent(source).mul(steps)).div(steps);

const gradeChannel = (graded: TslInput, power: TslInput): TslExpr<TslTypeTag> =>
  tslSelect(ensureFluent(graded).greaterThan(NOTHING), tslPow(graded, power), graded);

export const tslCdl = (color: TslInput, options: TslCdlOptions = {}): Vec4Expr => {
  const source = tslVec4(color);
  const luma = tslLuminance(source.xyz);
  const scaled = source.xyz.mul(tslVec3(options.slope ?? WHOLE));
  const graded = tslMax(scaled.add(tslVec3(options.offset ?? NOTHING)), NOTHING);
  const power = tslVec3(options.power ?? WHOLE);
  const curved = tslVec3(
    gradeChannel(graded.x, power.x),
    gradeChannel(graded.y, power.y),
    gradeChannel(graded.zz, power.zz),
  );
  const mixed = curved
    .sub(luma)
    .mul(options.saturation ?? WHOLE)
    .add(luma);
  return tslVec4(tslMax(mixed, NOTHING), source.ww);
};

export const tslSrgbTransferEotf = (color: TslInput): Vec3Expr => {
  const source = tslVec3(color);
  const curve = source.mul(SRGB_INVERSE.scale).add(SRGB_INVERSE.offset);
  const factor = tslStep(source, tslVec3(SRGB_TO_LINEAR_THRESHOLD));
  const curved = tslPow(curve, tslVec3(SRGB_GAMMA));
  return tslVec3(tslMix(curved, source.mul(SRGB_INVERSE.slope), factor));
};

export const tslSrgbTransferOetf = (color: TslInput): Vec3Expr => {
  const source = tslVec3(color);
  const curve = tslPow(source, tslVec3(SRGB_EXPONENT)).mul(SRGB_SCALE).sub(SRGB_OFFSET);
  const factor = tslStep(source, tslVec3(LINEAR_TO_SRGB_THRESHOLD));
  return tslVec3(tslMix(curve, source.mul(SRGB_SLOPE), factor));
};

export const tslPremultiplyAlpha = (color: TslInput): Vec4Expr => {
  const source = tslVec4(color);
  return tslVec4(source.xyz.mul(source.ww), source.ww);
};

export const tslUnpremultiplyAlpha = (color: TslInput): Vec4Expr => {
  const source = tslVec4(color);
  const straight = tslVec4(source.xyz.div(source.ww), source.ww);
  return tslVec4(tslSelect(source.ww.equal(NOTHING), tslVec4(NOTHING), straight));
};

export const tslSafeHalfFloat = (color: TslInput): Vec4Expr => {
  const capped = tslMin(tslVec4(color), HALF_FLOAT_MAX);
  return tslVec4(tslMax(capped, NOTHING));
};

export const tslDither = (color: TslInput): Vec4Expr => {
  const source = tslVec4(color);
  const projected = tslDot(tslVec2(DITHER.x, DITHER.y), tslScreenCoordinate().xy);
  const spread = tslVec3(projected).div(tslVec3(DITHER.red, DITHER.green, DITHER.blue));
  const noise = tslFract(spread).sub(MIDPOINT).div(BYTE_MAX);
  return tslVec4(source.xyz.add(noise), source.ww);
};
