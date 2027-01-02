import { BYTE_MAX, NOTHING } from "@effect-three/numbers";
import { basicMaterial } from "@effect-three/shading/materials";
import { dataTexture, toHalfFloat } from "@effect-three/shading/textures";
import { tslTexture, tslVec3 } from "@effect-three/tsl/tsl";
import { Array as EffArray, Effect, Predicate, String as EffString } from "effect";
import { texture, vec3 } from "three/tsl";
import {
  ByteType,
  DataTexture,
  FloatType,
  HalfFloatType,
  IntType,
  LinearFilter,
  RGBAFormat,
  RGBAIntegerFormat,
  RGBFormat,
  RGFormat,
  RGIntegerFormat,
  RedFormat,
  RedIntegerFormat,
  RepeatWrapping,
  UnsignedByteType,
  UnsignedInt101111Type,
  UnsignedInt5999Type,
  UnsignedIntType,
} from "three/webgpu";
import type { WebGPURenderer } from "three/webgpu";

import { PORT, UPSTREAM, mappedMaterial, nodeSurface } from "#/node-case.ts";
import type { SurfaceCase } from "#/scenes.ts";

import { MAP_DATA } from "./map-cases.ts";

/** @hime5 effect-three.pixel-match.format-cases.sample-table */
const SAMPLE = { n4: 4 } as const;

type PortTexture = Required<NonNullable<Parameters<typeof dataTexture>[0]>>;

/** @hime5 effect-three.pixel-match.format-size */
const SIDE = 8;

/** @hime5 effect-three.pixel-match.format-fill */
interface TexelFill {
  readonly channels: number;
  readonly convert?: (byte: number, index: number) => number;
}

const texels = ({ channels, convert = Number }: TexelFill): readonly number[] =>
  EffArray.makeBy(SIDE * SIDE * channels, (index) => convert(MAP_DATA[index] ?? NOTHING, index));

/** @hime5 effect-three.pixel-match.format-bits */
const BITS = {
  signed: 128,
  shared: { scale: 2, green: 512, blue: 262_144, exponent: 2_013_265_920 },
  small: {
    wide: 4,
    narrow: 8,
    wideExponent: 896,
    narrowExponent: 448,
    green: 2048,
    blue: 4_194_304,
  },
} as const;

const asSigned = (byte: number): number => byte - BITS.signed;

const asUnit = (byte: number): number => byte / BYTE_MAX;

const asHalf = (byte: number): number => toHalfFloat(asUnit(byte));

const colorAt = (index: number): Readonly<{ red: number; green: number; blue: number }> => {
  const [red = NOTHING, green = NOTHING, blue = NOTHING] = MAP_DATA.subarray(index * SAMPLE.n4);
  return { red, green, blue };
};

const sharedExponent = (_byte: number, index: number): number => {
  const { red, green, blue } = colorAt(index);
  const { shared } = BITS;
  return (red + green * shared.green + blue * shared.blue) * shared.scale + shared.exponent;
};

const smallFloats = (_byte: number, index: number): number => {
  const { red, green, blue } = colorAt(index);
  const { small } = BITS;
  const redBits = Math.floor(red / small.wide) + small.wideExponent;
  const greenBits = Math.floor(green / small.wide) + small.wideExponent;
  const blueBits = Math.floor(blue / small.narrow) + small.narrowExponent;
  return redBits + greenBits * small.green + blueBits * small.blue;
};

/** @hime5 effect-three.pixel-match.format-plain-recipe */
interface PlainRecipe {
  readonly port: PortTexture["format"];
  readonly format: NonNullable<ConstructorParameters<typeof DataTexture>[3]>;
  readonly type: NonNullable<ConstructorParameters<typeof DataTexture>[4]>;
  readonly data: PortTexture["data"];
}

/** @hime5 effect-three.pixel-match.format-filtered */
const FILTERED: readonly PlainRecipe[] = [
  {
    port: "r8unorm",
    format: RedFormat,
    type: UnsignedByteType,
    data: Uint8Array.from(texels({ channels: 1 })),
  },
  {
    port: "rg8unorm",
    format: RGFormat,
    type: UnsignedByteType,
    data: Uint8Array.from(texels({ channels: 2 })),
  },
  {
    port: "r8snorm",
    format: RedFormat,
    type: ByteType,
    data: Int8Array.from(texels({ channels: 1, convert: asSigned })),
  },
  {
    port: "rg8snorm",
    format: RGFormat,
    type: ByteType,
    data: Int8Array.from(texels({ channels: 2, convert: asSigned })),
  },
  {
    port: "rgba8snorm",
    format: RGBAFormat,
    type: ByteType,
    data: Int8Array.from(texels({ channels: 4, convert: asSigned })),
  },
  {
    port: "r16float",
    format: RedFormat,
    type: HalfFloatType,
    data: Uint16Array.from(texels({ channels: 1, convert: asHalf })),
  },
  {
    port: "rg16float",
    format: RGFormat,
    type: HalfFloatType,
    data: Uint16Array.from(texels({ channels: 2, convert: asHalf })),
  },
  {
    port: "rgba16float",
    format: RGBAFormat,
    type: HalfFloatType,
    data: Uint16Array.from(texels({ channels: 4, convert: asHalf })),
  },
  {
    port: "r32float",
    format: RedFormat,
    type: FloatType,
    data: Float32Array.from(texels({ channels: 1, convert: asUnit })),
  },
  {
    port: "rg32float",
    format: RGFormat,
    type: FloatType,
    data: Float32Array.from(texels({ channels: 2, convert: asUnit })),
  },
  {
    port: "rgba32float",
    format: RGBAFormat,
    type: FloatType,
    data: Float32Array.from(texels({ channels: 4, convert: asUnit })),
  },
  {
    port: "rgb9e5ufloat",
    format: RGBFormat,
    type: UnsignedInt5999Type,
    data: Uint32Array.from(texels({ channels: 1, convert: sharedExponent })),
  },
  {
    port: "rg11b10ufloat",
    format: RGBFormat,
    type: UnsignedInt101111Type,
    data: Uint32Array.from(texels({ channels: 1, convert: smallFloats })),
  },
];

