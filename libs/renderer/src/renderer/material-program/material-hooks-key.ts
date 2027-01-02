import { Array as EffArray, Option, Record as EffRecord } from "effect";

import type { TslHookInput } from "#/renderer/contract.ts";
import { PLAIN_OUTPUT } from "#/renderer/frame-state/index.ts";
import type { OutputPlan } from "#/renderer/frame-state/index.ts";
import { lightingModelNodes } from "#/renderer/lighting/index.ts";
import {
  compileHookInput,
  extractAttachedUpdates,
  materialOutputNodes,
  resolveFogHookOption,
  resolveSetupHookOption,
} from "#/renderer/material-hooks/index.ts";
import type { HookStage, ObjectUpdateCallback } from "#/renderer/material-hooks/index.ts";
import {
  displacementNode,
  layerHookSlots,
  surfaceMapNodes,
} from "#/renderer/surface-nodes/index.ts";
import type { CustomLightNodeSpec } from "#/renderer/surface-nodes/index.ts";
import { normalizeMaterialInput } from "#/renderer/targets/index.ts";
import type { CoordinateSystemKind, MaterialDescriptor, MaterialInput } from "#/types.ts";

export type { TslHookInput } from "#/renderer/contract.ts";
export type { UserTextureBinding, UserUniformBinding } from "#/renderer/surface-nodes/index.ts";

const hookKeyFragment = (hookOpt: Option.Option<TslHookInput>): string => {
  if (Option.isNone(hookOpt)) {
    return "";
  }
  const compiled = compileHookInput(hookOpt, "wgsl");
  if (Option.isNone(compiled)) {
    return "";
  }
  return `${EffArray.join(compiled.value.statements, ";")}:${compiled.value.code}`;
};

const hashSetupClosure = (
  setupOpt: MaterialDescriptor["hooks"]["setupPosition"],
  stage: HookStage,
): string => {
  if (Option.isNone(setupOpt)) {
    return "";
  }
  const gpuOut = hookKeyFragment(resolveSetupHookOption(setupOpt, "webgpu", stage));
  const glOut = hookKeyFragment(resolveSetupHookOption(setupOpt, "webgl2", stage));
  return `${gpuOut}~${glOut}`;
};

const hashFog = (material: MaterialDescriptor, sceneFogNode?: TslHookInput): string => {
  const gpuOut = hookKeyFragment(resolveFogHookOption(material, sceneFogNode, "webgpu"));
  const glOut = hookKeyFragment(resolveFogHookOption(material, sceneFogNode, "webgl2"));
  return `${gpuOut}~${glOut}`;
};

const outputSlots = (nodes: OutputPlan["nodes"]): readonly Option.Option<TslHookInput>[] =>
  EffArray.map(EffRecord.values(nodes), Option.some);

const allHookSlots = (material: MaterialDescriptor): readonly Option.Option<TslHookInput>[] => [
  material.hooks.positionNode,
  material.hooks.vertexNode,
  material.hooks.fragmentNode,
  material.hooks.colorNode,
  material.hooks.opacityNode,
  material.hooks.normalNode,
  material.hooks.roughnessNode,
  material.hooks.metalnessNode,
  material.hooks.emissiveNode,
  material.hooks.aoNode,
  material.hooks.clearcoatNode,
  material.hooks.clearcoatRoughnessNode,
  material.hooks.outputNode,
  ...material.hooks.mrtNode.pipe(materialOutputNodes, outputSlots),
  material.hooks.maskNode,
  material.hooks.maskShadowNode,
  material.hooks.castShadowPositionNode,
  material.hooks.clipDistanceNode,
  material.hooks.clipDistanceTailNode,
  material.hooks.castShadowNode,
  material.hooks.backdropNode,
  material.hooks.backdropAlphaNode,
  ...lightingModelNodes(material),
  ...layerHookSlots(material),
  displacementNode(material),
  ...surfaceMapNodes(material),
];

export const outputPlanKey = ({ names, nodes }: OutputPlan = PLAIN_OUTPUT): string => {
  const written = EffArray.map(EffRecord.toEntries(nodes), ([name, node]) => {
    const code = hookKeyFragment(Option.some(node));
    return `${name}=${code}`;
  });
  return EffArray.join([...names, ...written], ",");
};

export const computeMaterialHooksKey = (
  materialInput: MaterialInput,
  sceneFogNode?: TslHookInput,
): string => {
  const mat = normalizeMaterialInput(materialInput);
  const parts: string[] = [];
  for (const slot of allHookSlots(mat)) {
    parts.push(hookKeyFragment(slot));
  }
  parts.push(
    hashSetupClosure(mat.hooks.setupPosition, "vertex"),
    hashSetupClosure(mat.hooks.setupPositionView, "vertex"),
    hashFog(mat, sceneFogNode),
  );
  return EffArray.join(parts, "|");
};

const collectSpecHookSlots = (
  material: MaterialDescriptor,
  spec: MaterialUpdateCollectSpec = {},
): readonly Option.Option<TslHookInput>[] => {
  const {
    coordinateSystem = "webgpu",
    sceneFogNode,
    lightShadowNodes = [],
    customLightNodes = [],
    outputs = PLAIN_OUTPUT,
  } = spec;
  const slots: Option.Option<TslHookInput>[] = [
    ...allHookSlots(material),
    resolveSetupHookOption(material.hooks.setupPosition, coordinateSystem, "vertex"),
    resolveSetupHookOption(material.hooks.setupPositionView, coordinateSystem, "vertex"),
    resolveFogHookOption(material, sceneFogNode, coordinateSystem),
    ...outputSlots(outputs.nodes),
  ];
  for (const entry of [...lightShadowNodes, ...customLightNodes]) {
    slots.push(Option.some(entry.node));
  }
  return slots;
};

export const collectMaterialObjectUpdates = (
  material: MaterialDescriptor,
  spec?: MaterialUpdateCollectSpec,
): readonly ObjectUpdateCallback[] => {
  const seen = new Set<ObjectUpdateCallback>();
  for (const slot of collectSpecHookSlots(material, spec)) {
    if (Option.isSome(slot)) {
      for (const cb of extractAttachedUpdates(slot.value)) {
        seen.add(cb);
      }
    }
  }
  const out = [...seen];
  if (Option.isSome(material.hooks.onBeforeDraw)) {
    const before = material.hooks.onBeforeDraw.value;
    out.push((ev) => {
      before({ frameId: ev.frameId, object: ev.object });
    });
  }
  return out;
};

/** @hime5 effect-three.renderer.material-aliases.update-spec */
export interface MaterialUpdateCollectSpec {
  readonly coordinateSystem?: CoordinateSystemKind;
  readonly sceneFogNode?: TslHookInput;
  readonly lightShadowNodes?: readonly CustomLightNodeSpec[];
  readonly customLightNodes?: readonly CustomLightNodeSpec[];
  readonly outputs?: OutputPlan | undefined;
}
