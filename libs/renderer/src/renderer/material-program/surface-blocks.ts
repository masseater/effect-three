import { Array as EffArray } from "effect";

import { resolveShadingFeatures, shadeSurface } from "#/renderer/lighting/index.ts";
import type { ShaderDialect } from "#/renderer/material-hooks/index.ts";
import {
  emitNodeBlock,
  geometryBlock,
  normalBlock,
  syncNormalBlock,
} from "#/renderer/surface-nodes/index.ts";

import type { FragCompileContext } from "./material-shader-slots.ts";
import { declareAliases, withStageInputs } from "./stage-aliases.ts";
import { baseBlock } from "./surface-base.ts";
import { finishBlock, overrideBlock } from "./surface-finish.ts";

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
    hasAreaLights: ctx.lightLayout.hasArea,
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
    lines: withStageInputs("fragment", dialect, [
      ...geometry,
      ...declareAliases(
        { stage: "fragment", side: ctx.material.side, material: ctx.material },
        dialect,
        corpus,
      ),
      ...normal,
      ...synced,
      ...shade,
    ]),
  };
};
