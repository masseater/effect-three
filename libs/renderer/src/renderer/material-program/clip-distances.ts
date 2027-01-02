import { LAST_OFFSET, NOTHING, VEC4_SIZE } from "@effect-three/numbers";
import { Array as EffArray } from "effect";

import type { TslHookInput } from "#/renderer/contract.ts";
import { inlineHook } from "#/renderer/surface-nodes/index.ts";
import type { MaterialDescriptor } from "#/types.ts";

/** @hime5 effect-three.renderer.clip-distances.gap-prefix */
const GAP_PREFIX = "clipGaps";

type ClipHooks = Pick<MaterialDescriptor, "hooks">;

/** @hime5 effect-three.renderer.clip-distances.lines */
interface ClipDistanceLines {
  readonly directives: readonly string[];
  readonly outputs: readonly string[];
  readonly writes: readonly string[];
}

/** @hime5 effect-three.renderer.clip-distances.unclipped */
const UNCLIPPED: ClipDistanceLines = { directives: [], outputs: [], writes: [] };

const clipGaps = ({ hooks }: ClipHooks): readonly TslHookInput[] =>
  EffArray.getSomes([hooks.clipDistanceNode, hooks.clipDistanceTailNode]);

export const clipDistanceCount = (material: ClipHooks): number =>
  clipGaps(material).length * VEC4_SIZE;

export const nameClipGaps = (material: ClipHooks): void => {
  for (const [index, gaps] of clipGaps(material).entries()) {
    inlineHook(gaps, "vec4").toVar(`${GAP_PREFIX}${String(index)}`);
  }
};

const writesTo = (target: string, count: number): readonly string[] =>
  EffArray.map((index: number) => {
    const gaps = `${GAP_PREFIX}${String(Math.trunc(index / VEC4_SIZE))}`;
    return `  ${target}[${String(index)}] = ${gaps}[${String(index % VEC4_SIZE)}];`;
  })(EffArray.range(NOTHING, count - LAST_OFFSET));

export const wgslClipDistances = (material: ClipHooks): ClipDistanceLines => {
  const count = clipDistanceCount(material);
  if (count === NOTHING) {
    return UNCLIPPED;
  }
  return {
    directives: ["enable clip_distances;"],
    outputs: [`  @builtin(clip_distances) clipDistances: array<f32, ${String(count)}>,`],
    writes: writesTo("outVert.clipDistances", count),
  };
};

export const glslClipDistances = (material: ClipHooks): ClipDistanceLines => {
  const count = clipDistanceCount(material);
  if (count === NOTHING) {
    return UNCLIPPED;
  }
  return {
    directives: ["#extension GL_ANGLE_clip_cull_distance : require"],
    outputs: [`out highp float gl_ClipDistance[${String(count)}];`],
    writes: writesTo("gl_ClipDistance", count),
  };
};
