import { WHOLE } from "@effect-three/numbers";
import {
  tslAcesFilmicToneMapping,
  tslAgxToneMapping,
  tslBlendBurn,
  tslBlendColor,
  tslBlendDodge,
  tslBlendOverlay,
  tslBlendScreen,
  tslCdl,
  tslCineonToneMapping,
  tslDither,
  tslGrayscale,
  tslHue,
  tslLinearToneMapping,
  tslLogarithmicDepthToViewZ,
  tslNegate,
  tslNeutralToneMapping,
  tslOrthographicDepthToViewZ,
  tslPerspectiveDepthToViewZ,
  tslPosterize,
  tslPremultiplyAlpha,
  tslReinhardToneMapping,
  tslSafeHalfFloat,
  tslSaturation,
  tslSrgbTransferEotf,
  tslSrgbTransferOetf,
  tslUnpremultiplyAlpha,
  tslVec3,
  tslVec4,
  tslVibrance,
  tslViewZToLogarithmicDepth,
  tslViewZToOrthographicDepth,
  tslViewZToPerspectiveDepth,
  tslViewZToReversedOrthographicDepth,
  tslViewZToReversedPerspectiveDepth,
} from "@effect-three/tsl/tsl";
import {
  acesFilmicToneMapping,
  agxToneMapping,
  blendBurn,
  blendColor,
  blendDodge,
  blendOverlay,
  blendScreen,
  cdl,
  cineonToneMapping,
  dither,
  float,
  grayscale,
  hue,
  linearToneMapping,
  logarithmicDepthToViewZ,
  neutralToneMapping,
  orthographicDepthToViewZ,
  perspectiveDepthToViewZ,
  posterize,
  premultiplyAlpha,
  reinhardToneMapping,
  sRGBTransferEOTF,
  sRGBTransferOETF,
  safeHalfFloat,
  saturation,
  unpremultiplyAlpha,
  vec3,
  vec4,
  vibrance,
  viewZToLogarithmicDepth,
  viewZToOrthographicDepth,
  viewZToPerspectiveDepth,
  viewZToReversedOrthographicDepth,
  viewZToReversedPerspectiveDepth,
} from "three/tsl";

import { PORT, UPSTREAM } from "#/node-case.ts";
import type { NodeCase } from "#/node-case.ts";

/** @hime5 effect-three.pixel-match.color-cases.sample-table */
const SAMPLE = { half: 0.5, n2: 2, n10: 10 } as const;

/** @hime5 effect-three.pixel-match.color-levels */
const LEVELS = { near: 0.5, far: 20, gray: 0.3, exposure: 1.3, steps: 5, bright: 4 } as const;

/** @hime5 effect-three.pixel-match.color-cases.up-mix */
const upMix = UPSTREAM.unit.zxy;

/** @hime5 effect-three.pixel-match.color-cases.port-mix */
const portMix = tslVec3(PORT.unit.zz, PORT.unit.x, PORT.unit.y);

/** @hime5 effect-three.pixel-match.color-cases.up-near */
const upNear = float(LEVELS.near);

/** @hime5 effect-three.pixel-match.color-cases.up-far */
const upFar = float(LEVELS.far);

/** @hime5 effect-three.pixel-match.color-cases.up-view-z */
const upViewZ = UPSTREAM.uv.x.mul(SAMPLE.n10).add(WHOLE).negate();

/** @hime5 effect-three.pixel-match.color-cases.port-view-z */
const portViewZ = tslNegate(PORT.uv.x.mul(SAMPLE.n10).add(WHOLE));

const portRange = { near: LEVELS.near, far: LEVELS.far };

/** @hime5 effect-three.pixel-match.color-cases.up-bright */
const upBright = UPSTREAM.unit.mul(LEVELS.bright);

/** @hime5 effect-three.pixel-match.color-cases.port-bright */
const portBright = PORT.unit.mul(LEVELS.bright);

/** @hime5 effect-three.pixel-match.color-cases.up-exposure */
const upExposure = float(LEVELS.exposure);

/** @hime5 effect-three.pixel-match.blend-cases */
const BLEND_CASES: readonly NodeCase[] = [
  {
    name: "blendBurn",
    upstream: blendBurn(UPSTREAM.unit, upMix),
    port: tslBlendBurn(PORT.unit, portMix),
  },
  {
    name: "blendDodge",
    upstream: blendDodge(UPSTREAM.unit, upMix),
    port: tslBlendDodge(PORT.unit, portMix),
  },
  {
    name: "blendScreen",
    upstream: blendScreen(UPSTREAM.unit, upMix),
    port: tslBlendScreen(PORT.unit, portMix),
  },
  {
    name: "blendOverlay",
    upstream: blendOverlay(UPSTREAM.unit, upMix),
    port: tslBlendOverlay(PORT.unit, portMix),
  },
  {
    name: "blendColor",
    upstream: blendColor(UPSTREAM.alpha, vec4(upMix, LEVELS.gray)).rgb,
    port: tslBlendColor(PORT.alpha, tslVec4(portMix, LEVELS.gray)).rgb,
  },
  {
    name: "premultiplyAlpha",
    upstream: premultiplyAlpha(UPSTREAM.alpha).rgb,
    port: tslPremultiplyAlpha(PORT.alpha).rgb,
  },
  {
    name: "unpremultiplyAlpha",
    upstream: unpremultiplyAlpha(UPSTREAM.alpha).rgb,
    port: tslUnpremultiplyAlpha(PORT.alpha).rgb,
  },
  {
    name: "safeHalfFloat",
    upstream: safeHalfFloat(vec4(UPSTREAM.signed, WHOLE)).rgb,
    port: tslSafeHalfFloat(tslVec4(PORT.signed, WHOLE)).rgb,
  },
  {
    name: "dither",
    upstream: dither(UPSTREAM.alpha).rgb,
    port: tslDither(PORT.alpha).rgb,
  },
];

