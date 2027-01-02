import { WHOLE } from "@effect-three/numbers";
import { storedTexels, texelFormat } from "@effect-three/shading/textures";
import { Option, Predicate, Record as EffRecord } from "effect";

import { isSrgbTexture } from "#/renderer/targets/index.ts";
import type { TexelLayout } from "#/renderer/targets/index.ts";
import type { TextureDataArray, TextureFormat } from "#/types.ts";

/** @hime5 effect-three.renderer.webgl2-formats.texture-layout */
export interface GlTextureFormatInfo {
  readonly internalFormat: number;
  readonly format: number;
  readonly type: number;
  readonly bytesPerPixel: number;
  readonly isBlock: boolean;
}

/** @hime5 effect-three.renderer.webgl2-formats.gl-constant */
type GlConstant = {
  [Name in keyof WebGL2RenderingContext]: WebGL2RenderingContext[Name] extends number
    ? Name
    : never;
}[keyof WebGL2RenderingContext];

/** @hime5 effect-three.renderer.webgl2-formats.channels */
const CHANNELS = [
  { name: "r", size: "R", format: "RED", integer: "RED_INTEGER" },
  { name: "rg", size: "RG", format: "RG", integer: "RG_INTEGER" },
  { name: "rgba", size: "RGBA", format: "RGBA", integer: "RGBA_INTEGER" },
] as const;

/** @hime5 effect-three.renderer.webgl2-formats.elements */
const ELEMENTS = {
  "8unorm": { size: "8", type: "UNSIGNED_BYTE", layout: "format" },
  "8snorm": { size: "8_SNORM", type: "BYTE", layout: "format" },
  "8uint": { size: "8UI", type: "UNSIGNED_BYTE", layout: "integer" },
  "8sint": { size: "8I", type: "BYTE", layout: "integer" },
  "16uint": { size: "16UI", type: "UNSIGNED_SHORT", layout: "integer" },
  "16sint": { size: "16I", type: "SHORT", layout: "integer" },
  "16float": { size: "16F", type: "HALF_FLOAT", layout: "format" },
  "32uint": { size: "32UI", type: "UNSIGNED_INT", layout: "integer" },
  "32sint": { size: "32I", type: "INT", layout: "integer" },
  "32float": { size: "32F", type: "FLOAT", layout: "format" },
} as const;

/** @hime5 effect-three.renderer.webgl2-formats.format-names */
type FormatNames = readonly [internalFormat: GlConstant, format: GlConstant, type: GlConstant];

/** @hime5 effect-three.renderer.webgl2-formats.special */
const SPECIAL = {
  rgb9e5ufloat: ["RGB9_E5", "RGB", "UNSIGNED_INT_5_9_9_9_REV"],
  rg11b10ufloat: ["R11F_G11F_B10F", "RGB", "UNSIGNED_INT_10F_11F_11F_REV"],
  depth16unorm: ["DEPTH_COMPONENT16", "DEPTH_COMPONENT", "UNSIGNED_SHORT"],
  depth24plus: ["DEPTH_COMPONENT24", "DEPTH_COMPONENT", "UNSIGNED_INT"],
  "depth24plus-stencil8": ["DEPTH24_STENCIL8", "DEPTH_STENCIL", "UNSIGNED_INT_24_8"],
  depth32float: ["DEPTH_COMPONENT32F", "DEPTH_COMPONENT", "FLOAT"],
  "depth32float-stencil8": ["DEPTH32F_STENCIL8", "DEPTH_STENCIL", "FLOAT_32_UNSIGNED_INT_24_8_REV"],
} as const satisfies Readonly<Record<string, FormatNames>>;

const buildFormatNames = (): ReadonlyMap<string, FormatNames> => {
  const names = new Map<string, FormatNames>(EffRecord.toEntries(SPECIAL));
  for (const layout of CHANNELS) {
    for (const [element, kind] of EffRecord.toEntries(ELEMENTS)) {
      names.set(`${layout.name}${element}`, [
        `${layout.size}${kind.size}`,
        layout[kind.layout],
        kind.type,
      ]);
    }
  }
  return names;
};

/** @hime5 effect-three.renderer.webgl2-formats.names */
const FORMAT_NAMES = buildFormatNames();

