import { VEC4_SIZE } from "@effect-three/numbers";
import { Array as EffArray, Option, Record as EffRecord } from "effect";

import type {
  AstcBlock,
  BlockTextureFormat,
  DepthTextureFormat,
  PackedTextureFormat,
  StoredTextureFormat,
  TexelElement,
  TextureFormat,
} from "#/types.ts";

/** @hime5 effect-three.textures.texel-formats.sampling */
type TexelSampling = "float" | "uint" | "sint" | "depth";

/** @hime5 effect-three.textures.texel-formats.entry */
export interface TexelFormat {
  readonly stored: StoredTextureFormat;
  readonly channels: number;
  readonly element: Option.Option<TexelElement>;
  readonly sampling: TexelSampling;
  readonly isFloat: boolean;
  readonly isBlock: boolean;
  readonly hasSrgb: boolean;
  readonly blockWidth: number;
  readonly blockHeight: number;
  readonly blockBytes: number;
}

/** @hime5 effect-three.textures.texel-formats.channels */
const CHANNELS = [
  { name: "r", count: 1, stored: "r", storedCount: 1 },
  { name: "rg", count: 2, stored: "rg", storedCount: 2 },
  { name: "rgb", count: 3, stored: "rgba", storedCount: 4 },
  { name: "rgba", count: 4, stored: "rgba", storedCount: 4 },
] as const;

/** @hime5 effect-three.textures.texel-formats.elements */
const ELEMENTS = {
  "8unorm": { bytes: 1, givenBytes: 1, stored: "8unorm", sampling: "float" },
  "8snorm": { bytes: 1, givenBytes: 1, stored: "8snorm", sampling: "float" },
  "8uint": { bytes: 1, givenBytes: 1, stored: "8uint", sampling: "uint" },
  "8sint": { bytes: 1, givenBytes: 1, stored: "8sint", sampling: "sint" },
  "16unorm": { bytes: 4, givenBytes: 2, stored: "32float", sampling: "float" },
  "16snorm": { bytes: 4, givenBytes: 2, stored: "32float", sampling: "float" },
  "16uint": { bytes: 2, givenBytes: 2, stored: "16uint", sampling: "uint" },
  "16sint": { bytes: 2, givenBytes: 2, stored: "16sint", sampling: "sint" },
  "16float": { bytes: 2, givenBytes: 2, stored: "16float", sampling: "float" },
  "32uint": { bytes: 4, givenBytes: 4, stored: "32uint", sampling: "uint" },
  "32sint": { bytes: 4, givenBytes: 4, stored: "32sint", sampling: "sint" },
  "32float": { bytes: 4, givenBytes: 4, stored: "32float", sampling: "float" },
} as const satisfies Record<
  TexelElement,
  Readonly<{ bytes: number; givenBytes: number; stored: TexelElement; sampling: TexelSampling }>
>;

/** @hime5 effect-three.textures.texel-formats.texel */
const TEXEL = {
  channels: 4,
  element: Option.none(),
  sampling: "float",
  isFloat: false,
  isBlock: false,
  hasSrgb: false,
  blockWidth: 1,
  blockHeight: 1,
  blockBytes: 4,
} as const satisfies Omit<TexelFormat, "stored">;

/** @hime5 effect-three.textures.texel-formats.depth-bytes */
const DEPTH_BYTES: Readonly<Record<DepthTextureFormat, number>> = {
  depth16unorm: 2,
  depth24plus: 4,
  "depth24plus-stencil8": 4,
  depth32float: 4,
  "depth32float-stencil8": 8,
};

type PlainBlock = Exclude<BlockTextureFormat, `astc-${AstcBlock}-unorm`>;

/** @hime5 effect-three.textures.texel-formats.block-shape */
interface BlockShape {
  readonly bytes: number;
  readonly channels: number;
  readonly hasSrgb?: boolean;
  readonly width?: number;
}

