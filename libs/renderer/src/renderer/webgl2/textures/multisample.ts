import { NOTHING, NO_ITEMS, WHOLE, X_OFFSET } from "@effect-three/numbers";
import { Array as EffArray, Function as EffFunction, Option, pipe } from "effect";

import type { RenderTargetHandle } from "#/types.ts";

import { resolveGlDepthAttachment, resolveGlTextureFormat } from "./webgl2-formats.ts";

/** @hime5 effect-three.renderer.multisample.detached */
const DETACHED = Option.getOrNull(Option.none());

/** @hime5 effect-three.renderer.multisample.drawn-surface */
export interface DrawnSurface {
  readonly framebuffer: WebGLFramebuffer | null;
  readonly resolve: () => void;
}

/** @hime5 effect-three.renderer.multisample.sampled-surface */
interface SampledSurface {
  readonly framebuffer: WebGLFramebuffer;
  readonly buffers: readonly WebGLRenderbuffer[];
}

/** @hime5 effect-three.renderer.multisample.part */
interface SampledPart {
  readonly slot: number;
  readonly internalFormat: number;
}

/** @hime5 effect-three.renderer.multisample.settled-surface */
interface SettledSurface {
  readonly framebuffer: WebGLFramebuffer;
  readonly drawBuffers: readonly number[];
}

export const drawnDirectly = (framebuffer: WebGLFramebuffer | null): DrawnSurface => ({
  framebuffer,
  resolve: EffFunction.constVoid,
});

const sampledParts = (
  gl: WebGL2RenderingContext,
  { attachments, depthTexture }: RenderTargetHandle,
): readonly SampledPart[] => {
  const colors = pipe(
    attachments,
    EffArray.map(({ format }, index) => ({
      slot: gl.COLOR_ATTACHMENT0 + index,
      internalFormat: resolveGlTextureFormat(gl, format).internalFormat,
    })),
  );
  const depths = pipe(
    depthTexture,
    Option.map(({ format }) => ({
      slot: resolveGlDepthAttachment(gl, format),
      internalFormat: resolveGlTextureFormat(gl, format).internalFormat,
    })),
    Option.toArray,
  );
  return [...colors, ...depths];
};

const mostSamples = (gl: WebGL2RenderingContext, { internalFormat }: SampledPart): number => {
  const counts: unknown = gl.getInternalformatParameter(
    gl.RENDERBUFFER,
    internalFormat,
    gl.SAMPLES,
  );
  if (counts instanceof Int32Array) {
    return counts[X_OFFSET] ?? NOTHING;
  }
  return NOTHING;
};

const samplesFor = (
  gl: WebGL2RenderingContext,
  { samples }: RenderTargetHandle,
  parts: readonly SampledPart[],
): number => {
  if (samples === WHOLE) {
    return NOTHING;
  }
  const limits = EffArray.map((part: SampledPart) => mostSamples(gl, part))(parts);
  return Math.min(samples, ...limits);
};

type SampledSize = Pick<RenderTargetHandle, "height" | "samples" | "width">;

const attachSampled = (
  gl: WebGL2RenderingContext,
  { slot, internalFormat }: SampledPart,
  size: SampledSize,
): WebGLRenderbuffer => {
  const buffer = gl.createRenderbuffer();
  gl.bindRenderbuffer(gl.RENDERBUFFER, buffer);
  gl.renderbufferStorageMultisample(
    gl.RENDERBUFFER,
    size.samples,
    internalFormat,
    size.width,
    size.height,
  );
  gl.framebufferRenderbuffer(gl.FRAMEBUFFER, slot, gl.RENDERBUFFER, buffer);
  return buffer;
};

