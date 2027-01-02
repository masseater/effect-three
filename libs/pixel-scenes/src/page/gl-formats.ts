import { webGlFormat } from "@effect-three/renderer/renderer";
import { Array as EffArray, Effect, Option, pipe } from "effect";
import {
  FloatType,
  HalfFloatType,
  IntType,
  NoColorSpace,
  RGBAFormat,
  RGBAIntegerFormat,
  RGFormat,
  RGIntegerFormat,
  RedFormat,
  RedIntegerFormat,
  SRGBColorSpace,
  ShortType,
  UnsignedByteType,
  UnsignedInt101111Type,
  UnsignedInt5999Type,
  UnsignedIntType,
  UnsignedShortType,
  ByteType,
  RGBFormat,
  DepthFormat,
  DepthStencilFormat,
  UnsignedInt248Type,
  WebGLRenderer,
  WebGLUtils,
} from "three";

import { BLOCKS } from "#/nodes/index.ts";

type PortFormat = Parameters<typeof webGlFormat>[1];

type Converter = WebGLUtils["convert"];

type Convertible = Parameters<Converter>[0];

type PlainFormat = readonly [PortFormat, Convertible, Convertible];

/** @hime5 effect-three.pixel-match.gl-formats.plain */
const PLAIN: readonly PlainFormat[] = [
  ["r8unorm", RedFormat, UnsignedByteType],
  ["rg8unorm", RGFormat, UnsignedByteType],
  ["rgba8unorm", RGBAFormat, UnsignedByteType],
  ["rgba8snorm", RGBAFormat, ByteType],
  ["r16float", RedFormat, HalfFloatType],
  ["rgba16float", RGBAFormat, HalfFloatType],
  ["r32float", RedFormat, FloatType],
  ["rg32float", RGFormat, FloatType],
  ["rgba32float", RGBAFormat, FloatType],
  ["r16uint", RedIntegerFormat, UnsignedShortType],
  ["r16sint", RedIntegerFormat, ShortType],
  ["rg32uint", RGIntegerFormat, UnsignedIntType],
  ["rgba32sint", RGBAIntegerFormat, IntType],
  ["rgba32uint", RGBAIntegerFormat, UnsignedIntType],
  ["rgb9e5ufloat", RGBFormat, UnsignedInt5999Type],
  ["rg11b10ufloat", RGBFormat, UnsignedInt101111Type],
  ["depth32float", DepthFormat, FloatType],
  ["depth24plus-stencil8", DepthStencilFormat, UnsignedInt248Type],
];

/** @hime5 effect-three.pixel-match.gl-formats.spaces */
const SPACES = [
  ["no-color-space", NoColorSpace],
  ["srgb", SRGBColorSpace],
] as const;

/** @hime5 effect-three.pixel-match.gl-formats.both-rows */
interface BothRows {
  readonly port: readonly string[];
  readonly upstream: readonly string[];
}

const describeRow = (name: string, ...values: readonly (number | null)[]): string =>
  pipe(values, EffArray.map(String), EffArray.prepend(name), EffArray.join(" "));

const plainRows = (gl: WebGL2RenderingContext, convert: Converter): BothRows => ({
  port: EffArray.map(([name]: PlainFormat) =>
    Option.match(webGlFormat(gl, name), {
      onNone: () => name,
      onSome: ({ format, type }) => describeRow(name, format, type),
    }),
  )(PLAIN),
  upstream: EffArray.map(([name, format, type]: PlainFormat) =>
    describeRow(name, convert(format), convert(type)),
  )(PLAIN),
});

const blockRows = (gl: WebGL2RenderingContext, convert: Converter): BothRows => {
  const pairs = EffArray.cartesian(BLOCKS, SPACES);
  return {
    port: EffArray.map(([block, [space]]: Readonly<(typeof pairs)[number]>) =>
      Option.match(webGlFormat(gl, block.port, space), {
        onNone: () => `${block.port} ${space} null`,
        onSome: ({ internalFormat }) => describeRow(`${block.port} ${space}`, internalFormat),
      }),
    )(pairs),
    upstream: EffArray.map(([block, [space, upstream]]: Readonly<(typeof pairs)[number]>) =>
      describeRow(`${block.port} ${space}`, convert(block.format, upstream)),
    )(pairs),
  };
};

export const recordGlFormats: Effect.Effect<BothRows> = Effect.sync(() => {
  const renderer = new WebGLRenderer();
  const gl = renderer.getContext();
  if (!(gl instanceof WebGL2RenderingContext)) {
    return { port: ["no context"], upstream: [] };
  }
  const utils = new WebGLUtils(gl, renderer.extensions);
  const convert: Converter = (format, colorSpace) => utils.convert(format, colorSpace);
  const plain = plainRows(gl, convert);
  const block = blockRows(gl, convert);
  renderer.dispose();
  return {
    port: [...plain.port, ...block.port],
    upstream: [...plain.upstream, ...block.upstream],
  };
});
