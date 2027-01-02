import { MIDPOINT, WHOLE } from "@effect-three/numbers";
import { GpuRenderer, createRenderTarget } from "@effect-three/renderer/renderer";
import { createNodeMaterial } from "@effect-three/shading/materials";
import { createFramebufferTexture } from "@effect-three/shading/textures";
import { tslTexture, tslUv, tslVec4 } from "@effect-three/tsl/tsl";
import { Array as EffArray, Effect, Option } from "effect";
import { texture, uv, vec4 } from "three/tsl";
import {
  FramebufferTexture,
  HalfFloatType,
  NodeMaterial,
  QuadMesh,
  RenderTarget,
  UnsignedByteType,
  Vector4,
} from "three/webgpu";
import type { WebGPURenderer } from "three/webgpu";

import { FRAME_SIZE, PORT, UPSTREAM, nodeSurface } from "#/node-case.ts";

type SurfaceCase = ReturnType<typeof nodeSurface>;

/** @hime5 effect-three.pixel-match.copied-region */
interface CopiedRegion {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** @hime5 effect-three.pixel-match.copied-whole */
const WHOLE_FRAME = { x: 0, y: 0, width: FRAME_SIZE, height: FRAME_SIZE } as const;

/** @hime5 effect-three.pixel-match.copied-recipe */
interface CopyRecipe {
  readonly name: string;
  readonly region: CopiedRegion;
  readonly format: "rgba8unorm" | "rgba16float";
}

/** @hime5 effect-three.pixel-match.copied-types */
const TYPES = { rgba8unorm: UnsignedByteType, rgba16float: HalfFloatType } as const;

/** @hime5 effect-three.pixel-match.copied-screen */
const SCREEN = Option.getOrNull(Option.none());

const upstreamCopy = ({
  region,
  format,
}: CopyRecipe): Readonly<{
  copied: FramebufferTexture;
  draw: (renderer: WebGPURenderer) => void;
}> => {
  const copied = new FramebufferTexture(region.width, region.height);
  const target = new RenderTarget(FRAME_SIZE, FRAME_SIZE, { type: TYPES[format] });
  const material = new NodeMaterial();
  material.fragmentNode = vec4(uv(), MIDPOINT, WHOLE);
  return {
    copied,
    draw: (renderer): void => {
      renderer.setRenderTarget(target);
      new QuadMesh(material).render(renderer);
      const { x, y, width, height } = region;
      renderer.copyFramebufferToTexture(copied, new Vector4(x, y, width, height));
      renderer.setRenderTarget(SCREEN);
    },
  };
};

const colorCase = (recipe: CopyRecipe): SurfaceCase => {
  const { name, region, format } = recipe;
  const ahead = upstreamCopy(recipe);
  const copied = createFramebufferTexture({ id: name, width: region.width, height: region.height });
  const target = createRenderTarget({ width: FRAME_SIZE, height: FRAME_SIZE, format });
  const material = createNodeMaterial({
    id: `${name} fill`,
    toneMapped: false,
    outputNode: tslVec4(tslUv(), MIDPOINT, WHOLE),
  });
  const shown = nodeSurface({
    name,
    upstream: texture(ahead.copied, UPSTREAM.uv).rgb,
    port: tslTexture(copied, PORT.uv).rgb,
  });
  return {
    ...shown,
    before: {
      upstream: ahead.draw,
      port: Effect.gen(function* copyFrame() {
        const renderer = yield* GpuRenderer;
        yield* renderer.renderFullscreenQuad(target, material);
        yield* renderer.setRenderTarget(target);
        yield* renderer.copyFramebufferToTexture(copied, region);
        yield* renderer.setRenderTarget(SCREEN);
      }),
    },
  };
};

/** @hime5 effect-three.pixel-match.copied-recipes */
const RECIPES: readonly CopyRecipe[] = [
  { name: "a copied frame", region: WHOLE_FRAME, format: "rgba8unorm" },
  { name: "a copied half float frame", region: WHOLE_FRAME, format: "rgba16float" },
  {
    name: "a copied corner",
    region: { x: 16, y: 8, width: 48, height: 40 },
    format: "rgba8unorm",
  },
];

/** @hime5 effect-three.pixel-match.copied-cases */
export const COPIED_CASES: readonly SurfaceCase[] = EffArray.map(colorCase)(RECIPES);
