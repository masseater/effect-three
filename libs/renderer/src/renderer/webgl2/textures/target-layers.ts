import { NOTHING, WHOLE } from "@effect-three/numbers";
import { mipLevelCount } from "@effect-three/shading/textures";
import { Array as EffArray, Option, Predicate, String as EffString } from "effect";

import {
  canDownsample,
  resolveGlFilterMode,
  resolveGlWrapMode,
  targetPlace,
} from "#/renderer/targets/index.ts";
import type { RenderTargetHandle, TextureDescriptor } from "#/types.ts";

import { multisampleSurfaces } from "./multisample.ts";
import type { DrawnSurface } from "./multisample.ts";
import { resolveGlDepthAttachment, resolveGlTextureFormat } from "./webgl2-formats.ts";

/** @hime5 effect-three.renderer.target-layers.detached */
const DETACHED = Option.getOrNull(Option.none());

const bindPoint = (gl: WebGL2RenderingContext, kind: TextureDescriptor["kind"]): number => {
  if (kind === "array") {
    return gl.TEXTURE_2D_ARRAY;
  }
  if (kind === "3d") {
    return gl.TEXTURE_3D;
  }
  return gl.TEXTURE_2D;
};

const levelsOf = ({ mipmaps, width, height }: TextureDescriptor): number => {
  if (mipmaps) {
    return mipLevelCount(width, height);
  }
  return WHOLE;
};

const isUnfiltered = ({ format }: TextureDescriptor): boolean =>
  EffString.endsWith("32float")(format);

const filtersOf = (
  gl: WebGL2RenderingContext,
  desc: TextureDescriptor,
): readonly [number, number] => {
  if (isUnfiltered(desc)) {
    return [gl.NEAREST, gl.NEAREST];
  }
  return [resolveGlFilterMode(gl, desc.minFilter), resolveGlFilterMode(gl, desc.magFilter)];
};

const applySampling = (gl: WebGL2RenderingContext, desc: TextureDescriptor): void => {
  const [minFilter, magFilter] = filtersOf(gl, desc);
  const point = bindPoint(gl, desc.kind);
  gl.texParameteri(point, gl.TEXTURE_MIN_FILTER, minFilter);
  gl.texParameteri(point, gl.TEXTURE_MAG_FILTER, magFilter);
  gl.texParameteri(point, gl.TEXTURE_WRAP_S, resolveGlWrapMode(gl, desc.wrapS));
  gl.texParameteri(point, gl.TEXTURE_WRAP_T, resolveGlWrapMode(gl, desc.wrapT));
  gl.texParameteri(point, gl.TEXTURE_WRAP_R, resolveGlWrapMode(gl, desc.wrapR));
};

const reserveLevels = (gl: WebGL2RenderingContext, desc: TextureDescriptor): void => {
  const { width, height, depth } = desc;
  const point = bindPoint(gl, desc.kind);
  const { internalFormat } = resolveGlTextureFormat(gl, desc.format);
  if (point === gl.TEXTURE_2D) {
    gl.texStorage2D(point, levelsOf(desc), internalFormat, width, height);
    return;
  }
  gl.texStorage3D(point, levelsOf(desc), internalFormat, width, height, depth);
};

export const allocateTargetTexture = (
  gl: WebGL2RenderingContext,
  desc: TextureDescriptor,
): Option.Option<WebGLTexture> => {
  const texture = Option.fromNullOr(gl.createTexture());
  if (Option.isSome(texture)) {
    gl.bindTexture(bindPoint(gl, desc.kind), texture.value);
    applySampling(gl, desc);
    reserveLevels(gl, desc);
  }
  return texture;
};

/** @hime5 effect-three.renderer.target-layers.attached */
interface LayerAttachment {
  readonly slot: number;
  readonly texture: WebGLTexture;
  readonly kind: TextureDescriptor["kind"];
  readonly layer: number;
  readonly level: number;
}

export const attachTargetLayer = (
  gl: WebGL2RenderingContext,
  { slot, texture, kind, layer, level }: LayerAttachment,
): void => {
  const point = bindPoint(gl, kind);
  if (point === gl.TEXTURE_2D) {
    gl.framebufferTexture2D(gl.FRAMEBUFFER, slot, point, texture, level);
    return;
  }
  gl.framebufferTextureLayer(gl.FRAMEBUFFER, slot, texture, level, layer);
};

/** @hime5 effect-three.renderer.target-layers.opened */
interface OpenedLayer {
  readonly framebuffer: WebGLFramebuffer;
  readonly depthBuffer: Option.Option<WebGLRenderbuffer>;
}

/** @hime5 effect-three.renderer.target-layers.stored */
interface StoredTarget {
  readonly framebuffer: WebGLFramebuffer;
  readonly colorTextures: readonly WebGLTexture[];
  readonly depthTexture: Option.Option<WebGLTexture>;
  readonly drawBuffers: readonly number[];
}

