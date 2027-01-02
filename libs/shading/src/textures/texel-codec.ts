import {
  BYTE_MAX,
  NOTHING,
  STEP,
  WHOLE,
  W_OFFSET,
  X_OFFSET,
  Y_OFFSET,
  Z_OFFSET,
} from "@effect-three/numbers";
import { Number as EffNumber, Option } from "effect";

import type { TexelElement, TextureDataArray, TextureFormat } from "#/types.ts";

import { fromHalfFloat, toHalfFloat } from "./half-float.ts";
import { isPackedFormat, unpackTexel } from "./packed-texels.ts";
import type { TexelRgba } from "./packed-texels.ts";
import { texelFormat } from "./texel-formats.ts";

/** @hime5 effect-three.textures.texel-codec.limits */
const LIMITS = { byte: 127, word: 65_535, short: 32_767 } as const;

/** @hime5 effect-three.textures.texel-codec.element */
interface ElementCodec {
  readonly tag: TextureDataArray[typeof Symbol.toStringTag];
  readonly make: (length: number) => TextureDataArray;
  readonly view: (bytes: Uint8Array<ArrayBuffer>) => TextureDataArray;
  readonly decode: (value: number) => number;
  readonly encode: (value: number) => number;
}

const same = (value: number): number => value;

const unormCodec = (top: number): Pick<ElementCodec, "decode" | "encode"> => ({
  decode: (value) => value / top,
  encode: (value) => Math.round(EffNumber.clamp(value, { minimum: 0, maximum: 1 }) * top),
});

const snormCodec = (top: number): Pick<ElementCodec, "decode" | "encode"> => ({
  decode: (value) => Math.max(-WHOLE, value / top),
  encode: (value) => Math.round(EffNumber.clamp(value, { minimum: -WHOLE, maximum: 1 }) * top),
});

/** @hime5 effect-three.textures.texel-codec.integers */
const AS_IS = { decode: same, encode: same } as const;

/** @hime5 effect-three.textures.texel-codec.bytes */
const BYTES: Omit<ElementCodec, "decode" | "encode"> = {
  tag: "Uint8Array",
  make: (length) => new Uint8Array(length),
  view: (bytes) => bytes,
};

/** @hime5 effect-three.textures.texel-codec.signed-bytes */
const SIGNED_BYTES: Omit<ElementCodec, "decode" | "encode"> = {
  tag: "Int8Array",
  make: (length) => new Int8Array(length),
  view: ({ buffer }) => new Int8Array(buffer),
};

/** @hime5 effect-three.textures.texel-codec.words */
const WORDS: Omit<ElementCodec, "decode" | "encode"> = {
  tag: "Uint16Array",
  make: (length) => new Uint16Array(length),
  view: ({ buffer }) => new Uint16Array(buffer),
};

/** @hime5 effect-three.textures.texel-codec.signed-words */
const SIGNED_WORDS: Omit<ElementCodec, "decode" | "encode"> = {
  tag: "Int16Array",
  make: (length) => new Int16Array(length),
  view: ({ buffer }) => new Int16Array(buffer),
};

/** @hime5 effect-three.textures.texel-codec.table */
const CODECS: Readonly<Record<TexelElement, ElementCodec>> = {
  "8unorm": { ...BYTES, ...unormCodec(BYTE_MAX) },
  "8snorm": { ...SIGNED_BYTES, ...snormCodec(LIMITS.byte) },
  "8uint": { ...BYTES, ...AS_IS },
  "8sint": { ...SIGNED_BYTES, ...AS_IS },
  "16unorm": { ...WORDS, ...unormCodec(LIMITS.word) },
  "16snorm": { ...SIGNED_WORDS, ...snormCodec(LIMITS.short) },
  "16uint": { ...WORDS, ...AS_IS },
  "16sint": { ...SIGNED_WORDS, ...AS_IS },
  "16float": { ...WORDS, decode: fromHalfFloat, encode: toHalfFloat },
  "32uint": {
    ...AS_IS,
    tag: "Uint32Array",
    make: (length) => new Uint32Array(length),
    view: ({ buffer }) => new Uint32Array(buffer),
  },
  "32sint": {
    ...AS_IS,
    tag: "Int32Array",
    make: (length) => new Int32Array(length),
    view: ({ buffer }) => new Int32Array(buffer),
  },
  "32float": {
    ...AS_IS,
    tag: "Float32Array",
    make: (length) => new Float32Array(length),
    view: ({ buffer }) => new Float32Array(buffer),
  },
};

