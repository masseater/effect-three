import { NOTHING, SQUARED, WHOLE } from "@effect-three/numbers";
import { Record as EffRecord } from "effect";

import type { TslInput } from "#/tsl/coerce.ts";
import { tslFloat, tslMat3, tslVec3 } from "#/tsl/constructors.ts";
import type { TslTypeTag } from "#/tsl/contract.ts";
import type { TslExpr, Vec3Expr } from "#/tsl/fluent/index.ts";
import { tslClamp, tslLog2, tslMax, tslMin, tslMix, tslPow, tslSelect } from "#/tsl/math-fluent.ts";
import { tslOneMinus, tslSaturate } from "#/tsl/math-functions.ts";

/** @hime5 effect-three.tsl.tone-functions.columns */
interface ColorColumn {
  readonly red: number;
  readonly green: number;
  readonly blue: number;
}

/** @hime5 effect-three.tsl.tone-functions.matrix */
interface ColorMatrix {
  readonly red: ColorColumn;
  readonly green: ColorColumn;
  readonly blue: ColorColumn;
}

/** @hime5 effect-three.tsl.tone-functions.cineon */
const CINEON = { toe: 0.004, slope: 6.2, low: 0.5, high: 1.7, floor: 0.06, gamma: 2.2 } as const;

/** @hime5 effect-three.tsl.tone-functions.aces */
const ACES = {
  scale: 0.6,
  top: { shift: 0.0245786, floor: 0.000090537 },
  bottom: { slope: 0.983729, shift: 0.432951, floor: 0.238081 },
} as const;

/** @hime5 effect-three.tsl.tone-functions.aces-input */
const ACES_INPUT: ColorMatrix = {
  red: { red: 0.59719, green: 0.076, blue: 0.0284 },
  green: { red: 0.35458, green: 0.90834, blue: 0.13383 },
  blue: { red: 0.04823, green: 0.01566, blue: 0.83777 },
};

/** @hime5 effect-three.tsl.tone-functions.aces-output */
const ACES_OUTPUT: ColorMatrix = {
  red: { red: 1.60475, green: -0.10208, blue: -0.00327 },
  green: { red: -0.53108, green: 1.10813, blue: -0.07276 },
  blue: { red: -0.07367, green: -0.00605, blue: 1.07602 },
};

/** @hime5 effect-three.tsl.tone-functions.srgb-to-rec2020 */
const SRGB_TO_REC2020: ColorMatrix = {
  red: { red: 0.6274, green: 0.0691, blue: 0.0164 },
  green: { red: 0.3293, green: 0.9195, blue: 0.088 },
  blue: { red: 0.0433, green: 0.0113, blue: 0.8956 },
};

/** @hime5 effect-three.tsl.tone-functions.rec2020-to-srgb */
const REC2020_TO_SRGB: ColorMatrix = {
  red: { red: 1.6605, green: -0.1246, blue: -0.0182 },
  green: { red: -0.5876, green: 1.1329, blue: -0.1006 },
  blue: { red: -0.0728, green: -0.0083, blue: 1.1187 },
};

/** @hime5 effect-three.tsl.tone-functions.agx-inset */
const AGX_INSET: ColorMatrix = {
  red: { red: 0.856627153315983, green: 0.137318972929847, blue: 0.11189821299995 },
  green: { red: 0.0951212405381588, green: 0.761241990602591, blue: 0.0767994186031903 },
  blue: { red: 0.0482516061458583, green: 0.101439036467562, blue: 0.811302368396859 },
};

/** @hime5 effect-three.tsl.tone-functions.agx-outset */
const AGX_OUTSET: ColorMatrix = {
  red: { red: 1.1271005818144368, green: -0.1413297634984383, blue: -0.14132976349843826 },
  green: { red: -0.11060664309660323, green: 1.157823702216272, blue: -0.11060664309660294 },
  blue: { red: -0.016493938717834573, green: -0.016493938717834257, blue: 1.2519364065950405 },
};

/** @hime5 effect-three.tsl.tone-functions.agx-range */
const AGX = { minEv: -12.47393, maxEv: 4.026069, floor: 1e-10, gamma: 2.2 } as const;

/** @hime5 effect-three.tsl.tone-functions.agx-contrast */
const AGX_CONTRAST = {
  sixth: 15.5,
  fifth: -40.14,
  fourth: 31.96,
  cubic: -6.868,
  square: 0.4298,
  linear: 0.1191,
  constant: -0.00232,
} as const;

