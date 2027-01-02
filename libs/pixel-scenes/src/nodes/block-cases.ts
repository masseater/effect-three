import { BYTE_MAX, NOTHING, SQUARED, TWICE, WHOLE } from "@effect-three/numbers";
import { basicMaterial } from "@effect-three/shading/materials";
import {
  createCompressedCubeTexture,
  createCompressedArrayTexture,
  dataTexture,
} from "@effect-three/shading/textures";
import { tslCubeTexture, tslTexture, tslVec3 } from "@effect-three/tsl/tsl";
import { Array as EffArray, Predicate, String as EffString } from "effect";
import { cubeTexture, int, texture, vec3 } from "three/tsl";
import {
  CompressedArrayTexture,
  CompressedCubeTexture,
  CompressedTexture,
  DataTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  NoColorSpace,
  R11_EAC_Format,
  RED_GREEN_RGTC2_Format,
  RED_RGTC1_Format,
  RG11_EAC_Format,
  RGBAFormat,
  RGBA_ASTC_10x10_Format,
  RGBA_ASTC_10x5_Format,
  RGBA_ASTC_10x6_Format,
  RGBA_ASTC_10x8_Format,
  RGBA_ASTC_12x10_Format,
  RGBA_ASTC_12x12_Format,
  RGBA_ASTC_4x4_Format,
  RGBA_ASTC_5x4_Format,
  RGBA_ASTC_5x5_Format,
  RGBA_ASTC_6x5_Format,
  RGBA_ASTC_6x6_Format,
  RGBA_ASTC_8x5_Format,
  RGBA_ASTC_8x6_Format,
  RGBA_ASTC_8x8_Format,
  RGBA_BPTC_Format,
  RGBA_ETC2_EAC_Format,
  RGBA_S3TC_DXT1_Format,
  RGBA_S3TC_DXT3_Format,
  RGBA_S3TC_DXT5_Format,
  RGB_BPTC_SIGNED_Format,
  RGB_BPTC_UNSIGNED_Format,
  RGB_ETC1_Format,
  RGB_ETC2_Format,
  RGB_S3TC_DXT1_Format,
  RepeatWrapping,
  SIGNED_R11_EAC_Format,
  SIGNED_RED_GREEN_RGTC2_Format,
  SIGNED_RED_RGTC1_Format,
  SIGNED_RG11_EAC_Format,
  SRGBColorSpace,
} from "three/webgpu";
import type { CubeTexture, MeshBasicNodeMaterial, Node } from "three/webgpu";

import { PORT, UPSTREAM, asVec3, mappedMaterial, nodeSurface } from "#/node-case.ts";
import type { SurfaceCase } from "#/scenes.ts";

/** @hime5 effect-three.pixel-match.block-cases.sample-table */
const SAMPLE = { n4: 4, n6: 6, n8: 8 } as const;

type PortTexture = Required<NonNullable<Parameters<typeof dataTexture>[0]>>;

/** @hime5 effect-three.pixel-match.format-block-recipe */
interface BlockRecipe {
  readonly port: PortTexture["format"];
  readonly format: NonNullable<ConstructorParameters<typeof CompressedTexture>[3]>;
  readonly bytes: number;
  readonly block?: Readonly<{ width: number; height: number }>;
  readonly srgb?: boolean;
  readonly label?: string;
}

