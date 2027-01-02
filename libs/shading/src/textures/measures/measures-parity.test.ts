import { differs, oracleProperty, pass } from "@tanstack/oracles";
import { Array as EffArray, pipe } from "effect";
import { constantFrom, integer, record } from "fast-check";
import {
  AlphaFormat,
  ByteType,
  FloatType,
  HalfFloatType,
  RED_GREEN_RGTC2_Format,
  RED_RGTC1_Format,
  RGBAFormat,
  RGBAIntegerFormat,
  RGBA_ASTC_10x8_Format,
  RGBA_ASTC_5x4_Format,
  RGBA_BPTC_Format,
  RGBA_PVRTC_2BPPV1_Format,
  RGBA_PVRTC_4BPPV1_Format,
  RGBA_S3TC_DXT1_Format,
  RGBFormat,
  RGB_ETC2_Format,
  RGFormat,
  RG11_EAC_Format,
  RedFormat,
  RedIntegerFormat,
  Texture,
  TextureUtils,
  UnsignedByteType,
  UnsignedInt101111Type,
  UnsignedInt5999Type,
  UnsignedIntType,
  UnsignedShort4444Type,
  UnsignedShort5551Type,
} from "three";

import { fitTexture } from "./fit-texture.ts";
import { textureByteLength } from "./texture-bytes.ts";

/** @hime5 effect-three.test.measures.plan */
const PLAN = { runs: 300, side: 64, grain: 8, doubling: 2, doublings: 6, slack: 1e-9 } as const;

/** @hime5 effect-three.test.measures.formats */
const FORMATS = {
  a8unorm: [AlphaFormat, UnsignedByteType],
  r8unorm: [RedFormat, UnsignedByteType],
  r32uint: [RedIntegerFormat, UnsignedIntType],
  rg16float: [RGFormat, HalfFloatType],
  rgb32float: [RGBFormat, FloatType],
  rgba8snorm: [RGBAFormat, ByteType],
  rgba8uint: [RGBAIntegerFormat, UnsignedByteType],
  rgba4unorm: [RGBAFormat, UnsignedShort4444Type],
  rgb5a1unorm: [RGBAFormat, UnsignedShort5551Type],
  rgb9e5ufloat: [RGBFormat, UnsignedInt5999Type],
  rg11b10ufloat: [RGBFormat, UnsignedInt101111Type],
  "bc1-rgba-unorm": [RGBA_S3TC_DXT1_Format, UnsignedByteType],
  "bc4-r-unorm": [RED_RGTC1_Format, UnsignedByteType],
  "bc5-rg-unorm": [RED_GREEN_RGTC2_Format, UnsignedByteType],
  "bc7-rgba-unorm": [RGBA_BPTC_Format, UnsignedByteType],
  "etc2-rgb8unorm": [RGB_ETC2_Format, UnsignedByteType],
  "eac-rg11unorm": [RG11_EAC_Format, UnsignedByteType],
  "astc-5x4-unorm": [RGBA_ASTC_5x4_Format, UnsignedByteType],
  "astc-10x8-unorm": [RGBA_ASTC_10x8_Format, UnsignedByteType],
} as const;

/** @hime5 effect-three.test.measures.compared-formats */
const COMPARED_FORMATS = [
  "a8unorm",
  "r8unorm",
  "r32uint",
  "rg16float",
  "rgb32float",
  "rgba8snorm",
  "rgba8uint",
  "rgba4unorm",
  "rgb5a1unorm",
  "rgb9e5ufloat",
  "rg11b10ufloat",
  "bc1-rgba-unorm",
  "bc4-r-unorm",
  "bc5-rg-unorm",
  "bc7-rgba-unorm",
  "etc2-rgb8unorm",
  "eac-rg11unorm",
  "astc-5x4-unorm",
  "astc-10x8-unorm",
] as const;

/** @hime5 effect-three.test.measures.compared-pvrtc */
const COMPARED_PVRTC = ["pvrtc1-2bpp-rgba-unorm", "pvrtc1-4bpp-rgba-unorm"] as const;

/** @hime5 effect-three.test.measures.pvrtc */
const PVRTC = {
  "pvrtc1-2bpp-rgba-unorm": RGBA_PVRTC_2BPPV1_Format,
  "pvrtc1-4bpp-rgba-unorm": RGBA_PVRTC_4BPPV1_Format,
} as const;

/** @hime5 effect-three.test.measures.fits */
const FITS = ["contain", "cover", "fill"] as const;

/** @hime5 effect-three.test.measures.seed */
const FIRST_SEED = 1;

/** @hime5 effect-three.test.measures.seeds */
const FIXED_SEEDS = [FIRST_SEED];

/** @hime5 shading.textures.measures.measures-parity-test.side */
const side = integer({ min: 1, max: PLAN.side });

