import { EIGHT, FOUR, ONE, SIXTEEN, THREE, TWO } from "@effect-three/numbers";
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
  "8unorm": { bytes: 1, stored: "8unorm", sampling: "float" },
  "8snorm": { bytes: 1, stored: "8snorm", sampling: "float" },
  "8uint": { bytes: 1, stored: "8uint", sampling: "uint" },
  "8sint": { bytes: 1, stored: "8sint", sampling: "sint" },
  "16unorm": { bytes: 4, stored: "32float", sampling: "float" },
  "16snorm": { bytes: 4, stored: "32float", sampling: "float" },
  "16uint": { bytes: 2, stored: "16uint", sampling: "uint" },
  "16sint": { bytes: 2, stored: "16sint", sampling: "sint" },
  "16float": { bytes: 2, stored: "16float", sampling: "float" },
  "32uint": { bytes: 4, stored: "32uint", sampling: "uint" },
  "32sint": { bytes: 4, stored: "32sint", sampling: "sint" },
  "32float": { bytes: 4, stored: "32float", sampling: "float" },
} as const satisfies Record<
  TexelElement,
  Readonly<{ bytes: number; stored: TexelElement; sampling: TexelSampling }>
>;

/** @hime5 effect-three.textures.texel-formats.texel */
const TEXEL = {
  channels: FOUR,
  element: Option.none(),
  sampling: "float",
  isFloat: false,
  isBlock: false,
  hasSrgb: false,
  blockWidth: ONE,
  blockHeight: ONE,
  blockBytes: FOUR,
} as const satisfies Omit<TexelFormat, "stored">;

/** @hime5 effect-three.textures.texel-formats.depth-bytes */
const DEPTH_BYTES: Readonly<Record<DepthTextureFormat, number>> = {
  depth16unorm: TWO,
  depth24plus: FOUR,
  "depth24plus-stencil8": FOUR,
  depth32float: FOUR,
  "depth32float-stencil8": EIGHT,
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
  "bc1-rgb-unorm": { bytes: EIGHT, channels: THREE, hasSrgb: true },
  "bc1-rgba-unorm": { bytes: EIGHT, channels: FOUR, hasSrgb: true },
  "bc2-rgba-unorm": { bytes: SIXTEEN, channels: FOUR, hasSrgb: true },
  "bc3-rgba-unorm": { bytes: SIXTEEN, channels: FOUR, hasSrgb: true },
  "bc4-r-unorm": { bytes: EIGHT, channels: ONE },
  "bc4-r-snorm": { bytes: EIGHT, channels: ONE },
  "bc5-rg-unorm": { bytes: SIXTEEN, channels: TWO },
  "bc5-rg-snorm": { bytes: SIXTEEN, channels: TWO },
  "bc6h-rgb-ufloat": { bytes: SIXTEEN, channels: THREE },
  "bc6h-rgb-float": { bytes: SIXTEEN, channels: THREE },
  "bc7-rgba-unorm": { bytes: SIXTEEN, channels: FOUR, hasSrgb: true },
  "etc2-rgb8unorm": { bytes: EIGHT, channels: THREE, hasSrgb: true },
  "etc2-rgba8unorm": { bytes: SIXTEEN, channels: FOUR, hasSrgb: true },
  "eac-r11unorm": { bytes: EIGHT, channels: ONE },
  "eac-r11snorm": { bytes: EIGHT, channels: ONE },
  "eac-rg11unorm": { bytes: SIXTEEN, channels: TWO },
  "eac-rg11snorm": { bytes: SIXTEEN, channels: TWO },
  "pvrtc1-2bpp-rgb-unorm": { bytes: EIGHT, channels: THREE, width: EIGHT },
  "pvrtc1-4bpp-rgb-unorm": { bytes: EIGHT, channels: THREE },
  "pvrtc1-2bpp-rgba-unorm": { bytes: EIGHT, channels: FOUR, width: EIGHT },
  "pvrtc1-4bpp-rgba-unorm": { bytes: EIGHT, channels: FOUR },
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
          hasSrgb: element === "8unorm" && storedCount === FOUR,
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
}

/** @hime5 effect-three.textures.texel-formats.packed */
const PACKED: Readonly<Record<PackedTextureFormat, PackedShape>> = {
  a8unorm: { isFloat: false },
  rgba4unorm: { isFloat: false },
  rgb5a1unorm: { isFloat: false },
  rgb9e5ufloat: { isFloat: true },
  rg11b10ufloat: { isFloat: true },
};

const isHeldAsIs = (
  format: PackedTextureFormat,
): format is Extract<PackedTextureFormat, StoredTextureFormat> => PACKED[format].isFloat;

const packedFormat = (format: PackedTextureFormat): TexelFormat => {
  if (isHeldAsIs(format)) {
    return { ...TEXEL, stored: format, channels: THREE, isFloat: true };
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
      { ...TEXEL, stored: format, channels: ONE, sampling: "depth", blockBytes },
    ]);
  }
  return entries;
};

const blockEntries = (): readonly FormatEntry[] => {
  const entries: FormatEntry[] = [];
  for (const [stored, shape] of EffRecord.toEntries(BLOCKS)) {
    const { bytes, channels, hasSrgb = false, width = FOUR } = shape;
    const block = { blockWidth: width, blockHeight: FOUR, blockBytes: bytes };
    entries.push([stored, { ...TEXEL, ...block, stored, channels, hasSrgb, isBlock: true }]);
  }
  for (const [name, shape] of EffRecord.toEntries(ASTC_BLOCKS)) {
    const stored = `astc-${name}-unorm` as const;
    const block = { ...shape, blockBytes: SIXTEEN };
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