/** @hime5 effect-three.renderer.webgl2-formats.default-names */
const DEFAULT_NAMES: FormatNames = ["RGBA8", "RGBA", "UNSIGNED_BYTE"];

/** @hime5 effect-three.renderer.webgl2-formats.block-source */
interface BlockSource {
  readonly extension: string;
  readonly name: string;
  readonly srgb?: Readonly<{ extension: string; name: string }>;
}

/** @hime5 effect-three.renderer.webgl2-formats.extensions */
const EXTENSIONS = {
  s3tc: "WEBGL_compressed_texture_s3tc",
  s3tcSrgb: "WEBGL_compressed_texture_s3tc_srgb",
  rgtc: "EXT_texture_compression_rgtc",
  bptc: "EXT_texture_compression_bptc",
  etc: "WEBGL_compressed_texture_etc",
  astc: "WEBGL_compressed_texture_astc",
  pvrtc: "WEBGL_compressed_texture_pvrtc",
} as const;

const s3tc = (name: string, srgbName: string): BlockSource => ({
  extension: EXTENSIONS.s3tc,
  name: `COMPRESSED_${name}_EXT`,
  srgb: { extension: EXTENSIONS.s3tcSrgb, name: `COMPRESSED_${srgbName}_EXT` },
});

const plain = (extension: string, name: string): BlockSource => ({
  extension,
  name: `COMPRESSED_${name}`,
});

const paired = (extension: string, name: string, srgbName: string): BlockSource => ({
  ...plain(extension, name),
  srgb: { extension, name: `COMPRESSED_${srgbName}` },
});

/** @hime5 effect-three.renderer.webgl2-formats.blocks */
const BLOCKS: Readonly<Record<string, BlockSource>> = {
  "bc1-rgb-unorm": s3tc("RGB_S3TC_DXT1", "SRGB_S3TC_DXT1"),
  "bc1-rgba-unorm": s3tc("RGBA_S3TC_DXT1", "SRGB_ALPHA_S3TC_DXT1"),
  "bc2-rgba-unorm": s3tc("RGBA_S3TC_DXT3", "SRGB_ALPHA_S3TC_DXT3"),
  "bc3-rgba-unorm": s3tc("RGBA_S3TC_DXT5", "SRGB_ALPHA_S3TC_DXT5"),
  "bc4-r-unorm": plain(EXTENSIONS.rgtc, "RED_RGTC1_EXT"),
  "bc4-r-snorm": plain(EXTENSIONS.rgtc, "SIGNED_RED_RGTC1_EXT"),
  "bc5-rg-unorm": plain(EXTENSIONS.rgtc, "RED_GREEN_RGTC2_EXT"),
  "bc5-rg-snorm": plain(EXTENSIONS.rgtc, "SIGNED_RED_GREEN_RGTC2_EXT"),
  "bc6h-rgb-ufloat": plain(EXTENSIONS.bptc, "RGB_BPTC_UNSIGNED_FLOAT_EXT"),
  "bc6h-rgb-float": plain(EXTENSIONS.bptc, "RGB_BPTC_SIGNED_FLOAT_EXT"),
  "bc7-rgba-unorm": paired(EXTENSIONS.bptc, "RGBA_BPTC_UNORM_EXT", "SRGB_ALPHA_BPTC_UNORM_EXT"),
  "etc2-rgb8unorm": paired(EXTENSIONS.etc, "RGB8_ETC2", "SRGB8_ETC2"),
  "etc2-rgba8unorm": paired(EXTENSIONS.etc, "RGBA8_ETC2_EAC", "SRGB8_ALPHA8_ETC2_EAC"),
  "eac-r11unorm": plain(EXTENSIONS.etc, "R11_EAC"),
  "eac-r11snorm": plain(EXTENSIONS.etc, "SIGNED_R11_EAC"),
  "eac-rg11unorm": plain(EXTENSIONS.etc, "RG11_EAC"),
  "eac-rg11snorm": plain(EXTENSIONS.etc, "SIGNED_RG11_EAC"),
  "pvrtc1-2bpp-rgb-unorm": plain(EXTENSIONS.pvrtc, "RGB_PVRTC_2BPPV1_IMG"),
  "pvrtc1-4bpp-rgb-unorm": plain(EXTENSIONS.pvrtc, "RGB_PVRTC_4BPPV1_IMG"),
  "pvrtc1-2bpp-rgba-unorm": plain(EXTENSIONS.pvrtc, "RGBA_PVRTC_2BPPV1_IMG"),
  "pvrtc1-4bpp-rgba-unorm": plain(EXTENSIONS.pvrtc, "RGBA_PVRTC_4BPPV1_IMG"),
};