/** @hime5 effect-three.pixel-match.format-blocks */
export const BLOCKS: readonly BlockRecipe[] = [
  { port: "bc1-rgb-unorm", format: RGB_S3TC_DXT1_Format, bytes: 8 },
  { port: "bc1-rgba-unorm", format: RGBA_S3TC_DXT1_Format, bytes: 8 },
  { port: "bc1-rgba-unorm", format: RGBA_S3TC_DXT1_Format, bytes: 8, srgb: true },
  { port: "bc2-rgba-unorm", format: RGBA_S3TC_DXT3_Format, bytes: 16 },
  { port: "bc3-rgba-unorm", format: RGBA_S3TC_DXT5_Format, bytes: 16 },
  { port: "bc3-rgba-unorm", format: RGBA_S3TC_DXT5_Format, bytes: 16, srgb: true },
  { port: "bc4-r-unorm", format: RED_RGTC1_Format, bytes: 8 },
  { port: "bc4-r-snorm", format: SIGNED_RED_RGTC1_Format, bytes: 8 },
  { port: "bc5-rg-unorm", format: RED_GREEN_RGTC2_Format, bytes: 16 },
  { port: "bc5-rg-snorm", format: SIGNED_RED_GREEN_RGTC2_Format, bytes: 16 },
  { port: "bc6h-rgb-ufloat", format: RGB_BPTC_UNSIGNED_Format, bytes: 16 },
  { port: "bc6h-rgb-float", format: RGB_BPTC_SIGNED_Format, bytes: 16 },
  { port: "bc7-rgba-unorm", format: RGBA_BPTC_Format, bytes: 16 },
  { port: "bc7-rgba-unorm", format: RGBA_BPTC_Format, bytes: 16, srgb: true },
  { port: "etc2-rgb8unorm", format: RGB_ETC1_Format, bytes: 8, label: "etc1" },
  { port: "etc2-rgb8unorm", format: RGB_ETC2_Format, bytes: 8 },
  { port: "etc2-rgb8unorm", format: RGB_ETC2_Format, bytes: 8, srgb: true },
  { port: "etc2-rgba8unorm", format: RGBA_ETC2_EAC_Format, bytes: 16 },
  { port: "eac-r11unorm", format: R11_EAC_Format, bytes: 8 },
  { port: "eac-r11snorm", format: SIGNED_R11_EAC_Format, bytes: 8 },
  { port: "eac-rg11unorm", format: RG11_EAC_Format, bytes: 16 },
  { port: "eac-rg11snorm", format: SIGNED_RG11_EAC_Format, bytes: 16 },
  { port: "astc-4x4-unorm", format: RGBA_ASTC_4x4_Format, bytes: 16 },
  { port: "astc-4x4-unorm", format: RGBA_ASTC_4x4_Format, bytes: 16, srgb: true },
  {
    port: "astc-5x4-unorm",
    format: RGBA_ASTC_5x4_Format,
    bytes: 16,
    block: { width: 5, height: 4 },
  },
  {
    port: "astc-5x5-unorm",
    format: RGBA_ASTC_5x5_Format,
    bytes: 16,
    block: { width: 5, height: 5 },
  },
  {
    port: "astc-6x5-unorm",
    format: RGBA_ASTC_6x5_Format,
    bytes: 16,
    block: { width: 6, height: 5 },
  },
  {
    port: "astc-6x6-unorm",
    format: RGBA_ASTC_6x6_Format,
    bytes: 16,
    block: { width: 6, height: 6 },
  },
  {
    port: "astc-8x5-unorm",
    format: RGBA_ASTC_8x5_Format,
    bytes: 16,
    block: { width: 8, height: 5 },
  },
  {
    port: "astc-8x6-unorm",
    format: RGBA_ASTC_8x6_Format,
    bytes: 16,
    block: { width: 8, height: 6 },
  },
  {
    port: "astc-8x8-unorm",
    format: RGBA_ASTC_8x8_Format,
    bytes: 16,
    block: { width: 8, height: 8 },
  },
  {
    port: "astc-10x5-unorm",
    format: RGBA_ASTC_10x5_Format,
    bytes: 16,
    block: { width: 10, height: 5 },
  },
  {
    port: "astc-10x6-unorm",
    format: RGBA_ASTC_10x6_Format,
    bytes: 16,
    block: { width: 10, height: 6 },
  },
  {
    port: "astc-10x8-unorm",
    format: RGBA_ASTC_10x8_Format,
    bytes: 16,
    block: { width: 10, height: 8 },
  },
  {
    port: "astc-10x10-unorm",
    format: RGBA_ASTC_10x10_Format,
    bytes: 16,
    block: { width: 10, height: 10 },
  },
  {
    port: "astc-12x10-unorm",
    format: RGBA_ASTC_12x10_Format,
    bytes: 16,
    block: { width: 12, height: 10 },
  },
  {
    port: "astc-12x12-unorm",
    format: RGBA_ASTC_12x12_Format,
    bytes: 16,
    block: { width: 12, height: 12 },
  },
];

/** @hime5 effect-three.pixel-match.format-block-view */
const BLOCK_VIEW = { block: { width: 4, height: 4 }, repeat: 6, leastLit: 200 } as const;

