import {
  COLUMN_Y_ROW_W,
  COLUMN_Y_ROW_X,
  COLUMN_Y_ROW_Y,
  COLUMN_Y_ROW_Z,
  COLUMN_Z_ROW_X,
  NOTHING,
  STEP,
  WHOLE,
  W_OFFSET,
  X_OFFSET,
  Y_OFFSET,
  Z_OFFSET,
} from "@effect-three/numbers";
import { evalAst, tslVec3 } from "@effect-three/tsl/tsl";
import { Number as EffNumber, Predicate } from "effect";

import type { BuiltInTone, CustomTone, Mat3, RgbColor, ToneMappingKind } from "#/types.ts";

import {
  ACES_INPUT_MAT,
  ACES_OUTPUT_MAT,
  AGX_INSET_MAT,
  AGX_OUTSET_MAT,
  REC2020_TO_SRGB,
  SRGB_TO_REC2020,
} from "./tone-mapping-matrices.ts";

/** @hime5 effect-three.renderer.tone-mapping.cineon-toe */
const CINEON_TOE = 0.004;

/** @hime5 effect-three.renderer.tone-mapping.cineon-a */
const CINEON_A = 6.2;

/** @hime5 effect-three.renderer.tone-mapping.cineon-b */
const CINEON_B = 0.5;

/** @hime5 effect-three.renderer.tone-mapping.cineon-c */
const CINEON_C = 1.7;

/** @hime5 effect-three.renderer.tone-mapping.cineon-d */
const CINEON_D = 0.06;

/** @hime5 effect-three.renderer.tone-mapping.gamma */
const FILMIC_GAMMA = 2.2;

/** @hime5 effect-three.renderer.tone-mapping.aces-scale */
const ACES_EXPOSURE_SCALE = 0.6;

/** @hime5 effect-three.renderer.tone-mapping.aces-a0 */
const ACES_A0 = 0.0245786;

/** @hime5 effect-three.renderer.tone-mapping.aces-a1 */
const ACES_A1 = 0.000090537;

/** @hime5 effect-three.renderer.tone-mapping.aces-b0 */
const ACES_B0 = 0.983729;

/** @hime5 effect-three.renderer.tone-mapping.aces-b1 */
const ACES_B1 = 0.432951;

/** @hime5 effect-three.renderer.tone-mapping.aces-b2 */
const ACES_B2 = 0.238081;

/** @hime5 effect-three.renderer.tone-mapping.agx-min-ev */
const AGX_MIN_EV = -12.47393;

/** @hime5 effect-three.renderer.tone-mapping.agx-max-ev */
const AGX_MAX_EV = 4.026069;

/** @hime5 effect-three.renderer.tone-mapping.agx-log-eps */
const AGX_LOG_EPS = 1e-10;

/** @hime5 effect-three.renderer.tone-mapping.neutral-start */
const NEUTRAL_START = 0.76;

/** @hime5 effect-three.renderer.tone-mapping.neutral-desat */
const NEUTRAL_DESAT = 0.15;

/** @hime5 effect-three.renderer.tone-mapping.neutral-knee */
const NEUTRAL_KNEE = 0.08;

/** @hime5 effect-three.renderer.tone-mapping.neutral-k2 */
const NEUTRAL_K2 = 6.25;

/** @hime5 effect-three.renderer.tone-mapping.neutral-bias */
const NEUTRAL_BIAS = 0.04;

/** @hime5 effect-three.renderer.tone-mapping.agx-c6 */
const AGX_C6 = 15.5;

/** @hime5 effect-three.renderer.tone-mapping.agx-c5 */
const AGX_C5 = -40.14;

/** @hime5 effect-three.renderer.tone-mapping.agx-c4 */
const AGX_C4 = 31.96;

/** @hime5 effect-three.renderer.tone-mapping.agx-c3 */
const AGX_C3 = -6.868;

/** @hime5 effect-three.renderer.tone-mapping.agx-c2 */
const AGX_C2 = 0.4298;

/** @hime5 effect-three.renderer.tone-mapping.agx-c1 */
const AGX_C1 = 0.1191;

/** @hime5 effect-three.renderer.tone-mapping.agx-c0 */
const AGX_C0 = -0.00232;

const saturate = (val: number): number => EffNumber.clamp(val, { minimum: 0, maximum: 1 });

const scaleRgb = (color: RgbColor, factor: number): RgbColor => ({
  red: color.red * factor,
  green: color.green * factor,
  blue: color.blue * factor,
});

const saturateRgb = (color: RgbColor): RgbColor => ({
  red: saturate(color.red),
  green: saturate(color.green),
  blue: saturate(color.blue),
});

const mulMat3Rgb = (mat: Mat3, color: RgbColor): RgbColor => ({
  red: mat[X_OFFSET] * color.red + mat[W_OFFSET] * color.green + mat[COLUMN_Y_ROW_Z] * color.blue,
  green:
    mat[Y_OFFSET] * color.red +
    mat[COLUMN_Y_ROW_X] * color.green +
    mat[COLUMN_Y_ROW_W] * color.blue,
  blue:
    mat[Z_OFFSET] * color.red +
    mat[COLUMN_Y_ROW_Y] * color.green +
    mat[COLUMN_Z_ROW_X] * color.blue,
});

export const linearToneMapping = (color: RgbColor, exposure = WHOLE): RgbColor =>
  saturateRgb(scaleRgb(color, exposure));

export const reinhardToneMapping = (color: RgbColor, exposure = WHOLE): RgbColor => {
  const scaled = scaleRgb(color, exposure);
  return saturateRgb({
    red: scaled.red / (STEP + scaled.red),
    green: scaled.green / (STEP + scaled.green),
    blue: scaled.blue / (STEP + scaled.blue),
  });
};

