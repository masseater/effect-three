import { Option, Record as EffRecord } from "effect";

import type { TextureFormat } from "#/types.ts";

import { namedFormat } from "./texel-formats.ts";

/** @hime5 effect-three.textures.texture-format.layout */
type TexelLayout =
  | "alpha"
  | "red"
  | "red-integer"
  | "rg"
  | "rg-integer"
  | "rgb"
  | "rgb-integer"
  | "rgba"
  | "rgba-integer"
  | "depth"
  | "depth-stencil";

/** @hime5 effect-three.textures.texture-format.type */
type TexelType =
  | "unsigned-byte"
  | "byte"
  | "short"
  | "unsigned-short"
  | "int"
  | "unsigned-int"
  | "half-float"
  | "float"
  | "unsigned-short-4444"
  | "unsigned-short-5551"
  | "unsigned-int-248"
  | "unsigned-int-5999"
  | "unsigned-int-101111";

/** @hime5 effect-three.textures.texture-format.options */
interface TextureFormatOptions {
  readonly layout?: TexelLayout;
  readonly type?: TexelType;
  readonly isNormalized?: boolean;
}

/** @hime5 effect-three.textures.texture-format.channel-encoding */
interface TexelNumber {
  readonly bits: number;
  readonly kind: string;
  readonly integer?: string;
  readonly normalized?: string;
}

/** @hime5 effect-three.textures.texture-format.numbers */
const NUMBERS: Readonly<Record<string, TexelNumber>> = {
  "unsigned-byte": { bits: 8, kind: "unorm", integer: "uint" },
  byte: { bits: 8, kind: "snorm", integer: "sint" },
  short: { bits: 16, kind: "sint", integer: "sint", normalized: "snorm" },
  "unsigned-short": { bits: 16, kind: "uint", integer: "uint", normalized: "unorm" },
  int: { bits: 32, kind: "sint", integer: "sint" },
  "unsigned-int": { bits: 32, kind: "uint", integer: "uint" },
  "half-float": { bits: 16, kind: "float" },
  float: { bits: 32, kind: "float" },
};

/** @hime5 effect-three.textures.texture-format.layout-shape */
interface LayoutShape {
  readonly channels: number;
  readonly isInteger?: boolean;
}

/** @hime5 effect-three.textures.texture-format.layouts */
const LAYOUTS: Readonly<Record<string, LayoutShape>> = {
  red: { channels: 1 },
  rg: { channels: 2 },
  rgb: { channels: 3 },
  rgba: { channels: 4 },
  "red-integer": { channels: 1, isInteger: true },
  "rg-integer": { channels: 2, isInteger: true },
  "rgb-integer": { channels: 3, isInteger: true },
  "rgba-integer": { channels: 4, isInteger: true },
};

/** @hime5 effect-three.textures.texture-format.special */
const SPECIAL = new Map<string, TextureFormat>([
  ["alpha:unsigned-byte", "a8unorm"],
  ["rgba:unsigned-short-4444", "rgba4unorm"],
  ["rgba:unsigned-short-5551", "rgb5a1unorm"],
  ["rgb:unsigned-int-5999", "rgb9e5ufloat"],
  ["rgb:unsigned-int-101111", "rg11b10ufloat"],
  ["depth:unsigned-short", "depth16unorm"],
  ["depth:unsigned-int", "depth24plus"],
  ["depth:float", "depth32float"],
  ["depth-stencil:unsigned-int-248", "depth24plus-stencil8"],
  ["depth-stencil:float", "depth32float-stencil8"],
]);

const kindOf = (
  { kind, integer = "", normalized = kind }: TexelNumber,
  reading: Readonly<{ isInteger: boolean; isNormalized: boolean }>,
): string => {
  if (reading.isInteger) {
    return integer;
  }
  if (reading.isNormalized) {
    return normalized;
  }
  return kind;
};

const specialFormat = (layout: string, type: string): Option.Option<TextureFormat> =>
  Option.fromUndefinedOr(SPECIAL.get(`${layout}:${type}`));

export const textureFormat = ({
  layout = "rgba",
  type = "unsigned-byte",
  isNormalized = false,
}: TextureFormatOptions = {}): Option.Option<TextureFormat> =>
  Option.orElse(specialFormat(layout, type), () =>
    Option.gen(function* plainFormat() {
      const { channels, isInteger = false } = yield* EffRecord.get(LAYOUTS, layout);
      const number = yield* EffRecord.get(NUMBERS, type);
      const kind = kindOf(number, { isInteger, isNormalized });
      return yield* namedFormat(channels, `${String(number.bits)}${kind}`);
    }),
  );
