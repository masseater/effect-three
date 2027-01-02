import { NOTHING, WHOLE } from "@effect-three/numbers";
import {
  tslAcesFilmicToneMapping,
  tslAgxToneMapping,
  tslCineonToneMapping,
  tslDither,
  tslLinearToneMapping,
  tslMin,
  tslNeutralToneMapping,
  tslPremultiplyAlpha,
  tslReinhardToneMapping,
  tslSrgbTransferOetf,
  tslToneMappingExposure,
  tslUnpremultiplyAlpha,
  tslVec3,
  tslVec4,
} from "@effect-three/tsl/tsl";

import { toneCurve } from "#/output-color/index.ts";
import type { BuiltInTone, TextureColorSpace, ToneMappingKind } from "#/types.ts";

import { resolveVec4TslExpr } from "./texture-input.ts";
import type { TslVec4Expr } from "./texture-input.ts";

type Vec3Expr = ReturnType<typeof tslVec3>;

/** @hime5 effect-three.post.render-output.tone-curve */
type ToneCurve = (rgb: Vec3Expr, exposure: ReturnType<typeof tslToneMappingExposure>) => Vec3Expr;

/** @hime5 effect-three.post.render-output.tone-curves */
const TONE_CURVES: Readonly<Record<BuiltInTone, ToneCurve>> = {
  none: (rgb) => rgb,
  linear: tslLinearToneMapping,
  reinhard: tslReinhardToneMapping,
  cineon: tslCineonToneMapping,
  "aces-filmic": tslAcesFilmicToneMapping,
  agx: tslAgxToneMapping,
  neutral: tslNeutralToneMapping,
};

/** @hime5 effect-three.post.render-output.options */
export interface RenderOutputOptions {
  readonly toneMapping?: ToneMappingKind;
  readonly outputColorSpace?: TextureColorSpace;
  readonly dithering?: boolean;
  readonly premultipliedAlpha?: boolean;
}

const encodeColor = (rgb: Vec3Expr, space: TextureColorSpace): Vec3Expr => {
  if (space === "srgb") {
    return tslVec3(tslSrgbTransferOetf(rgb.max(NOTHING)));
  }
  return rgb;
};

const ditherColor = (output: TslVec4Expr, isPremultiplied: boolean): TslVec4Expr => {
  const dithered = tslDither(output);
  if (!isPremultiplied) {
    return dithered;
  }
  return tslVec4(tslMin(dithered.xyz, dithered.ww), dithered.ww);
};

const onStraightColor = (
  source: TslVec4Expr,
  isPremultiplied: boolean,
  convert: (straight: TslVec4Expr) => TslVec4Expr,
): TslVec4Expr => {
  if (!isPremultiplied) {
    return convert(source);
  }
  return tslPremultiplyAlpha(convert(tslUnpremultiplyAlpha(source)));
};

export const tslRenderOutput = (color: unknown, options: RenderOutputOptions = {}): TslVec4Expr => {
  const { premultipliedAlpha = true, toneMapping = "none", outputColorSpace = "srgb" } = options;
  const source = resolveVec4TslExpr(color);
  const clamped = tslVec4(source.xyz, source.ww.clamp(NOTHING, WHOLE));
  const output = onStraightColor(clamped, premultipliedAlpha, (straight) => {
    const exposure = tslToneMappingExposure();
    const mapped = toneCurve(toneMapping, TONE_CURVES)(tslVec3(straight.xyz), exposure);
    return tslVec4(encodeColor(mapped, outputColorSpace), straight.ww);
  });
  if (options.dithering !== true) {
    return output;
  }
  return ditherColor(output, premultipliedAlpha);
};