/** @hime5 effect-three.pixel-match.format-noise */
const NOISE = { step: 73, turn: 31, start: 41, lift: 90, range: 251 } as const;

/** @hime5 effect-three.pixel-match.format-solid-block */
const SOLID_BLOCK = { length: 8, head: 252, next: 253 } as const;

const solidByte = (place: number): number => {
  if (place === NOTHING) {
    return SOLID_BLOCK.head;
  }
  if (place === WHOLE) {
    return SOLID_BLOCK.next;
  }
  return BYTE_MAX;
};

const blockBytes = ({ port, bytes }: BlockRecipe, count: number, seed = NOTHING): Uint8Array =>
  Uint8Array.from(
    EffArray.makeBy(count * bytes, (index) => {
      const place = index % bytes;
      if (EffString.startsWith("astc")(port) && place < SOLID_BLOCK.length) {
        return solidByte(place);
      }
      return (index * NOISE.step + seed * NOISE.turn + NOISE.start) % NOISE.range;
    }),
  );

const upstreamSpace = ({ srgb = false }: BlockRecipe): string => {
  if (srgb) {
    return SRGBColorSpace;
  }
  return NoColorSpace;
};

const portSpace = ({ srgb = false }: BlockRecipe): "srgb" | "no-color-space" => {
  if (srgb) {
    return "srgb";
  }
  return "no-color-space";
};

const blockCase = (recipe: BlockRecipe): SurfaceCase => {
  const { port, format, block = BLOCK_VIEW.block, label = port } = recipe;
  const width = block.width * TWICE;
  const height = block.height * TWICE;
  const data = blockBytes(recipe, SAMPLE.n4);
  const space = portSpace(recipe);
  return {
    name: `${label} blocks in ${space}`,
    leastLit: BLOCK_VIEW.leastLit,
    upstream: () =>
      mappedMaterial(
        label,
        Object.assign(new CompressedTexture([{ data, width, height }], width, height, format), {
          minFilter: LinearFilter,
          colorSpace: upstreamSpace(recipe),
          needsUpdate: true,
        }),
      ),
    port: (id) =>
      basicMaterial({
        id,
        map: dataTexture({
          id: `blocks-${label}-${space}`,
          format: port,
          levels: [{ data, width, height }],
          width,
          height,
          magFilter: "linear",
          minFilter: "linear",
          colorSpace: space,
        }),
      }),
    lights: [],
  };
};

/** @hime5 effect-three.pixel-match.format-top-size */
const TOP_SIZE = 16;

/** @hime5 effect-three.pixel-match.format-level-sizes */
const LEVEL_SIZES = [TOP_SIZE, SAMPLE.n8, SAMPLE.n4];

/** @hime5 effect-three.pixel-match.format-bc1 */
const BC1: BlockRecipe = { port: "bc1-rgba-unorm", format: RGBA_S3TC_DXT1_Format, bytes: 8 };

const bc1Levels = EffArray.map((size: number, seed) => ({
  width: size,
  height: size,
  data: blockBytes(BC1, (size / SAMPLE.n4) ** SQUARED, seed),
}));

const byteLevels = EffArray.map((size: number, seed) => ({
  width: size,
  height: size,
  data: Uint8Array.from(
    EffArray.makeBy(
      size * size * SAMPLE.n4,
      (index) => (index * NOISE.step + seed * NOISE.lift) % NOISE.range,
    ),
  ),
}));

const portLevels = (
  id: string,
  format: PortTexture["format"],
  levels: PortTexture["levels"],
): ReturnType<typeof dataTexture> =>
  dataTexture({
    id,
    format,
    levels,
    width: TOP_SIZE,
    height: TOP_SIZE,
    magFilter: "linear",
    minFilter: "linear-mipmap-linear",
    wrapS: "repeat",
    wrapT: "repeat",
    repeat: { x: BLOCK_VIEW.repeat, y: BLOCK_VIEW.repeat },
  });

const spread = <Map extends DataTexture | CompressedTexture>(map: Map): Map => {
  map.repeat.set(BLOCK_VIEW.repeat, BLOCK_VIEW.repeat);
  return Object.assign(map, {
    magFilter: LinearFilter,
    minFilter: LinearMipmapLinearFilter,
    wrapS: RepeatWrapping,
    wrapT: RepeatWrapping,
    needsUpdate: true,
  });
};