/** @hime5 effect-three.textures.texel-formats.blocks */
const BLOCKS: Readonly<Record<PlainBlock, BlockShape>> = {
  "bc1-rgb-unorm": { bytes: 8, channels: 3, hasSrgb: true },
  "bc1-rgba-unorm": { bytes: 8, channels: 4, hasSrgb: true },
  "bc2-rgba-unorm": { bytes: 16, channels: 4, hasSrgb: true },
  "bc3-rgba-unorm": { bytes: 16, channels: 4, hasSrgb: true },
  "bc4-r-unorm": { bytes: 8, channels: 1 },
  "bc4-r-snorm": { bytes: 8, channels: 1 },
  "bc5-rg-unorm": { bytes: 16, channels: 2 },
  "bc5-rg-snorm": { bytes: 16, channels: 2 },
  "bc6h-rgb-ufloat": { bytes: 16, channels: 3 },
  "bc6h-rgb-float": { bytes: 16, channels: 3 },
  "bc7-rgba-unorm": { bytes: 16, channels: 4, hasSrgb: true },
  "etc2-rgb8unorm": { bytes: 8, channels: 3, hasSrgb: true },
  "etc2-rgba8unorm": { bytes: 16, channels: 4, hasSrgb: true },
  "eac-r11unorm": { bytes: 8, channels: 1 },
  "eac-r11snorm": { bytes: 8, channels: 1 },
  "eac-rg11unorm": { bytes: 16, channels: 2 },
  "eac-rg11snorm": { bytes: 16, channels: 2 },
  "pvrtc1-2bpp-rgb-unorm": { bytes: 8, channels: 3, width: 8 },
  "pvrtc1-4bpp-rgb-unorm": { bytes: 8, channels: 3 },
  "pvrtc1-2bpp-rgba-unorm": { bytes: 8, channels: 4, width: 8 },
  "pvrtc1-4bpp-rgba-unorm": { bytes: 8, channels: 4 },
};

/** @hime5 effect-three.textures.texel-formats.astc-blocks */
const ASTC_BLOCKS = {
  "4x4": { blockWidth: 4, blockHeight: 4 },
  "5x4": { blockWidth: 5, blockHeight: 4 },
  "5x5": { blockWidth: 5, blockHeight: 5 },
  "6x5": { blockWidth: 6, blockHeight: 5 },
  "6x6": { blockWidth: 6, blockHeight: 6 },
  "8x5": { blockWidth: 8, blockHeight: 5 },
  "8x6": { blockWidth: 8, blockHeight: 6 },
  "8x8": { blockWidth: 8, blockHeight: 8 },
  "10x5": { blockWidth: 10, blockHeight: 5 },
  "10x6": { blockWidth: 10, blockHeight: 6 },
  "10x8": { blockWidth: 10, blockHeight: 8 },
  "10x10": { blockWidth: 10, blockHeight: 10 },
  "12x10": { blockWidth: 12, blockHeight: 10 },
  "12x12": { blockWidth: 12, blockHeight: 12 },
} as const satisfies Record<AstcBlock, Pick<TexelFormat, "blockWidth" | "blockHeight">>;

/** @hime5 effect-three.textures.texel-formats.format-entry */
type FormatEntry = readonly [format: TextureFormat, entry: TexelFormat];

const texelEntries = (): readonly FormatEntry[] => {
  const entries: FormatEntry[] = [];
  for (const { name, count, stored, storedCount } of CHANNELS) {
    for (const [element, kind] of EffRecord.toEntries(ELEMENTS)) {
      entries.push([
        `${name}${element}`,
        {
          ...TEXEL,
          stored: `${stored}${kind.stored}` as const,
          channels: count,
          element: Option.some(element),
          sampling: kind.sampling,
          isFloat: kind.stored === "16float" || kind.stored === "32float",
          hasSrgb: element === "8unorm" && storedCount === VEC4_SIZE,
          blockBytes: storedCount * kind.bytes,
        },
      ]);
    }
  }
  return entries;
};

/** @hime5 effect-three.textures.texel-formats.packed-shape */
interface PackedShape {
  readonly isFloat: boolean;
  readonly bytes: number;
}

/** @hime5 effect-three.textures.texel-formats.packed */
const PACKED: Readonly<Record<PackedTextureFormat, PackedShape>> = {
  a8unorm: { isFloat: false, bytes: 1 },
  rgba4unorm: { isFloat: false, bytes: 2 },
  rgb5a1unorm: { isFloat: false, bytes: 2 },
  rgb9e5ufloat: { isFloat: true, bytes: 4 },
  rg11b10ufloat: { isFloat: true, bytes: 4 },
};

