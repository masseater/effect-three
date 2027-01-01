import { ONE, ZERO } from "@effect-three/core/numbers";
import { tslTexture } from "@effect-three/tsl/tsl";
import { Effect } from "effect";

import type {
  NodeMaterialHandle,
  RenderTargetHandle,
  RendererHostLike,
  TextureFormat,
} from "#/types.ts";

import { createPassRenderTarget, registerOwnedTex, unregisterTexNameOwner } from "./pass-target.ts";
import type { NodeFrameContext } from "./pass-target.ts";
import type { TslTexHandle } from "./texture-input.ts";

/** @hime5 effect-three.post.offscreen-node.counter */
const TARGET_COUNTER = { id: ZERO };

/** @hime5 effect-three.post.offscreen-node.target */
export interface OffscreenTarget {
  readonly id: string;
  readonly renderTarget: RenderTargetHandle;
  readonly texNode: TslTexHandle;
}

/** @hime5 effect-three.post.offscreen-node.graph-node */
export interface OffscreenGraphNode extends TslTexHandle {
  readonly renderTarget: RenderTargetHandle;
  readonly getTextureNode: () => TslTexHandle;
  readonly updateBefore: (frame: NodeFrameContext) => Effect.Effect<void>;
  readonly dispose: () => void;
}

/** @hime5 effect-three.post.offscreen-node.size */
export interface PixelSize {
  readonly width: number;
  readonly height: number;
}

export const createOffscreenTarget = (prefix: string, format: TextureFormat): OffscreenTarget => {
  TARGET_COUNTER.id += ONE;
  const id = `${prefix}-${String(TARGET_COUNTER.id)}`;
  const renderTarget = createPassRenderTarget(`${id}-rt`, {
    width: ONE,
    height: ONE,
    format,
    samples: ONE,
    hasDepth: false,
  });
  return { id, renderTarget, texNode: tslTexture(renderTarget.texture) };
};

export const resizeOffscreen = (target: OffscreenTarget, size: PixelSize): void => {
  const { renderTarget, texNode } = target;
  renderTarget.setSize(size.width, size.height);
  texNode.value = renderTarget.texture;
};

export const scaleSize = (
  size: PixelSize,
  scale: number,
  round: (value: number) => number,
): PixelSize => ({
  width: Math.max(ONE, round(size.width * scale)),
  height: Math.max(ONE, round(size.height * scale)),
});

export const drawOffscreen = (
  renderer: RendererHostLike,
  target: OffscreenTarget,
  material: NodeMaterialHandle,
): Effect.Effect<void> => renderer.renderFullscreenQuad(target.renderTarget, material);

export const makeOffscreenNode = <TParts extends object>(
  output: OffscreenTarget,
  parts: TParts,
  hooks: Readonly<{
    render: (frame: NodeFrameContext, size: PixelSize) => Effect.Effect<void>;
    release: () => void;
  }>,
): OffscreenGraphNode & TParts => {
  const { renderTarget, texNode } = output;
  const node = Object.assign(texNode, parts, {
    renderTarget,
    getTextureNode: (): TslTexHandle => texNode,
    updateBefore: (frame: NodeFrameContext): Effect.Effect<void> =>
      Effect.gen(function* update() {
        if (!renderTarget.disposed) {
          const size = yield* frame.renderer.getDrawingBufferSize;
          yield* hooks.render(frame, size);
        }
      }),
    dispose: (): void => {
      if (!renderTarget.disposed) {
        renderTarget.dispose();
        hooks.release();
        unregisterTexNameOwner(texNode.textureName);
      }
    },
  });
  registerOwnedTex(texNode, node);
  return node;
};
