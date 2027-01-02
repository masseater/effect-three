import { VEC2_SIZE, WHOLE } from "@effect-three/numbers";
import { texelFormat } from "@effect-three/shading/textures";
import { Array as EffArray, Option, Predicate, String as EffString } from "effect";

import type { TextureDescriptor, TextureWrapMode } from "#/types.ts";

/** @hime5 effect-three.renderer.texel-reads.scalars */
const SCALARS = { float: "f", uint: "u", sint: "i" } as const;

/** @hime5 effect-three.renderer.texel-reads.read */
export interface TexelRead {
  readonly scalar: (typeof SCALARS)[keyof typeof SCALARS];
  readonly spread: "" | ".xxxx";
  readonly isEncoded: boolean;
  readonly wrapS: TextureWrapMode;
  readonly wrapT: TextureWrapMode;
}

/** @hime5 effect-three.renderer.texel-reads.texture */
export interface ReadTexture {
  readonly name: string;
  readonly kind: string;
  readonly isDepthSampled?: boolean;
  readonly read?: Option.Option<TexelRead>;
}

/** @hime5 renderer.renderer.material-hooks.texel-reads.described */
type Described = Pick<TextureDescriptor, "format" | "wrapS" | "wrapT"> &
  Partial<Pick<TextureDescriptor, "kind" | "colorSpace">>;

const isDescribed = Predicate.compose(
  Predicate.isObject,
  (raw): raw is Described & typeof raw => "format" in raw && "wrapS" in raw && "wrapT" in raw,
);

/** @hime5 effect-three.renderer.texel-reads.depth */
const DEPTH_READ: TexelRead = {
  scalar: SCALARS.float,
  spread: ".xxxx",
  isEncoded: false,
  wrapS: "clamp-to-edge",
  wrapT: "clamp-to-edge",
};

const isSingleChannel = (format: TextureDescriptor["format"]): boolean => {
  const { channels, isBlock } = texelFormat(format);
  return channels === WHOLE && !isBlock;
};

export const isSingleChannelTexture = (raw: unknown): boolean =>
  isDescribed(raw) && isSingleChannel(raw.format);

export const isPairTexture = (raw: unknown): boolean =>
  isDescribed(raw) && texelFormat(raw.format).channels === VEC2_SIZE;

const spreadFor = (format: TextureDescriptor["format"]): TexelRead["spread"] => {
  if (isSingleChannel(format)) {
    return ".xxxx";
  }
  return "";
};

const isEncodedVideo = ({ kind, colorSpace }: Described): boolean =>
  kind === "video" && colorSpace === "srgb";

const describedRead = (described: Described): Option.Option<TexelRead> => {
  const { format, wrapS, wrapT } = described;
  const { sampling } = texelFormat(format);
  if (sampling === "depth") {
    return Option.none();
  }
  const scalar = SCALARS[sampling];
  const spread = spreadFor(format);
  const isEncoded = isEncodedVideo(described);
  if (scalar === SCALARS.float && spread === "" && !isEncoded) {
    return Option.none();
  }
  return Option.some({ scalar, spread, isEncoded, wrapS, wrapT });
};

export const texelRead = (raw: unknown, isDepthSampled: boolean): Option.Option<TexelRead> => {
  if (isDepthSampled) {
    return Option.some(DEPTH_READ);
  }
  if (!isDescribed(raw)) {
    return Option.none();
  }
  return describedRead(raw);
};

export const readsIntegers = (read: Option.Option<TexelRead>): boolean =>
  Option.isSome(read) && read.value.scalar !== SCALARS.float;

const readOf = ({ read = Option.none() }: ReadTexture): Option.Option<TexelRead> => read;

const gpuReadOf = (texture: ReadTexture): Option.Option<TexelRead> =>
  readOf(texture).pipe(Option.filter(({ isEncoded }) => !isEncoded));

/** @hime5 effect-three.renderer.texel-reads.wgsl-wraps */
const WGSL_WRAPS: Readonly<Record<TextureWrapMode, (axis: string) => string>> = {
  "clamp-to-edge": (axis) => `clamp(${axis}, 0.0, 1.0)`,
  repeat: (axis) => `fract(${axis})`,
  "mirrored-repeat": (axis) => `(1.0 - abs(fract(${axis} * 0.5) * 2.0 - 1.0))`,
};

