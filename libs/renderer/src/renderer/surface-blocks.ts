import { Array as EffArray } from "effect";

import type { FragCompileContext } from "./material-shader-slots.ts";
import type { ShaderDialect } from "./material-tsl-hooks.ts";
import { emitReferencedAliases } from "./material-tsl-light-bindings.ts";
import { shadeSurface } from "./shading-body.ts";
import { resolveShadingFeatures } from "./shading-features.ts";
import { baseBlock, geometryBlock, normalBlock, syncNormalBlock } from "./surface-base.ts";
import { finishBlock, overrideBlock } from "./surface-finish.ts";
import { emitNodeBlock, surfaceInputLines } from "./surface-nodes.ts";

/** @hime5 effect-three.renderer.surface-blocks.lines */
interface SurfaceLines {
  readonly geometry: readonly string[];
  readonly normal: readonly string[];
  readonly shade: readonly string[];
}

const shadeLines = (
  ctx: FragCompileContext,
  dialect: ShaderDialect,
  rawLines: readonly string[],
): readonly string[] => {
  const { material } = ctx;
  const spec = {
    material,
    features: resolveShadingFeatures(material),
    maxLights: ctx.maxLights,
    customLights: ctx.customLightNodes ?? [],
    lightShadows: ctx.lightShadowNodes ?? [],
  };
  const surface = emitNodeBlock(dialect, "surface", () => {
    baseBlock(material);
    shadeSurface(spec);
    overrideBlock(ctx);
  });
  const finish = emitNodeBlock(dialect, "finish", () => {
    finishBlock(ctx);
  });
  return [...surface, ...rawLines, ...finish];
};

const surfaceLines = (
  ctx: FragCompileContext,
  dialect: ShaderDialect,
  rawLines: readonly string[],
): SurfaceLines => ({
  geometry: emitNodeBlock(dialect, "geometry", () => {
    geometryBlock(ctx.material);
  }),
  normal: emitNodeBlock(dialect, "normal", () => {
    normalBlock(ctx.material);
  }),
  shade: shadeLines(ctx, dialect, rawLines),
});

/** @hime5 effect-three.renderer.surface-blocks.fragment */
export interface SurfaceFragment {
  readonly corpus: string;
  readonly lines: readonly string[];
}

export const surfaceFragment = (
  ctx: FragCompileContext,
  dialect: ShaderDialect,
  rawLines: readonly string[],
): SurfaceFragment => {
  const { geometry, normal, shade } = surfaceLines(ctx, dialect, rawLines);
  const written = EffArray.join([...geometry, ...normal, ...shade], "\n");
  const synced = emitNodeBlock(dialect, "sync", () => {
    syncNormalBlock(ctx.material, written);
  });
  const corpus = EffArray.join([written, ...synced], "\n");
  return {
    corpus,
    lines: [
      ...surfaceInputLines(dialect, corpus),
      ...geometry,
      ...emitReferencedAliases(corpus, dialect, "fragment"),
      ...normal,
      ...synced,
      ...shade,
    ],
  };
};
