import { WHOLE } from "@effect-three/numbers";
import { Effect, Option, Predicate } from "effect";

import type { TextureFormat } from "#/types.ts";

import {
  createOffscreenTarget,
  drawOffscreen,
  makeOffscreenNode,
  resizeOffscreen,
  scaleSize,
} from "./offscreen-node.ts";
import type { OffscreenGraphNode, PixelSize } from "./offscreen-node.ts";
import { createQuadMat } from "./pass-target.ts";
import { resolveSampleableTexture, resolveVec4TslExpr } from "./texture-input.ts";
import type { TslTexHandle } from "./texture-input.ts";

/** @hime5 effect-three.post.render-to-texture.options */
export interface RttOptions {
  readonly size?: PixelSize;
  readonly resolutionScale?: number;
  readonly format?: TextureFormat;
  readonly autoUpdate?: boolean;
}

/** @hime5 effect-three.post.render-to-texture.node */
export interface RttGraphNode extends OffscreenGraphNode {
  readonly kind: "rtt";
  readonly source: unknown;
  resolutionScale: number;
  autoUpdate: boolean;
  textureNeedsUpdate: boolean;
}

export const tslRtt = (source: unknown, options: RttOptions = {}): RttGraphNode => {
  const output = createOffscreenTarget("rtt", options.format ?? "rgba16float");
  const material = createQuadMat(`${output.id}-quad`, resolveVec4TslExpr(source));
  const parts: Pick<
    RttGraphNode,
    "kind" | "source" | "resolutionScale" | "autoUpdate" | "textureNeedsUpdate"
  > = {
    kind: "rtt",
    source,
    resolutionScale: options.resolutionScale ?? WHOLE,
    autoUpdate: options.autoUpdate ?? true,
    textureNeedsUpdate: true,
  };
  const node: RttGraphNode = makeOffscreenNode(output, parts, {
    render: ({ renderer }, drawingSize) => {
      if (!node.autoUpdate && !node.textureNeedsUpdate) {
        return Effect.void;
      }
      node.textureNeedsUpdate = false;
      const size = options.size ?? drawingSize;
      resizeOffscreen(output, scaleSize(size, node.resolutionScale, Math.floor));
      return drawOffscreen(renderer, output, material);
    },
    release: () => {
      material.dispose();
    },
  });
  return node;
};

/** @hime5 effect-three.post.render-to-texture.sampler */
type SampleNode = Readonly<{ kind: "sample"; sample: TslTexHandle["sample"] }>;

const isSampleNode = Predicate.compose(
  Predicate.isObject,
  (val): val is SampleNode & typeof val =>
    val["kind"] === "sample" && Predicate.isFunction(val["sample"]),
);

export const tslConvertToTexture = (
  source: unknown,
  options: RttOptions = {},
): TslTexHandle | SampleNode => {
  if (isSampleNode(source)) {
    return source;
  }
  return Option.getOrElse(resolveSampleableTexture(source), () => tslRtt(source, options));
};
