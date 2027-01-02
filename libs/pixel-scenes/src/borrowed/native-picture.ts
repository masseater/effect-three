import { BYTE_MAX, NOTHING, VEC4_SIZE, WHOLE, X_OFFSET } from "@effect-three/numbers";
import { Array as EffArray, Option, Predicate, Schema } from "effect";
import type { WebGPURenderer } from "three/webgpu";

/** @hime5 effect-three.pixel-match.native-picture */
export const NATIVE_PICTURE = { side: 32, stripe: 5, step: 37, lift: 60, range: 191 } as const;

/** @hime5 pixel-scenes.borrowed.native-picture.native-texture */
type NativeTexture = WebGLTexture | GPUTexture;

const nativeTexels = (): Uint8Array<ArrayBuffer> => {
  const { side, stripe, step, lift, range } = NATIVE_PICTURE;
  return Uint8Array.from({ length: side * side * VEC4_SIZE }, (_byte, index) => {
    const channel = index % VEC4_SIZE;
    if (channel === VEC4_SIZE - WHOLE) {
      return BYTE_MAX;
    }
    const texel = (index - channel) / VEC4_SIZE;
    const row = Math.floor(texel / side);
    const block = Math.floor((texel % side) / stripe) + row * (channel + WHOLE);
    return lift + ((block * step) % range);
  });
};

const shapeGlTexture = (gl: WebGL2RenderingContext, target: number): readonly number[] => {
  const shapes = [
    [gl.TEXTURE_MIN_FILTER, gl.LINEAR],
    [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
    [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
    [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
  ] as const;
  return EffArray.map(([name, shape]: (typeof shapes)[number]) => {
    gl.texParameteri(target, name, shape);
    return shape;
  })(shapes);
};

const makeGlTexture = (gl: WebGL2RenderingContext): WebGLTexture => {
  const { side } = NATIVE_PICTURE;
  const target = gl.TEXTURE_2D;
  const texture = gl.createTexture();
  gl.bindTexture(target, texture);
  gl.texStorage2D(target, WHOLE, gl.RGBA8, side, side);
  const place = [target, NOTHING, NOTHING, NOTHING, side, side] as const;
  gl.texSubImage2D(...place, gl.RGBA, gl.UNSIGNED_BYTE, nativeTexels());
  shapeGlTexture(gl, target);
  gl.bindTexture(target, Option.getOrNull(Option.none()));
  return texture;
};

const makeGpuTexture = (device: GPUDevice): GPUTexture => {
  const { side } = NATIVE_PICTURE;
  const texture = device.createTexture({
    size: [side, side],
    format: "rgba8unorm",
    usage: GPUTextureUsage.TEXTURE_BINDING + GPUTextureUsage.COPY_DST,
  });
  const layout = { bytesPerRow: side * VEC4_SIZE };
  device.queue.writeTexture({ texture }, nativeTexels(), layout, [side, side]);
  return texture;
};

export const makeNativeTexture = (device: GPUDevice | WebGL2RenderingContext): NativeTexture => {
  if (device instanceof WebGL2RenderingContext) {
    return makeGlTexture(device);
  }
  return makeGpuTexture(device);
};

const ownersOf = ({ backend }: WebGPURenderer): readonly unknown[] => {
  if (Predicate.hasProperty(backend, "gl")) {
    return [backend.gl];
  }
  if (Predicate.hasProperty(backend, "device")) {
    return [backend.device];
  }
  return [];
};

/** @hime5 effect-three.pixel-match.native-device */
const NativeDevice = Schema.Union([
  Schema.instanceOf(WebGL2RenderingContext),
  Schema.instanceOf(GPUDevice),
]);

export const upstreamDevice = (
  renderer: WebGPURenderer,
): Option.Option<GPUDevice | WebGL2RenderingContext> =>
  Option.fromUndefinedOr(ownersOf(renderer)[X_OFFSET]).pipe(Option.filter(Schema.is(NativeDevice)));
