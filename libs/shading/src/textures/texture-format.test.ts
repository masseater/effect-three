import { differs, oracleProperty, pass } from "@tanstack/oracles";
import { Option, Predicate } from "effect";
import { constantFrom, record } from "fast-check";
import {
  ByteType,
  DepthFormat,
  DepthStencilFormat,
  FloatType,
  HalfFloatType,
  IntType,
  RGBAFormat,
  RGBAIntegerFormat,
  RGBFormat,
  RGFormat,
  RGIntegerFormat,
  RedFormat,
  RedIntegerFormat,
  ShortType,
  Texture,
  UnsignedByteType,
  UnsignedInt101111Type,
  UnsignedInt248Type,
  UnsignedInt5999Type,
  UnsignedIntType,
  UnsignedShortType,
} from "three";

import { textureFormat } from "./texture-format.ts";

/** @hime5 effect-three.test.texture-format.layouts */
const LAYOUTS = {
  red: RedFormat,
  "red-integer": RedIntegerFormat,
  rg: RGFormat,
  "rg-integer": RGIntegerFormat,
  rgb: RGBFormat,
  rgba: RGBAFormat,
  "rgba-integer": RGBAIntegerFormat,
  depth: DepthFormat,
  "depth-stencil": DepthStencilFormat,
} as const;

/** @hime5 effect-three.test.texture-format.types */
const TYPES = {
  "unsigned-byte": UnsignedByteType,
  byte: ByteType,
  short: ShortType,
  "unsigned-short": UnsignedShortType,
  int: IntType,
  "unsigned-int": UnsignedIntType,
  "half-float": HalfFloatType,
  float: FloatType,
  "unsigned-int-248": UnsignedInt248Type,
  "unsigned-int-5999": UnsignedInt5999Type,
  "unsigned-int-101111": UnsignedInt101111Type,
} as const;

/** @hime5 effect-three.test.texture-format.case */
interface FormatCase {
  readonly layout: keyof typeof LAYOUTS;
  readonly type: keyof typeof TYPES;
  readonly isNormalized: boolean;
}

/** @hime5 effect-three.test.texture-format.device */
const DEVICE = { features: new Set(["texture-formats-tier1", "depth32float-stencil8"]) } as const;

/** @hime5 effect-three.test.texture-format.module */
const UTILS_MODULE = "three/src/renderers/webgpu/utils/WebGPUTextureUtils.js";

/** @hime5 effect-three.test.texture-format.utils */
const UTILS: unknown = await import(UTILS_MODULE);

const isPicker = (value: unknown): value is (source: object, device: object) => unknown =>
  Predicate.isFunction(value);

const callUpstream = (source: Readonly<Pick<Texture, "uuid">>): unknown => {
  if (Predicate.hasProperty(UTILS, "getFormat") && isPicker(UTILS.getFormat)) {
    return UTILS.getFormat(source, DEVICE);
  }
  return "three has no getFormat";
};

const upstreamFormat = ({ layout, type, isNormalized }: FormatCase): Option.Option<string> => {
  const source = Object.assign(new Texture(), {
    format: LAYOUTS[layout],
    type: TYPES[type],
    normalized: isNormalized,
  });
  return Option.liftPredicate(callUpstream(source), Predicate.isString);
};

const isSameFormat = (plan: FormatCase): boolean =>
  Option.match(upstreamFormat(plan), {
    onNone: () => true,
    onSome: (upstream) => Option.contains(textureFormat(plan), upstream),
  });

/** @hime5 effect-three.test.texture-format.seed */
const FIRST_SEED = 1;

/** @hime5 effect-three.test.texture-format.seeds */
const FIXED_SEEDS = [FIRST_SEED];

oracleProperty({
  id: "shading.textures.texture-format.matches-three",
  owns: ["src/textures/texture-format.ts#textureFormat"],
  law: {
    statement: "A layout and a type of texels name the GPU format that three picks for them",
    authority: "three@0.188.0 getFormat of WebGPUTextureUtils",
    limits: "Pairs that three refuses are not compared",
  },
  histories: {
    arbitrary: record({
      layout: constantFrom(
        "red",
        "red-integer",
        "rg",
        "rg-integer",
        "rgb",
        "rgba",
        "rgba-integer",
        "depth",
        "depth-stencil",
      ),
      type: constantFrom(
        "unsigned-byte",
        "byte",
        "short",
        "unsigned-short",
        "int",
        "unsigned-int",
        "half-float",
        "float",
        "unsigned-int-248",
        "unsigned-int-5999",
        "unsigned-int-101111",
      ),
      isNormalized: constantFrom(true, false),
    }),
    runs: 400,
    fixedSeeds: FIXED_SEEDS,
  },
  model: () => true,
  driver: (plan, observe) => {
    observe("format", isSameFormat(plan));
  },
  check: (_plan, observations, expected) => {
    for (const { checkpoint, value } of observations) {
      if (value !== expected) {
        return differs(checkpoint, "the format that three picks", value, expected) ?? pass;
      }
    }
    return pass;
  },
});
