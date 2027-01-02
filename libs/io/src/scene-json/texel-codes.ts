import { textureFormat } from "@effect-three/shading/textures";
import type { dataTexture } from "@effect-three/shading/textures";
import { Array as EffArray, Option, Record as EffRecord } from "effect";

type Format = ReturnType<typeof dataTexture>["format"];

type Reading = Required<NonNullable<Parameters<typeof textureFormat>[0]>>;

/** @hime5 effect-three.io.scene-json.texel-codes.code */
interface TexelCode {
  readonly format: number;
  readonly type: number;
  readonly normalized: boolean;
}

/** @hime5 effect-three.io.scene-json.texel-codes.layouts */
const LAYOUT_CODES: Readonly<Record<Reading["layout"], number>> = {
  rgba: 1023,
  alpha: 1021,
  rgb: 1022,
  depth: 1026,
  "depth-stencil": 1027,
  red: 1028,
  "red-integer": 1029,
  rg: 1030,
  "rg-integer": 1031,
  "rgb-integer": 1032,
  "rgba-integer": 1033,
};

/** @hime5 effect-three.io.scene-json.texel-codes.types */
const TYPE_CODES: Readonly<Record<Reading["type"], number>> = {
  "unsigned-byte": 1009,
  byte: 1010,
  short: 1011,
  "unsigned-short": 1012,
  int: 1013,
  "unsigned-int": 1014,
  float: 1015,
  "half-float": 1016,
  "unsigned-short-4444": 1017,
  "unsigned-short-5551": 1018,
  "unsigned-int-248": 1020,
  "unsigned-int-5999": 35_902,
  "unsigned-int-101111": 35_899,
};

const readingsOf = (layout: Reading["layout"]): readonly Reading[] =>
  EffArray.flatMap(EffRecord.keys(TYPE_CODES), (type) => [
    { layout, type, isNormalized: false },
    { layout, type, isNormalized: true },
  ]);

/** @hime5 effect-three.io.scene-json.texel-codes.readings */
const READINGS: readonly Reading[] = EffArray.flatMap(readingsOf)(EffRecord.keys(LAYOUT_CODES));

export const texelCodeOf = (format: Format): Option.Option<TexelCode> =>
  EffArray.findFirst(READINGS, (reading) => Option.contains(textureFormat(reading), format)).pipe(
    Option.map(({ layout, type, isNormalized }) => ({
      format: LAYOUT_CODES[layout],
      type: TYPE_CODES[type],
      normalized: isNormalized,
    })),
  );

export const formatOfTexelCode = ({ format, type, normalized }: TexelCode): Option.Option<Format> =>
  Option.gen(function* findFormat() {
    const [layout] = yield* EffRecord.findFirst(LAYOUT_CODES, (code) => code === format);
    const [element] = yield* EffRecord.findFirst(TYPE_CODES, (code) => code === type);
    return yield* textureFormat({ layout, type: element, isNormalized: normalized });
  });