/** @hime5 effect-three.pixel-match.adjust-cases */
const ADJUST_CASES: readonly NodeCase[] = [
  {
    name: "grayscale",
    upstream: grayscale(UPSTREAM.unit),
    port: tslGrayscale(PORT.unit),
  },
  {
    name: "saturation",
    upstream: saturation(UPSTREAM.unit, float(SAMPLE.n2)),
    port: tslSaturation(PORT.unit, SAMPLE.n2),
  },
  {
    name: "vibrance",
    upstream: vibrance(UPSTREAM.unit, float(SAMPLE.half)),
    port: tslVibrance(PORT.unit, SAMPLE.half),
  },
  {
    name: "hue",
    upstream: hue(UPSTREAM.unit, float(WHOLE)),
    port: tslHue(PORT.unit, WHOLE),
  },
  {
    name: "posterize",
    upstream: posterize(UPSTREAM.unit, LEVELS.steps),
    port: tslPosterize(PORT.unit, LEVELS.steps),
  },
  {
    name: "cdl",
    upstream: cdl(
      vec4(UPSTREAM.unit, WHOLE),
      vec3(LEVELS.exposure),
      vec3(-LEVELS.gray),
      vec3(SAMPLE.n2),
      float(SAMPLE.half),
    ).rgb,
    port: tslCdl(tslVec4(PORT.unit, WHOLE), {
      slope: LEVELS.exposure,
      offset: -LEVELS.gray,
      power: 2,
      saturation: 0.5,
    }).rgb,
  },
  {
    name: "sRGBTransferEOTF",
    upstream: sRGBTransferEOTF(UPSTREAM.unit),
    port: tslSrgbTransferEotf(PORT.unit),
  },
  {
    name: "sRGBTransferOETF",
    upstream: sRGBTransferOETF(UPSTREAM.unit),
    port: tslSrgbTransferOetf(PORT.unit),
  },
];

/** @hime5 effect-three.pixel-match.tone-cases */
const TONE_CASES: readonly NodeCase[] = [
  {
    name: "linearToneMapping",
    upstream: linearToneMapping(upBright, upExposure),
    port: tslLinearToneMapping(portBright, LEVELS.exposure),
  },
  {
    name: "reinhardToneMapping",
    upstream: reinhardToneMapping(upBright, upExposure),
    port: tslReinhardToneMapping(portBright, LEVELS.exposure),
  },
  {
    name: "cineonToneMapping",
    upstream: cineonToneMapping(upBright, upExposure),
    port: tslCineonToneMapping(portBright, LEVELS.exposure),
  },
  {
    name: "acesFilmicToneMapping",
    upstream: acesFilmicToneMapping(upBright, upExposure),
    port: tslAcesFilmicToneMapping(portBright, LEVELS.exposure),
  },
  {
    name: "agxToneMapping",
    upstream: agxToneMapping(upBright, upExposure),
    port: tslAgxToneMapping(portBright, LEVELS.exposure),
  },
  {
    name: "neutralToneMapping",
    upstream: neutralToneMapping(upBright, upExposure),
    port: tslNeutralToneMapping(portBright, LEVELS.exposure),
  },
];

/** @hime5 effect-three.pixel-match.depth-cases */
const DEPTH_CASES: readonly NodeCase[] = [
  {
    name: "viewZToOrthographicDepth",
    upstream: viewZToOrthographicDepth(upViewZ, upNear, upFar),
    port: tslViewZToOrthographicDepth(portViewZ, portRange),
  },
  {
    name: "viewZToReversedOrthographicDepth",
    upstream: viewZToReversedOrthographicDepth(upViewZ, upNear, upFar),
    port: tslViewZToReversedOrthographicDepth(portViewZ, portRange),
  },
  {
    name: "viewZToPerspectiveDepth",
    upstream: viewZToPerspectiveDepth(upViewZ, upNear, upFar),
    port: tslViewZToPerspectiveDepth(portViewZ, portRange),
  },
  {
    name: "viewZToReversedPerspectiveDepth",
    upstream: viewZToReversedPerspectiveDepth(upViewZ, upNear, upFar),
    port: tslViewZToReversedPerspectiveDepth(portViewZ, portRange),
  },
  {
    name: "viewZToLogarithmicDepth",
    upstream: viewZToLogarithmicDepth(upViewZ, upNear, upFar),
    port: tslViewZToLogarithmicDepth(portViewZ, portRange),
  },
  {
    name: "logarithmicDepthToViewZ",
    upstream: logarithmicDepthToViewZ(UPSTREAM.uv.x, upNear, upFar).div(-LEVELS.far),
    port: tslLogarithmicDepthToViewZ(PORT.uv.x, portRange).div(-LEVELS.far),
  },
  {
    name: "orthographicDepthToViewZ",
    upstream: orthographicDepthToViewZ(UPSTREAM.uv.x, upNear, upFar).div(-LEVELS.far),
    port: tslOrthographicDepthToViewZ(PORT.uv.x, portRange).div(-LEVELS.far),
  },
  {
    name: "perspectiveDepthToViewZ",
    upstream: perspectiveDepthToViewZ(UPSTREAM.uv.x, upNear, upFar).div(-LEVELS.far),
    port: tslPerspectiveDepthToViewZ(PORT.uv.x, portRange).div(-LEVELS.far),
  },
];

/** @hime5 effect-three.pixel-match.color-cases */
export const COLOR_CASES: readonly NodeCase[] = [
  ...BLEND_CASES,
  ...ADJUST_CASES,
  ...TONE_CASES,
  ...DEPTH_CASES,
];