const blockSource = (format: TextureFormat): BlockSource => {
  const { blockWidth, blockHeight } = texelFormat(format);
  const size = `${String(blockWidth)}x${String(blockHeight)}_KHR`;
  return (
    BLOCKS[format] ?? paired(EXTENSIONS.astc, `RGBA_ASTC_${size}`, `SRGB8_ALPHA8_ASTC_${size}`)
  );
};

const readExtensionNumber = (
  gl: WebGL2RenderingContext,
  source: Readonly<{ extension: string; name: string }>,
): Option.Option<number> => {
  const extension: unknown = gl.getExtension(source.extension);
  if (!Predicate.isObject(extension)) {
    return Option.none();
  }
  return Option.liftPredicate(Predicate.isNumber)(extension[source.name]);
};

const blockInternalFormat = (
  gl: WebGL2RenderingContext,
  layout: TexelLayout,
): Option.Option<number> => {
  const source = blockSource(layout.format);
  if (isSrgbTexture(layout) && Predicate.isNotUndefined(source.srgb)) {
    return readExtensionNumber(gl, source.srgb);
  }
  return readExtensionNumber(gl, source);
};

export const resolveGlTextureFormat = (
  gl: WebGL2RenderingContext,
  format: TextureFormat,
): GlTextureFormatInfo => {
  const { stored, blockBytes } = texelFormat(format);
  const [internalFormat, layout, type] = FORMAT_NAMES.get(stored) ?? DEFAULT_NAMES;
  return {
    internalFormat: gl[internalFormat],
    format: gl[layout],
    type: gl[type],
    bytesPerPixel: blockBytes,
    isBlock: false,
  };
};

export const resolveGlTexelFormat = (
  gl: WebGL2RenderingContext,
  layout: TexelLayout,
): Option.Option<GlTextureFormatInfo> => {
  const info = resolveGlTextureFormat(gl, layout.format);
  if (texelFormat(layout.format).isBlock) {
    return blockInternalFormat(gl, layout).pipe(
      Option.map((internalFormat) => ({ ...info, internalFormat, isBlock: true })),
    );
  }
  if (isSrgbTexture(layout) && layout.kind !== "video") {
    return Option.some({ ...info, internalFormat: gl.SRGB8_ALPHA8 });
  }
  return Option.some(info);
};

export const webGlFormat = (
  gl: WebGL2RenderingContext,
  format: TextureFormat,
  colorSpace: TexelLayout["colorSpace"] = "no-color-space",
): Option.Option<Pick<GlTextureFormatInfo, "internalFormat" | "format" | "type">> =>
  resolveGlTexelFormat(gl, { format, colorSpace, kind: "data" });

/** @hime5 effect-three.renderer.webgl2-formats.stencil-formats */
const STENCIL_FORMATS = new Set<TextureFormat>(["depth24plus-stencil8", "depth32float-stencil8"]);

export const resolveGlDepthAttachment = (
  gl: WebGL2RenderingContext,
  format: TextureFormat,
): number => {
  if (STENCIL_FORMATS.has(format)) {
    return gl.DEPTH_STENCIL_ATTACHMENT;
  }
  return gl.DEPTH_ATTACHMENT;
};

/** @hime5 effect-three.renderer.webgl2-formats.region-pixels */
interface RegionPixels {
  readonly type: number;
  readonly view: TextureDataArray;
}

export const glRegionPixels = (
  gl: WebGL2RenderingContext,
  format: TextureFormat,
  data: TextureDataArray,
): RegionPixels => {
  const { type } = resolveGlTextureFormat(gl, format);
  if (type === gl.HALF_FLOAT && data instanceof Float32Array) {
    return { type: gl.FLOAT, view: data };
  }
  return { type, view: storedTexels(format, data) };
};

export const glBlockColumns = (format: TextureFormat, bytesPerRow: number): number => {
  const { blockBytes, blockWidth } = texelFormat(format);
  return Math.floor(bytesPerRow / Math.max(WHOLE, blockBytes)) * blockWidth;
};