const codecOf = (format: TextureFormat): Option.Option<ElementCodec> =>
  texelFormat(format).element.pipe(Option.map((element) => CODECS[element]));

const isTextureBytes = (raw: TextureDataArray): raw is Uint8Array | Uint8ClampedArray =>
  raw instanceof Uint8Array || raw instanceof Uint8ClampedArray;

const sourceScale = (raw: TextureDataArray, element: TexelElement): number => {
  if (raw instanceof Uint16Array && element === "8unorm") {
    return LIMITS.word;
  }
  return WHOLE;
};

const nativeTexels = (raw: TextureDataArray, element: TexelElement): TextureDataArray => {
  const codec = CODECS[element];
  if (raw[Symbol.toStringTag] === codec.tag) {
    return raw;
  }
  if (isTextureBytes(raw)) {
    return codec.view(Uint8Array.from(raw));
  }
  const scale = sourceScale(raw, element);
  const out = codec.make(raw.length);
  for (const [idx, value] of raw.entries()) {
    out[idx] = codec.encode(value / scale);
  }
  return out;
};

const decodeChannels = (
  data: TextureDataArray,
  start: number,
  { channels, codec }: Readonly<{ channels: number; codec: ElementCodec }>,
): TexelRgba => {
  const channelAt = (channel: number, missing: number): number => {
    if (channel >= channels) {
      return missing;
    }
    return codec.decode(data[start + channel] ?? NOTHING);
  };
  return [
    channelAt(X_OFFSET, X_OFFSET),
    channelAt(Y_OFFSET, X_OFFSET),
    channelAt(Z_OFFSET, X_OFFSET),
    channelAt(W_OFFSET, Y_OFFSET),
  ];
};

export const decodeTexel = (
  format: TextureFormat,
  data: TextureDataArray,
  index: number,
): TexelRgba => {
  if (isPackedFormat(format)) {
    return unpackTexel(format, data[index] ?? NOTHING);
  }
  const { channels } = texelFormat(format);
  return Option.match(codecOf(format), {
    onNone: (): TexelRgba => [data[index] ?? NOTHING, NOTHING, NOTHING, WHOLE],
    onSome: (codec) => decodeChannels(data, index * channels, { channels, codec }),
  });
};

export const encodeTexels = (
  format: TextureFormat,
  count: number,
  read: (index: number) => TexelRgba,
): TextureDataArray => {
  const { stored } = texelFormat(format);
  const { channels } = texelFormat(stored);
  const codec = codecOf(stored).pipe(Option.getOrElse(() => CODECS["8unorm"]));
  const out = codec.make(count * channels);
  for (let idx = 0; idx < count; idx += STEP) {
    const texel = read(idx);
    for (let channel = 0; channel < channels; channel += STEP) {
      out[idx * channels + channel] = codec.encode(texel[channel] ?? NOTHING);
    }
  }
  return out;
};

const texelStride = (format: TextureFormat): number => {
  if (isPackedFormat(format)) {
    return WHOLE;
  }
  return texelFormat(format).channels;
};

export const storedTexels = (format: TextureFormat, raw: TextureDataArray): TextureDataArray => {
  const { element, stored } = texelFormat(format);
  const native = element.pipe(
    Option.map((kind) => nativeTexels(raw, kind)),
    Option.getOrElse(() => raw),
  );
  if (stored === format) {
    return native;
  }
  const count = Math.floor(native.length / texelStride(format));
  return encodeTexels(format, count, (index) => decodeTexel(format, native, index));
};