const cineonChannel = (val: number): number => {
  const shifted = Math.max(NOTHING, val - CINEON_TOE);
  const num = shifted * (CINEON_A * shifted + CINEON_B);
  const den = shifted * (CINEON_A * shifted + CINEON_C) + CINEON_D;
  return (num / den) ** FILMIC_GAMMA;
};

export const cineonToneMapping = (color: RgbColor, exposure = WHOLE): RgbColor => {
  const scaled = scaleRgb(color, exposure);
  return {
    red: cineonChannel(scaled.red),
    green: cineonChannel(scaled.green),
    blue: cineonChannel(scaled.blue),
  };
};

const rrtAndOdtChannel = (val: number): number => {
  const num = val * (val + ACES_A0) - ACES_A1;
  const den = val * (ACES_B0 * val + ACES_B1) + ACES_B2;
  return num / den;
};

export const acesFilmicToneMapping = (color: RgbColor, exposure = WHOLE): RgbColor => {
  const input = mulMat3Rgb(ACES_INPUT_MAT, scaleRgb(color, exposure / ACES_EXPOSURE_SCALE));
  const fitted: RgbColor = {
    red: rrtAndOdtChannel(input.red),
    green: rrtAndOdtChannel(input.green),
    blue: rrtAndOdtChannel(input.blue),
  };
  return saturateRgb(mulMat3Rgb(ACES_OUTPUT_MAT, fitted));
};

const agxPolyChannel = (raw: number): number => {
  const val = saturate(raw);
  const sq = val * val;
  const quad = sq * sq;
  return (
    AGX_C6 * quad * sq +
    AGX_C5 * quad * val +
    AGX_C4 * quad +
    AGX_C3 * sq * val +
    AGX_C2 * sq +
    AGX_C1 * val +
    AGX_C0
  );
};

const agxEncodeChannel = (val: number): number =>
  (Math.log2(Math.max(val, AGX_LOG_EPS)) - AGX_MIN_EV) / (AGX_MAX_EV - AGX_MIN_EV);

const agxLinearize = (val: number): number => Math.max(NOTHING, val) ** FILMIC_GAMMA;

export const agxToneMapping = (color: RgbColor, exposure = WHOLE): RgbColor => {
  const inset = mulMat3Rgb(AGX_INSET_MAT, mulMat3Rgb(SRGB_TO_REC2020, scaleRgb(color, exposure)));
  const sigmoid: RgbColor = {
    red: agxPolyChannel(agxEncodeChannel(inset.red)),
    green: agxPolyChannel(agxEncodeChannel(inset.green)),
    blue: agxPolyChannel(agxEncodeChannel(inset.blue)),
  };
  const outset = mulMat3Rgb(AGX_OUTSET_MAT, sigmoid);
  const lin: RgbColor = {
    red: agxLinearize(outset.red),
    green: agxLinearize(outset.green),
    blue: agxLinearize(outset.blue),
  };
  return saturateRgb(mulMat3Rgb(REC2020_TO_SRGB, lin));
};

const neutralOffset = (low: number): number => {
  if (low < NEUTRAL_KNEE) {
    return low - NEUTRAL_K2 * low * low;
  }
  return NEUTRAL_BIAS;
};

const neutralCompress = (shifted: RgbColor, peak: number): RgbColor => {
  const span = WHOLE - NEUTRAL_START;
  const newPeak = WHOLE - (span * span) / (peak + span - NEUTRAL_START);
  const desat = WHOLE - WHOLE / (NEUTRAL_DESAT * (peak - newPeak) + WHOLE);
  const scaled = scaleRgb(shifted, newPeak / peak);
  return {
    red: scaled.red + (newPeak - scaled.red) * desat,
    green: scaled.green + (newPeak - scaled.green) * desat,
    blue: scaled.blue + (newPeak - scaled.blue) * desat,
  };
};

export const neutralToneMapping = (color: RgbColor, exposure = WHOLE): RgbColor => {
  const scaled = scaleRgb(color, exposure);
  const offset = neutralOffset(Math.min(scaled.red, Math.min(scaled.green, scaled.blue)));
  const shifted: RgbColor = {
    red: scaled.red - offset,
    green: scaled.green - offset,
    blue: scaled.blue - offset,
  };
  const peak = Math.max(shifted.red, Math.max(shifted.green, shifted.blue));
  if (peak < NEUTRAL_START) {
    return shifted;
  }
  return neutralCompress(shifted, peak);
};

/** @hime5 effect-three.renderer.tone-mapping.table */
const TONE_MAP_TABLE: Readonly<Record<BuiltInTone, (color: RgbColor, exp: number) => RgbColor>> = {
  none: (color) => color,
  linear: linearToneMapping,
  reinhard: reinhardToneMapping,
  cineon: cineonToneMapping,
  "aces-filmic": acesFilmicToneMapping,
  agx: agxToneMapping,
  neutral: neutralToneMapping,
};

const shadeCustom = (
  { curve }: CustomTone,
  { red, green, blue }: RgbColor,
  exposure: number,
): RgbColor => {
  const shaded = curve(tslVec3(red, green, blue), exposure);
  const [redOut = red, greenOut = green, blueOut = blue] = evalAst(shaded.ast);
  return { red: redOut, green: greenOut, blue: blueOut };
};

export const applyToneMapping = (
  kind: ToneMappingKind,
  color: RgbColor,
  exposure = WHOLE,
): RgbColor => {
  const light = Math.max(NOTHING, exposure);
  if (Predicate.isString(kind)) {
    return TONE_MAP_TABLE[kind](color, light);
  }
  return shadeCustom(kind, color, light);
};