const makeSampled = (
  gl: WebGL2RenderingContext,
  parts: readonly SampledPart[],
  size: SampledSize,
): SampledSurface => {
  const framebuffer = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
  const buffers = EffArray.map((part: SampledPart) => attachSampled(gl, part, size))(parts);
  gl.bindRenderbuffer(gl.RENDERBUFFER, DETACHED);
  gl.bindFramebuffer(gl.FRAMEBUFFER, DETACHED);
  return { framebuffer, buffers };
};

const openSampled = (
  gl: WebGL2RenderingContext,
  target: RenderTargetHandle,
): Option.Option<SampledSurface> => {
  const parts = sampledParts(gl, target);
  const samples = samplesFor(gl, target, parts);
  if (samples === NOTHING) {
    return Option.none();
  }
  return Option.some(
    makeSampled(gl, parts, { width: target.width, height: target.height, samples }),
  );
};

const onlyBuffer = (
  gl: WebGL2RenderingContext,
  slots: readonly number[],
  kept: number,
): readonly number[] =>
  EffArray.map((slot: number) => {
    if (slot === kept) {
      return slot;
    }
    return gl.NONE;
  })(slots);

const settle = (
  gl: WebGL2RenderingContext,
  { width, height }: RenderTargetHandle,
  mask: number,
): void => {
  const extent = [NOTHING, NOTHING, width, height] as const;
  gl.blitFramebuffer(...extent, ...extent, mask, gl.NEAREST);
};

const settleColors = (
  gl: WebGL2RenderingContext,
  target: RenderTargetHandle,
  drawBuffers: readonly number[],
): void => {
  for (const slot of drawBuffers) {
    gl.readBuffer(slot);
    gl.drawBuffers([...onlyBuffer(gl, drawBuffers, slot)]);
    settle(gl, target, gl.COLOR_BUFFER_BIT);
  }
};

const resolveSampled = (
  gl: WebGL2RenderingContext,
  target: RenderTargetHandle,
  { sampled, settled }: Readonly<{ sampled: SampledSurface; settled: SettledSurface }>,
): void => {
  const { drawBuffers } = settled;
  gl.bindFramebuffer(gl.READ_FRAMEBUFFER, sampled.framebuffer);
  gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, settled.framebuffer);
  settleColors(gl, target, drawBuffers);
  if (Option.isSome(target.depthTexture)) {
    settle(gl, target, gl.DEPTH_BUFFER_BIT);
  }
  if (drawBuffers.length > NO_ITEMS) {
    gl.readBuffer(drawBuffers[X_OFFSET] ?? gl.NONE);
    gl.drawBuffers([...drawBuffers]);
  }
  gl.bindFramebuffer(gl.FRAMEBUFFER, settled.framebuffer);
};

/** @hime5 effect-three.renderer.multisample.surfaces */
interface MultisampleSurfaces {
  readonly over: (key: string, target: RenderTargetHandle, settled: SettledSurface) => DrawnSurface;
  readonly close: () => void;
}

export const multisampleSurfaces = (gl: WebGL2RenderingContext): MultisampleSurfaces => {
  const opened = new Map<string, Option.Option<SampledSurface>>();
  return {
    over: (key, target, settled): DrawnSurface => {
      const surface = opened.getOrInsertComputed(key, () => openSampled(gl, target));
      if (Option.isNone(surface)) {
        return drawnDirectly(settled.framebuffer);
      }
      const sampled = surface.value;
      return {
        framebuffer: sampled.framebuffer,
        resolve: (): void => {
          const wasCut = gl.isEnabled(gl.SCISSOR_TEST);
          gl.disable(gl.SCISSOR_TEST);
          resolveSampled(gl, target, { sampled, settled });
          if (wasCut) {
            gl.enable(gl.SCISSOR_TEST);
          }
        },
      };
    },
    close: (): void => {
      for (const surface of EffArray.getSomes(opened.values())) {
        gl.deleteFramebuffer(surface.framebuffer);
        for (const buffer of surface.buffers) {
          gl.deleteRenderbuffer(buffer);
        }
      }
      opened.clear();
    },
  };
};