/** @hime5 shading.textures.measures.measures-parity-test.power */
const power = integer({ min: 0, max: PLAN.doublings }).map((step) => PLAN.doubling ** step);

/** @hime5 effect-three.test.measures.fit-case */
interface FitCase {
  readonly fit: (typeof FITS)[number];
  readonly width: number;
  readonly height: number;
  readonly aspect: number;
}

const placedLikeThree = (map: Texture, { fit, aspect }: FitCase): readonly number[] => {
  if (fit === "contain") {
    TextureUtils.contain(map, aspect);
  } else if (fit === "cover") {
    TextureUtils.cover(map, aspect);
  } else {
    TextureUtils.fill(map);
  }
  return [map.repeat.x, map.repeat.y, map.offset.x, map.offset.y];
};

const upstreamPlacement = (plan: FitCase): readonly number[] => {
  const { width, height } = plan;
  return placedLikeThree(new Texture({ width, height }), plan);
};

const ownPlacement = (plan: FitCase): readonly number[] => {
  const { repeat, offset } = fitTexture(plan, plan);
  return [repeat.x, repeat.y, offset.x, offset.y];
};

const isSamePlacement = (plan: FitCase): boolean => {
  const own = ownPlacement(plan);
  return pipe(
    upstreamPlacement(plan),
    EffArray.every((value, index) => Math.abs((own[index] ?? Number.NaN) - value) <= PLAN.slack),
  );
};

oracleProperty({
  id: "effect-three.textures.fit-like-three",
  owns: ["src/textures/measures/fit-texture.ts#fitTexture"],
  law: {
    statement: "A picture fits a frame with the repeat and the offset that three sets.",
    authority: "three@0.188.0 TextureUtils.contain, cover and fill",
    limits: "The picture has a size above zero.",
  },
  histories: {
    arbitrary: record({
      fit: constantFrom(...FITS),
      width: side,
      height: side,
      aspect: integer({ min: 1, max: PLAN.side }).map((step) => step / PLAN.grain),
    }),
    runs: PLAN.runs,
    fixedSeeds: FIXED_SEEDS,
  },
  model: () => true,
  driver: (plan, observe) => {
    observe(plan.fit, isSamePlacement(plan));
  },
  check: (_plan, observations, expected) => {
    for (const { checkpoint, value } of observations) {
      if (value !== expected) {
        return differs(checkpoint, "three placement", value, expected) ?? pass;
      }
    }
    return pass;
  },
});

oracleProperty({
  id: "effect-three.textures.bytes-like-three",
  owns: ["src/textures/measures/texture-bytes.ts#textureByteLength"],
  law: {
    statement: "A texture takes as many bytes as three counts for the same size and format.",
    authority: "three@0.188.0 TextureUtils.getByteLength",
    limits: "Depth formats are left out because three refuses them.",
  },
  histories: {
    arbitrary: record({
      format: constantFrom(...COMPARED_FORMATS),
      width: side,
      height: side,
    }),
    runs: PLAN.runs,
    fixedSeeds: FIXED_SEEDS,
  },
  model: () => true,
  driver: (plan, observe) => {
    const { format, width, height } = plan;
    const [layout, type] = FORMATS[format];
    const upstream = TextureUtils.getByteLength(width, height, layout, type);
    observe(format, textureByteLength(format, plan) === upstream);
  },
  check: (_plan, observations, expected) => {
    for (const { checkpoint, value } of observations) {
      if (value !== expected) {
        return differs(checkpoint, "three byte count", value, expected) ?? pass;
      }
    }
    return pass;
  },
});

oracleProperty({
  id: "effect-three.textures.pvrtc-bytes-like-three",
  owns: ["src/textures/measures/texture-bytes.ts#textureByteLength"],
  law: {
    statement: "A PVRTC texture takes as many bytes as three counts, also below its smallest size.",
    authority: "three@0.188.0 TextureUtils.getByteLength",
    limits: "The sides are powers of two because PVRTC allows no others.",
  },
  histories: {
    arbitrary: record({
      format: constantFrom(...COMPARED_PVRTC),
      width: power,
      height: power,
    }),
    runs: PLAN.runs,
    fixedSeeds: FIXED_SEEDS,
  },
  model: () => true,
  driver: (plan, observe) => {
    const { format, width, height } = plan;
    const upstream = TextureUtils.getByteLength(width, height, PVRTC[format], UnsignedByteType);
    observe(format, textureByteLength(format, plan) === upstream);
  },
  check: (_plan, observations, expected) => {
    for (const { checkpoint, value } of observations) {
      if (value !== expected) {
        return differs(checkpoint, "three byte count", value, expected) ?? pass;
      }
    }
    return pass;
  },
});
