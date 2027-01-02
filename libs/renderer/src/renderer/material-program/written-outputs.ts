import { Array as EffArray, Option, Record as EffRecord } from "effect";

import type { TslHookInput } from "#/renderer/contract.ts";
import { PLAIN_OUTPUT } from "#/renderer/frame-state/index.ts";
import type { OutputPlan } from "#/renderer/frame-state/index.ts";
import { materialOutputNodes } from "#/renderer/material-hooks/index.ts";
import type { MaterialDescriptor } from "#/types.ts";

/** @hime5 effect-three.renderer.written-outputs.output */
export interface WrittenOutput {
  readonly variable: string;
  readonly node: Option.Option<TslHookInput>;
}

const nodesFor = ({ hooks }: MaterialDescriptor, { nodes }: OutputPlan): OutputPlan["nodes"] => ({
  ...nodes,
  ...materialOutputNodes(hooks.mrtNode),
});

export const writtenOutputs = (
  material: MaterialDescriptor,
  plan: OutputPlan = PLAIN_OUTPUT,
): readonly WrittenOutput[] => {
  const nodes = nodesFor(material, plan);
  return EffArray.map((name: string, index: number) => ({
    variable: `outColor${String(index)}`,
    node: EffRecord.get(nodes, name),
  }))(plan.names);
};

export const withWrittenDepth = (
  material: MaterialDescriptor,
  plan: OutputPlan = PLAIN_OUTPUT,
): MaterialDescriptor => {
  const depth = EffRecord.get(nodesFor(material, plan), "depth");
  if (Option.isNone(depth)) {
    return material;
  }
  return { ...material, hooks: { ...material.hooks, depthNode: depth } };
};

export const writtenNodes = (
  material: MaterialDescriptor,
  plan?: OutputPlan,
): readonly Option.Option<TslHookInput>[] =>
  EffArray.map(({ node }: WrittenOutput) => node)(writtenOutputs(material, plan));