/** @hime5 effect-three.tsl.tone-functions.neutral */
const NEUTRAL = { start: 0.76, desaturation: 0.15, knee: 0.08, toe: 6.25, offset: 0.04 } as const;

const columnExpr = (column: ColorColumn): Vec3Expr =>
  tslVec3(column.red, column.green, column.blue);

const mulColumns = (columns: ColorMatrix, color: TslExpr<TslTypeTag>): Vec3Expr => {
  const red = columnExpr(columns.red);
  const green = columnExpr(columns.green);
  const blue = columnExpr(columns.blue);
  return tslVec3(tslMat3(red, green, blue).mul(color));
};

const expose = (color: TslInput, exposure: TslInput): Vec3Expr =>
  tslVec3(tslVec3(color).mul(tslFloat(exposure)));

export const tslLinearToneMapping = (color: TslInput, exposure: TslInput): Vec3Expr =>
  tslVec3(tslSaturate(expose(color, exposure)));

export const tslReinhardToneMapping = (color: TslInput, exposure: TslInput): Vec3Expr => {
  const lit = expose(color, exposure);
  const compressed = lit.div(lit.add(WHOLE));
  return tslVec3(tslSaturate(compressed));
};

export const tslCineonToneMapping = (color: TslInput, exposure: TslInput): Vec3Expr => {
  const lit = tslMax(expose(color, exposure).sub(CINEON.toe), NOTHING);
  const top = lit.mul(lit.mul(CINEON.slope).add(CINEON.low));
  const bottom = lit.mul(lit.mul(CINEON.slope).add(CINEON.high)).add(CINEON.floor);
  return tslVec3(tslPow(top.div(bottom), tslVec3(CINEON.gamma)));
};

export const tslAcesFilmicToneMapping = (color: TslInput, exposure: TslInput): Vec3Expr => {
  const lit = mulColumns(ACES_INPUT, expose(color, exposure).div(ACES.scale));
  const top = lit.mul(lit.add(ACES.top.shift)).sub(ACES.top.floor);
  const bottom = lit.mul(lit.mul(ACES.bottom.slope).add(ACES.bottom.shift)).add(ACES.bottom.floor);
  const mapped = mulColumns(ACES_OUTPUT, top.div(bottom));
  return tslVec3(tslSaturate(mapped));
};

const agxContrast = (val: Vec3Expr): Vec3Expr => {
  let total = tslVec3(NOTHING);
  for (const coefficient of EffRecord.values(AGX_CONTRAST)) {
    total = tslVec3(total.mul(val).add(coefficient));
  }
  return total;
};

export const tslAgxToneMapping = (color: TslInput, exposure: TslInput): Vec3Expr => {
  const wide = mulColumns(SRGB_TO_REC2020, expose(color, exposure));
  const inset = tslMax(mulColumns(AGX_INSET, wide), AGX.floor);
  const encoded = tslLog2(inset)
    .sub(AGX.minEv)
    .div(AGX.maxEv - AGX.minEv);
  const bounded = tslVec3(tslClamp(encoded, NOTHING, WHOLE));
  const shaped = mulColumns(AGX_OUTSET, agxContrast(bounded));
  const linear = tslPow(tslMax(shaped, NOTHING), tslVec3(AGX.gamma));
  return tslVec3(tslSaturate(mulColumns(REC2020_TO_SRGB, linear)));
};

const neutralToe = (lit: Vec3Expr): TslExpr<"float"> => {
  const low = tslMin(lit.x, lit.y, lit.zz);
  const curve = low.sub(low.mul(low).mul(NEUTRAL.toe));
  return tslFloat(tslSelect(low.lessThan(NEUTRAL.knee), curve, NEUTRAL.offset));
};

export const tslNeutralToneMapping = (color: TslInput, exposure: TslInput): Vec3Expr => {
  const lit = expose(color, exposure);
  const shifted = tslVec3(lit.sub(neutralToe(lit)));
  const peak = tslFloat(tslMax(shifted.x, shifted.y, shifted.zz));
  const span = WHOLE - NEUTRAL.start;
  const rolled = tslFloat(span ** SQUARED).div(peak.add(span - NEUTRAL.start));
  const newPeak = tslFloat(tslOneMinus(rolled));
  const fade = tslOneMinus(peak.sub(newPeak).mul(NEUTRAL.desaturation).add(WHOLE).reciprocal());
  const compressed = tslMix(shifted.mul(newPeak.div(peak)), tslVec3(newPeak), fade);
  return tslVec3(tslSelect(peak.lessThan(NEUTRAL.start), shifted, compressed));
};