/** @hime5 effect-three.renderer.texel-reads.shape */
interface ReadShape {
  readonly wgsl: string;
  readonly coord: string;
  readonly input: string;
  readonly use: string;
  readonly sampler: string;
  readonly glslCoord: string;
}

/** @hime5 effect-three.renderer.texel-reads.flat */
const FLAT: ReadShape = {
  wgsl: "texture_2d",
  coord: "vec2<f32>",
  input: "",
  use: "",
  sampler: "sampler2D",
  glslCoord: "vec2",
};

/** @hime5 effect-three.renderer.texel-reads.shapes */
const SHAPES: Readonly<Record<string, ReadShape>> = {
  "2d-array": {
    ...FLAT,
    wgsl: "texture_2d_array",
    input: ", layer: i32",
    use: ", layer",
    sampler: "sampler2DArray",
    glslCoord: "vec3",
  },
  "3d": {
    ...FLAT,
    wgsl: "texture_3d",
    coord: "vec3<f32>",
    sampler: "sampler3D",
    glslCoord: "vec3",
  },
  cube: {
    ...FLAT,
    wgsl: "texture_cube",
    coord: "vec3<f32>",
    sampler: "samplerCube",
    glslCoord: "vec3",
  },
};

const shapeOf = ({ kind }: ReadTexture): ReadShape => SHAPES[kind] ?? FLAT;

export const wgslReadType = (texture: ReadTexture): Option.Option<string> =>
  Option.map(gpuReadOf(texture), ({ scalar }) => `${shapeOf(texture).wgsl}<${scalar}32>`);

const wgslIntegerSample = (
  texture: ReadTexture,
  { spread, wrapS, wrapT }: TexelRead,
): readonly string[] => {
  const { name } = texture;
  const { input, use } = shapeOf(texture);
  const wrapped = `vec2<f32>(${WGSL_WRAPS[wrapS]("uv.x")}, ${WGSL_WRAPS[wrapT]("uv.y")})`;
  const size = `vec2<f32>(textureDimensions(${name}, i32(lod)))`;
  const texel = `vec2<i32>(clamp(floor(${wrapped} * size), vec2<f32>(0.0), size - 1.0))`;
  const load = `vec4<f32>(textureLoad(${name},${texel}${use}, i32(lod)))${spread}`;
  return [
    `fn _readLod_${name}(uv: vec2<f32>${input}, lod: f32) -> vec4<f32> { let size = ${size}; return ${load}; }`,
    `fn _read_${name}(uv: vec2<f32>${input}) -> vec4<f32> { return _readLod_${name}(uv${use}, 0.0); }`,
  ];
};

const wgslFloatSample = (texture: ReadTexture, { spread }: TexelRead): readonly string[] => {
  const { name } = texture;
  const { coord, input, use } = shapeOf(texture);
  const args = `${name}, ${name}_sampler, uv${use}`;
  return [
    `fn _readLod_${name}(uv: ${coord}${input}, lod: f32) -> vec4<f32> { return textureSampleLevel(${args}, lod)${spread}; }`,
    `fn _read_${name}(uv: ${coord}${input}) -> vec4<f32> { return textureSample(${args})${spread}; }`,
  ];
};

const wgslSamples = (
  texture: ReadTexture,
  { read, hasSampler }: Readonly<{ read: TexelRead; hasSampler: boolean }>,
): readonly string[] => {
  if (read.scalar !== SCALARS.float) {
    return wgslIntegerSample(texture, read);
  }
  if (hasSampler) {
    return wgslFloatSample(texture, read);
  }
  return [];
};

const wgslLoad = (texture: ReadTexture, { spread }: TexelRead): readonly string[] => {
  const { name, kind } = texture;
  const { input, use } = shapeOf(texture);
  if (kind === "cube") {
    return [];
  }
  return [
    `fn _readTexel_${name}(texel: vec2<i32>${input}, lod: i32) -> vec4<f32> { return vec4<f32>(textureLoad(${name}, texel${use}, lod))${spread}; }`,
  ];
};

export const wgslReadHelpers = (texture: ReadTexture, hasSampler: boolean): readonly string[] =>
  Option.match(gpuReadOf(texture), {
    onNone: () => [],
    onSome: (read) => [...wgslSamples(texture, { read, hasSampler }), ...wgslLoad(texture, read)],
  });