const sampleSnorm = ({ backend }: WebGPURenderer): void => {
  if (!Predicate.hasProperty(backend, "device") || !(backend.device instanceof GPUDevice)) {
    return;
  }
  const { device } = backend;
  const create = device.createTexture.bind(device);
  const { TEXTURE_BINDING, COPY_DST } = GPUTextureUsage;
  Object.assign(device, {
    createTexture: (descriptor: GPUTextureDescriptor): GPUTexture => {
      if (EffString.endsWith("8snorm")(descriptor.format)) {
        return create({ ...descriptor, usage: TEXTURE_BINDING + COPY_DST });
      }
      return create(descriptor);
    },
  });
};

const filteredCase = ({ port, format, type, data }: PlainRecipe): SurfaceCase => ({
  name: `${port} texels`,
  before: { upstream: sampleSnorm, port: Effect.void },
  upstream: () =>
    mappedMaterial(
      port,
      Object.assign(new DataTexture(data, SIDE, SIDE, format, type), {
        magFilter: LinearFilter,
        minFilter: LinearFilter,
        needsUpdate: true,
      }),
    ),
  port: (id) =>
    basicMaterial({
      id,
      map: dataTexture({
        id: `texels-${port}`,
        format: port,
        data,
        width: SIDE,
        height: SIDE,
        magFilter: "linear",
        minFilter: "linear",
      }),
    }),
  lights: [],
});

/** @hime5 effect-three.pixel-match.format-integers */
const INTEGERS: readonly PlainRecipe[] = [
  {
    port: "r32uint",
    format: RedIntegerFormat,
    type: UnsignedIntType,
    data: Uint32Array.from(texels({ channels: 1 })),
  },
  {
    port: "rg32uint",
    format: RGIntegerFormat,
    type: UnsignedIntType,
    data: Uint32Array.from(texels({ channels: 2 })),
  },
  {
    port: "rgba32uint",
    format: RGBAIntegerFormat,
    type: UnsignedIntType,
    data: Uint32Array.from(texels({ channels: 4 })),
  },
  {
    port: "r32sint",
    format: RedIntegerFormat,
    type: IntType,
    data: Int32Array.from(texels({ channels: 1, convert: asSigned })),
  },
  {
    port: "rg32sint",
    format: RGIntegerFormat,
    type: IntType,
    data: Int32Array.from(texels({ channels: 2, convert: asSigned })),
  },
  {
    port: "rgba32sint",
    format: RGBAIntegerFormat,
    type: IntType,
    data: Int32Array.from(texels({ channels: 4, convert: asSigned })),
  },
];

/** @hime5 effect-three.pixel-match.format-integer-view */
const INTEGER_VIEW = { repeat: 1.5, range: 200, floor: 0.2 } as const;

const integerCase = ({ port, format, type, data }: PlainRecipe): SurfaceCase => {
  const source = Object.assign(new DataTexture(data, SIDE, SIDE, format, type), {
    wrapS: RepeatWrapping,
    needsUpdate: true,
  });
  const upstreamRead = vec3(texture(source, UPSTREAM.uv.mul(INTEGER_VIEW.repeat)));
  const read = tslTexture(
    dataTexture({
      id: `integers-${port}`,
      format: port,
      data,
      width: SIDE,
      height: SIDE,
      wrapS: "repeat",
    }),
    PORT.uv.mul(INTEGER_VIEW.repeat),
  );
  return nodeSurface({
    name: `${port} texels`,
    upstream: upstreamRead.div(INTEGER_VIEW.range).add(INTEGER_VIEW.floor),
    port: tslVec3(read).div(INTEGER_VIEW.range).add(INTEGER_VIEW.floor),
  });
};

/** @hime5 effect-three.pixel-match.format-cases */
export const FORMAT_CASES: readonly SurfaceCase[] = [
  ...EffArray.map(filteredCase)(FILTERED),
  ...EffArray.map(integerCase)(INTEGERS),
];