const attachLevelDepth = (
  gl: WebGL2RenderingContext,
  target: RenderTargetHandle,
): Option.Option<WebGLRenderbuffer> => {
  const buffer = Option.fromNullOr(gl.createRenderbuffer());
  if (Option.isSome(buffer) && Option.isSome(target.depthTexture)) {
    const { format } = target.depthTexture.value;
    const { internalFormat } = resolveGlTextureFormat(gl, format);
    gl.bindRenderbuffer(gl.RENDERBUFFER, buffer.value);
    gl.renderbufferStorage(gl.RENDERBUFFER, internalFormat, target.width, target.height);
    const slot = resolveGlDepthAttachment(gl, format);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, slot, gl.RENDERBUFFER, buffer.value);
  }
  return buffer;
};

const attachLayerDepth = (
  gl: WebGL2RenderingContext,
  target: RenderTargetHandle,
  stored: StoredTarget,
): Option.Option<WebGLRenderbuffer> => {
  const { depthTexture } = target;
  if (Option.isNone(stored.depthTexture) || Option.isNone(depthTexture)) {
    return Option.none();
  }
  if (targetPlace(target).level > NOTHING) {
    return attachLevelDepth(gl, target);
  }
  const slot = resolveGlDepthAttachment(gl, depthTexture.value.format);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, slot, gl.TEXTURE_2D, stored.depthTexture.value, NOTHING);
  return Option.none();
};

const attachLayerColors = (
  gl: WebGL2RenderingContext,
  target: RenderTargetHandle,
  { colorTextures }: StoredTarget,
): void => {
  const { kind } = target.texture;
  for (const [index, texture] of colorTextures.entries()) {
    const slot = gl.COLOR_ATTACHMENT0 + index;
    attachTargetLayer(gl, { slot, texture, kind, ...targetPlace(target) });
  }
};

const openTargetLayer = (
  gl: WebGL2RenderingContext,
  target: RenderTargetHandle,
  stored: StoredTarget,
): Option.Option<OpenedLayer> => {
  const framebuffer = gl.createFramebuffer();
  if (Predicate.isNull(framebuffer)) {
    return Option.none();
  }
  gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
  attachLayerColors(gl, target, stored);
  const depthBuffer = attachLayerDepth(gl, target, stored);
  gl.drawBuffers([...stored.drawBuffers]);
  gl.bindFramebuffer(gl.FRAMEBUFFER, DETACHED);
  return Option.some({ framebuffer, depthBuffer });
};

/** @hime5 effect-three.renderer.target-layers.opened-surface */
interface OpenedSurface {
  readonly framebuffer: WebGLFramebuffer;
  readonly drawn: DrawnSurface;
}

/** @hime5 effect-three.renderer.target-layers.opened-layers */
export interface OpenedLayers {
  readonly open: (target: RenderTargetHandle) => Option.Option<OpenedSurface>;
  readonly close: () => void;
}

const placeKey = (target: RenderTargetHandle): string => {
  const { layer, level } = targetPlace(target);
  return `${String(layer)}:${String(level)}`;
};

export const layersOf = (gl: WebGL2RenderingContext, stored: StoredTarget): OpenedLayers => {
  const opened = new Map<string, Option.Option<OpenedLayer>>();
  const surfaces = multisampleSurfaces(gl);
  const settledOn = (target: RenderTargetHandle): Option.Option<WebGLFramebuffer> => {
    if (Predicate.isUndefined(target.slice)) {
      return Option.some(stored.framebuffer);
    }
    return opened
      .getOrInsertComputed(placeKey(target), () => openTargetLayer(gl, target, stored))
      .pipe(Option.map(({ framebuffer }) => framebuffer));
  };
  return {
    open: (target): Option.Option<OpenedSurface> =>
      settledOn(target).pipe(
        Option.map((framebuffer) => {
          const settled = { framebuffer, drawBuffers: stored.drawBuffers };
          return { framebuffer, drawn: surfaces.over(placeKey(target), target, settled) };
        }),
      ),
    close: (): void => {
      for (const layer of EffArray.getSomes(opened.values())) {
        gl.deleteFramebuffer(layer.framebuffer);
        gl.deleteRenderbuffer(Option.getOrNull(layer.depthBuffer));
      }
      opened.clear();
      surfaces.close();
    },
  };
};

export const regenerateTargetLevels = (
  gl: WebGL2RenderingContext,
  target: RenderTargetHandle,
  textures: readonly WebGLTexture[],
): void => {
  const { texture, mipmapsAutoUpdate = true } = target;
  const isBlended = canDownsample(texture) && !isUnfiltered(texture);
  if (!texture.mipmaps || !mipmapsAutoUpdate || !isBlended) {
    return;
  }
  const point = bindPoint(gl, texture.kind);
  for (const drawn of textures) {
    gl.bindTexture(point, drawn);
    gl.generateMipmap(point);
  }
  gl.bindTexture(point, DETACHED);
};