/** @hime5 effect-three.pixel-match.format-no-level */
const NO_LEVEL = { data: new Uint8Array(WHOLE) } as const;

const upstreamBlockLevels = (): CompressedTexture =>
  spread(new CompressedTexture(bc1Levels(LEVEL_SIZES), TOP_SIZE, TOP_SIZE, BC1.format));

/** @hime5 effect-three.pixel-match.format-level-cases */
const LEVEL_CASES: readonly SurfaceCase[] = [
  {
    name: "given levels of bytes",
    upstream: (): MeshBasicNodeMaterial => {
      const levels = byteLevels(LEVEL_SIZES);
      const [{ data } = NO_LEVEL] = levels;
      const map = new DataTexture(data, TOP_SIZE, TOP_SIZE, RGBAFormat);
      return mappedMaterial("byte levels", spread(Object.assign(map, { mipmaps: levels })));
    },
    port: (id) =>
      basicMaterial({ id, map: portLevels("byte-levels", "rgba8unorm", byteLevels(LEVEL_SIZES)) }),
    lights: [],
  },
  {
    name: "given levels of blocks",
    upstream: () => mappedMaterial("block levels", upstreamBlockLevels()),
    port: (id) =>
      basicMaterial({ id, map: portLevels("block-levels", BC1.port, bc1Levels(LEVEL_SIZES)) }),
    lights: [],
  },
];

/** @hime5 effect-three.pixel-match.format-stack */
const STACK = { size: 8, layers: 3, shown: 2 } as const;

const stackCase = (): SurfaceCase => {
  const levels = [{ width: 8, height: 8, data: blockBytes(BC1, SAMPLE.n4 * STACK.layers) }];
  const source = new CompressedArrayTexture(
    levels,
    STACK.size,
    STACK.size,
    STACK.layers,
    BC1.format,
  );
  Object.assign(source, { minFilter: LinearFilter, needsUpdate: true });
  const handle = createCompressedArrayTexture({
    id: "block-stack",
    format: BC1.port,
    levels,
    width: 8,
    height: 8,
    depth: STACK.layers,
    magFilter: "linear",
    minFilter: "linear",
    mipmaps: false,
  });
  const upstreamStack = texture(source, UPSTREAM.uv).depth(int(STACK.shown));
  return nodeSurface({
    name: "a stack of blocks",
    upstream: vec3(upstreamStack),
    port: tslVec3(tslTexture(handle, PORT.uv).depth(STACK.shown)),
  });
};

const isCube = Predicate.compose(
  Predicate.isObject,
  (source): source is CubeTexture & typeof source => Predicate.hasProperty(source, "isCubeTexture"),
);

const cubeColor = (source: CompressedCubeTexture): Node<"vec3"> => {
  if (isCube(source)) {
    return asVec3(cubeTexture(source, UPSTREAM.signed).rgb);
  }
  return asVec3(source);
};

/** @hime5 effect-three.pixel-match.format-block-image */
interface BlockImage {
  readonly mipmaps: NonNullable<PortTexture["levels"]>;
}

const cubeCase = (): SurfaceCase => {
  const images = EffArray.makeBy(SAMPLE.n6, (face) => ({
    width: 8,
    height: 8,
    format: BC1.format,
    mipmaps: [{ width: 8, height: 8, data: blockBytes(BC1, SAMPLE.n4, face) }],
  }));
  const faceLevels = EffArray.map(({ mipmaps }: BlockImage) => mipmaps)(images);
  const source = Object.assign(new CompressedCubeTexture(images, BC1.format), {
    minFilter: LinearFilter,
    needsUpdate: true,
  });
  const handle = createCompressedCubeTexture({
    id: "block-cube",
    format: BC1.port,
    size: 8,
    faceLevels,
    magFilter: "linear",
    minFilter: "linear",
  });
  return nodeSurface({
    name: "a cube of blocks",
    upstream: cubeColor(source),
    port: tslVec3(tslCubeTexture(handle, PORT.signed)),
  });
};

/** @hime5 effect-three.pixel-match.block-cases */
export const BLOCK_CASES: readonly SurfaceCase[] = [
  ...EffArray.map(blockCase)(BLOCKS),
  ...LEVEL_CASES,
  stackCase(),
  cubeCase(),
];
