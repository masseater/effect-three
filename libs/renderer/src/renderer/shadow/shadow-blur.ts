import { FLIPPED, NOTHING, VEC2_SIZE, WHOLE } from "@effect-three/numbers";
import { createNodeMaterial } from "@effect-three/shading/materials";
import {
  tslFloat,
  tslFn,
  tslInt,
  tslLoop,
  tslScreenCoordinate,
  tslSelect,
  tslTexture,
  tslVec2,
  tslVec4,
} from "@effect-three/tsl/tsl";

import { createRenderTarget } from "#/renderer/targets/index.ts";
import type {
  DirectionalShadowCasterHandle,
  LightDescriptor,
  NodeMaterialHandle,
  RenderTargetHandle,
} from "#/types.ts";

type ShadowMap = DirectionalShadowCasterHandle["shadowMap"];

type FloatNode = ReturnType<typeof tslFloat>;

type Vec4Node = ReturnType<typeof tslVec4>;

/** @hime5 effect-three.renderer.shadow-blur.pass */
export interface ShadowBlurPass {
  readonly target: RenderTargetHandle;
  readonly material: NodeMaterialHandle;
}

/** @hime5 effect-three.renderer.shadow-blur.recipe */
interface BlurRecipe {
  readonly source: unknown;
  readonly offset: (along: FloatNode) => ReturnType<typeof tslVec2>;
  readonly square: (texel: Vec4Node) => FloatNode;
}

const sampleSpacing = (map: ShadowMap): Readonly<{ start: FloatNode; stride: FloatNode }> => {
  const isSingle = map.blurSamples.lessThanEqual(WHOLE);
  const between = tslFloat(VEC2_SIZE).div(map.blurSamples.sub(WHOLE));
  return {
    start: tslFloat(tslSelect(isSingle, NOTHING, FLIPPED)),
    stride: tslFloat(tslSelect(isSingle, NOTHING, between)),
  };
};

const blurredMoments = (map: ShadowMap, { source, offset, square }: BlurRecipe): Vec4Node => {
  const mean = tslFloat(NOTHING).toVar();
  const squaredMean = tslFloat(NOTHING).toVar();
  const { start, stride } = sampleSpacing(map);
  tslLoop({ start: 0, end: tslInt(map.blurSamples) }, ({ index }) => {
    const step = tslFloat(index).mul(stride);
    const along = tslFloat(start.add(step).mul(map.radius));
    const uv = tslScreenCoordinate().xy.add(offset(along)).div(map.mapSize);
    const texel = tslTexture(source, uv).level(NOTHING).toVar();
    mean.addAssign(texel.x);
    squaredMean.addAssign(square(tslVec4(texel)));
  });
  const average = mean.div(map.blurSamples).toVar();
  const variance = squaredMean.div(map.blurSamples).sub(average.mul(average));
  return tslVec4(average, variance.max(NOTHING).sqrt(), NOTHING, WHOLE);
};

const blurMaterial = (map: ShadowMap, id: string, recipe: BlurRecipe): NodeMaterialHandle => {
  const shade = tslFn(() => blurredMoments(map, recipe));
  return createNodeMaterial({
    id,
    toneMapped: false,
    depthTest: false,
    depthWrite: false,
    blending: "none",
    outputNode: shade(),
  });
};

const momentsTarget = ({ moments }: ShadowMap, id: string): RenderTargetHandle =>
  createRenderTarget({
    id,
    width: moments.width,
    height: moments.height,
    format: "rg16float",
    hasDepth: false,
  });

const makeBlurPasses = (map: ShadowMap): readonly ShadowBlurPass[] => {
  const { id } = map.moments;
  const vertical = momentsTarget(map, `${id}-vertical`);
  return [
    {
      target: vertical,
      material: blurMaterial(map, `${id}-blur-vertical`, {
        source: map.depthTexture,
        offset: (along) => tslVec2(NOTHING, along),
        square: (texel) => tslFloat(texel.x.mul(texel.x)),
      }),
    },
    {
      target: momentsTarget(map, id),
      material: blurMaterial(map, `${id}-blur-horizontal`, {
        source: vertical,
        offset: (along) => tslVec2(along, NOTHING),
        square: (texel) => tslFloat(texel.y.mul(texel.y).add(texel.x.mul(texel.x))),
      }),
    },
  ];
};

/** @hime5 effect-three.renderer.shadow-blur.by-map */
const PASSES = new WeakMap<ShadowMap, readonly ShadowBlurPass[]>();

export const shadowBlurPasses = (
  map: ShadowMap,
  filter: LightDescriptor["shadow"]["filter"],
): readonly ShadowBlurPass[] => {
  if (filter !== "vsm") {
    return [];
  }
  const passes = PASSES.getOrInsertComputed(map, () => makeBlurPasses(map));
  for (const { target } of passes) {
    target.setSize(map.moments.width, map.moments.height);
  }
  return passes;
};