const isHeldAsIs = (
  format: PackedTextureFormat,
): format is Extract<PackedTextureFormat, StoredTextureFormat> => PACKED[format].isFloat;

const packedFormat = (format: PackedTextureFormat): TexelFormat => {
  if (isHeldAsIs(format)) {
    return { ...TEXEL, stored: format, channels: 3, isFloat: true };
  }
  return { ...TEXEL, stored: "rgba8unorm" };
};

const packedEntries = (): readonly FormatEntry[] => {
  const entries: FormatEntry[] = [];
  for (const format of EffRecord.keys(PACKED)) {
    entries.push([format, packedFormat(format)]);
  }
  for (const [format, blockBytes] of EffRecord.toEntries(DEPTH_BYTES)) {
    entries.push([
      format,
      { ...TEXEL, stored: format, channels: 1, sampling: "depth", blockBytes },
    ]);
  }
  return entries;
};

const blockEntries = (): readonly FormatEntry[] => {
  const entries: FormatEntry[] = [];
  for (const [stored, shape] of EffRecord.toEntries(BLOCKS)) {
    const { bytes, channels, hasSrgb = false, width = VEC4_SIZE } = shape;
    const block = { blockWidth: width, blockHeight: 4, blockBytes: bytes };
    entries.push([stored, { ...TEXEL, ...block, stored, channels, hasSrgb, isBlock: true }]);
  }
  for (const [name, shape] of EffRecord.toEntries(ASTC_BLOCKS)) {
    const stored = `astc-${name}-unorm` as const;
    const block = { ...shape, blockBytes: 16 };
    entries.push([stored, { ...TEXEL, ...block, stored, hasSrgb: true, isBlock: true }]);
  }
  return entries;
};

/** @hime5 effect-three.textures.texel-formats.table */
const FORMATS = new Map<TextureFormat, TexelFormat>([
  ...texelEntries(),
  ...packedEntries(),
  ...blockEntries(),
]);

/** @hime5 effect-three.textures.texel-formats.fallback */
const FALLBACK: TexelFormat = { ...TEXEL, stored: "rgba8unorm", element: Option.some("8unorm") };

export const texelFormat = (format: TextureFormat): TexelFormat => FORMATS.get(format) ?? FALLBACK;

export const levelLayout = (
  format: TextureFormat,
  { width, height }: Readonly<{ width: number; height: number }>,
): Readonly<{ bytesPerRow: number; rowsPerImage: number }> => {
  const { blockWidth, blockHeight, blockBytes } = texelFormat(format);
  return {
    bytesPerRow: Math.ceil(width / blockWidth) * blockBytes,
    rowsPerImage: Math.ceil(height / blockHeight),
  };
};

/** @hime5 effect-three.textures.texel-formats.source-bytes */
const SOURCE_BYTES = new Map<TextureFormat, number>([
  ...EffArray.flatMap(({ name, count }: (typeof CHANNELS)[number]) =>
    EffArray.map(
      (element: TexelElement) =>
        [`${name}${element}`, count * ELEMENTS[element].givenBytes] as const,
    )(EffRecord.keys(ELEMENTS)),
  )(CHANNELS),
  ...EffArray.map(
    ([format, { bytes }]: readonly [PackedTextureFormat, PackedShape]) => [format, bytes] as const,
  )(EffRecord.toEntries(PACKED)),
  ...EffRecord.toEntries(DEPTH_BYTES),
]);

export const sourceTexelBytes = (format: TextureFormat): Option.Option<number> =>
  Option.fromUndefinedOr(SOURCE_BYTES.get(format));

/** @hime5 effect-three.textures.texel-formats.names */
const NAMES = new Set<string>(FORMATS.keys());

const isFormatName = (name: string): name is TextureFormat => NAMES.has(name);

const channelName = (count: number): string =>
  EffArray.join(
    EffArray.flatMap((channels: (typeof CHANNELS)[number]) => {
      if (channels.count === count) {
        return [channels.name];
      }
      return [];
    })(CHANNELS),
    "",
  );

export const namedFormat = (channels: number, element: string): Option.Option<TextureFormat> =>
  Option.liftPredicate(`${channelName(channels)}${element}`, isFormatName);
