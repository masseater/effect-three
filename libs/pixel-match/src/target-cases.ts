import { HALF, ONE, ZERO } from "@effect-three/core/numbers";
import { createRenderTarget, GpuRenderer } from "@effect-three/renderer/renderer";
import { createNodeMaterial } from "@effect-three/shading/materials";
import {
  tslIVec2,
  tslScreenCoordinate,
  tslScreenUV,
  tslTexture,
  tslUv,
  tslVec4,
} from "@effect-three/tsl/tsl";
import { Array as EffArray, Effect, Option } from "effect";
import { int, ivec2, screenCoordinate, screenUV, texture, textureLoad, uv, vec4 } from "three/tsl";
import { FloatType, NearestFilter, NodeMaterial, QuadMesh, RenderTarget } from "three/webgpu";
import type { WebGPURenderer } from "three/webgpu";

import { nodeSurface } from "./node-case.ts";
import type { NodeCase } from "./node-case.ts";
import { FRAME_SIZE } from "./pixels.ts";
import type { SurfaceCase } from "./scenes.ts";

export { DRAW_CASES } from "./draw-cases.ts";
export { ORDER_CASES } from "./order-cases.ts";

/** @hime5 effect-three.pixel-match.target-cases.upstream-target */
const upstreamTarget = new RenderTarget(FRAME_SIZE, FRAME_SIZE, {
  type: FloatType,
  minFilter: NearestFilter,
  magFilter: NearestFilter,
});

/** @hime5 effect-three.pixel-match.target-cases.port-target */
const portTarget = createRenderTarget({
  id: "pixel-match-target",
  width: FRAME_SIZE,
  height: FRAME_SIZE,
  format: "rgba32float",
  minFilter: "nearest",
});

const drawUpstream = (renderer: WebGPURenderer): void => {
  const material = new NodeMaterial();
  material.fragmentNode = vec4(uv(), HALF, ONE);
  renderer.setRenderTarget(upstreamTarget);
  new QuadMesh(material).render(renderer);
  renderer.setRenderTarget(Option.getOrNull(Option.none()));
};

/** @hime5 effect-three.pixel-match.target-cases.draw-port */
const drawPort = Effect.gen(function* draw() {
  const renderer = yield* GpuRenderer;
  const material = createNodeMaterial({
    id: "pixel-match-target-fill",
    toneMapped: false,
    outputNode: tslVec4(tslUv(), HALF, ONE),
  });
  yield* renderer.renderFullscreenQuad(portTarget, material);
});

/** @hime5 effect-three.pixel-match.target-cases.upstream-texel */
const upstreamTexel = ivec2(screenCoordinate.xy.mul(HALF));

/** @hime5 effect-three.pixel-match.target-cases.port-texel */
const portTexel = tslIVec2(tslScreenCoordinate().xy.mul(HALF));

/** @hime5 effect-three.pixel-match.target-samples */
const TARGET_SAMPLES: readonly NodeCase[] = [
  {
    name: "target by screen uv",
    upstream: texture(upstreamTarget.texture, screenUV).rgb,
    port: tslTexture(portTarget, tslScreenUV()).rgb,
  },
  {
    name: "target by mesh uv",
    upstream: texture(upstreamTarget.texture, uv()).rgb,
    port: tslTexture(portTarget, tslUv()).rgb,
  },
  {
    name: "target by level",
    upstream: texture(upstreamTarget.texture, screenUV).level(int(ZERO)).rgb,
    port: tslTexture(portTarget, tslScreenUV()).level(ZERO).rgb,
  },
  {
    name: "target by texel",
    upstream: textureLoad(upstreamTarget.texture, upstreamTexel).rgb,
    port: tslTexture(portTarget).load(portTexel).rgb,
  },
];

/** @hime5 effect-three.pixel-match.target-cases */
export const TARGET_CASES: readonly SurfaceCase[] = EffArray.map((test: NodeCase): SurfaceCase => {
  const { name, upstream, port, lights } = nodeSurface(test);
  return { name, upstream, port, lights, before: { upstream: drawUpstream, port: drawPort } };
})(TARGET_SAMPLES);