/** @hime5 effect-three.renderer.texel-reads.glsl-prefixes */
const GLSL_PREFIXES = new Map<TexelRead["scalar"], string>([
  [SCALARS.uint, SCALARS.uint],
  [SCALARS.sint, SCALARS.sint],
]);

export const glslReadType = (texture: ReadTexture): Option.Option<string> =>
  Option.map(
    readOf(texture),
    ({ scalar }) => `highp ${GLSL_PREFIXES.get(scalar) ?? ""}${shapeOf(texture).sampler}`,
  );

const glslSeen = (name: string, { spread, isEncoded }: TexelRead, sampled: string): string => {
  if (isEncoded) {
    return `_readEncoded_${name}(${sampled})`;
  }
  return `vec4(${sampled})${spread}`;
};

const glslDecoder = (name: string, { isEncoded }: TexelRead): readonly string[] => {
  if (!isEncoded) {
    return [];
  }
  const curve = "pow(texel.rgb * 0.9478672986 + vec3(0.0521327014), vec3(2.4))";
  const line = "texel.rgb * 0.0773993808";
  const isLow = "vec3(lessThanEqual(texel.rgb, vec3(0.04045)))";
  return [
    `vec4 _readEncoded_${name}(vec4 texel) { return vec4(mix(${curve}, ${line}, ${isLow}), texel.a); }`,
  ];
};

const glslHelpers = (texture: ReadTexture, read: TexelRead): readonly string[] => {
  const { name, kind } = texture;
  const { glslCoord: coord } = shapeOf(texture);
  const seen = (sampled: string): string => glslSeen(name, read, sampled);
  const samples = [
    ...glslDecoder(name, read),
    `vec4 _read_${name}(${coord} uv) { return ${seen(`texture(${name}, uv)`)}; }`,
    `vec4 _readLod_${name}(${coord} uv, float lod) { return ${seen(`textureLod(${name}, uv, lod)`)}; }`,
  ];
  if (kind === "cube") {
    return samples;
  }
  return [
    ...samples,
    `vec4 _readTexel_${name}(i${coord} texel, int lod) { return ${seen(`texelFetch(${name}, texel, lod)`)}; }`,
  ];
};

export const glslReadHelpers = (texture: ReadTexture): readonly string[] =>
  Option.match(readOf(texture), {
    onNone: () => [],
    onSome: (read) => glslHelpers(texture, read),
  });

/** @hime5 effect-three.renderer.texel-reads.replacement */
type Replacement = readonly [from: string, to: string];

const glslReplacements = ({ name }: ReadTexture): readonly Replacement[] => [
  [`texture(${name}, `, `_read_${name}(`],
  [`textureLod(${name}, `, `_readLod_${name}(`],
  [`texelFetch(${name}, `, `_readTexel_${name}(`],
];

const wgslReplacements = ({ name, isDepthSampled }: ReadTexture): readonly Replacement[] => {
  if (isDepthSampled === true) {
    return [];
  }
  return [
    [`textureSample(${name}, ${name}_sampler, `, `_read_${name}(`],
    [`textureSampleLevel(${name}, ${name}_sampler, `, `_readLod_${name}(`],
    [`textureLoad(${name}, `, `_readTexel_${name}(`],
  ];
};

const isReadHelper = (line: string): boolean =>
  EffString.startsWith("vec4 _read")(line) || EffString.startsWith("fn _read")(line);

const rewriteReads =
  (replacementsFor: (texture: ReadTexture) => readonly Replacement[], readFor: typeof readOf) =>
  (lines: readonly string[], textures: readonly ReadTexture[]): readonly string[] => {
    const pairs = EffArray.flatMap((texture: ReadTexture) => {
      if (Option.isNone(readFor(texture))) {
        return [];
      }
      return replacementsFor(texture);
    })(textures);
    return EffArray.map((line: string) => {
      if (isReadHelper(line)) {
        return line;
      }
      let current = line;
      for (const [from, to] of pairs) {
        current = EffString.replaceAll(from, to)(current);
      }
      return current;
    })(lines);
  };

export const readGlslTexels = rewriteReads(glslReplacements, readOf);

export const readWgslTexels = rewriteReads(wgslReplacements, gpuReadOf);
