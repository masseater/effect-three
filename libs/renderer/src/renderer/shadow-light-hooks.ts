import { ONE, ZERO } from "@effect-three/core/numbers";
import {
  tslDot,
  tslFloat,
  tslLength,
  tslLightPosition,
  tslPositionWorld,
  tslSelect,
} from "@effect-three/tsl/tsl";
import { Array as EffArray, Option, Predicate } from "effect";

import type {
  CustomPointLightHandle,
  LightInput,
  TslHookInput,
  MaterialDescriptor,
} from "#/types.ts";

import { compileHookInput } from "./material-tsl-hooks.ts";
import { readSceneFogNode } from "./scene-collect.ts";
import type { CasterRule, SceneDrawItem } from "./scene-collect.ts";
import { isDirectLightKind, lightLayoutFor } from "./scene-lights.ts";
import type { LightLayout } from "./scene-lights.ts";
import type { SceneRenderInput } from "./scene-types.ts";
import { spotNodes } from "./spot-projection.ts";

export { computeMaterialHooksKey } from "./material-tsl-aliases.ts";
export { shadingVariantKey } from "./shading-features.ts";

/** @hime5 effect-three.renderer.shadow-light-hooks.custom-light-entry */
export interface CustomLightNodeEntry {
  readonly slot: number;
  readonly node: TslHookInput;
  readonly isTint?: boolean;
}

type TslInputParam = NonNullable<Parameters<typeof tslFloat>[0]>;
type TslExprValue = Extract<TslInputParam, { readonly ast: unknown }>;
type TslFloatExpr = ReturnType<typeof tslFloat>;

const isTslExprValue = (val: unknown): val is TslExprValue =>
  Predicate.isObject(val) &&
  "ast" in val &&
  "type" in val &&
  Predicate.isString(val["type"]) &&
  Predicate.isObject(val["ast"]);

const toFloatExpr = (hook: TslHookInput): Option.Option<TslFloatExpr> => {
  if (!isTslExprValue(hook)) {
    return Option.none();
  }
  if (hook.type === "bool") {
    return Option.some(tslFloat(tslSelect(hook, ONE, ZERO)));
  }
  if (hook.type === "vec2" || hook.type === "vec3" || hook.type === "vec4") {
    return Option.some(tslFloat(tslLength(hook)));
  }
  return Option.some(tslFloat(hook));
};

const isCustomPointLightHandle = (light: LightInput): light is CustomPointLightHandle =>
  "rangeSquared" in light && "setupLight" in light;

const hasCustomPointHooks = (light: CustomPointLightHandle): boolean =>
  Predicate.isNotUndefined(light.rangeNode) ||
  Predicate.isNotUndefined(light.attenuationNode) ||
  Predicate.isNotUndefined(light.setupLight) ||
  Predicate.isNotUndefined(light.lightNode);

const optionalHookToFloat = (hook: TslHookInput | undefined): Option.Option<TslFloatExpr> => {
  if (Predicate.isUndefined(hook)) {
    return Option.none();
  }
  return toFloatExpr(hook);
};

const buildRangeCullFactor = (
  rangeNode: TslHookInput | undefined,
  lightVec: TslInputParam,
): Option.Option<TslFloatExpr> =>
  optionalHookToFloat(rangeNode).pipe(
    Option.map((rangeSq) => {
      const distSq = tslDot(lightVec, lightVec);
      const inRange = rangeSq.greaterThan(ZERO).and(distSq.lessThan(rangeSq));
      return tslFloat(tslSelect(inRange, ONE, ZERO));
    }),
  );

const buildSetupLightFactor = (
  light: CustomPointLightHandle,
  lightVec: TslHookInput,
): Option.Option<TslFloatExpr> => {
  if (Predicate.isUndefined(light.setupLight)) {
    return Option.none();
  }
  return optionalHookToFloat(light.setupLight({ lightVector: lightVec }));
};

const foldMulFloats = (factors: readonly TslFloatExpr[]): Option.Option<TslFloatExpr> => {
  let acc = factors[ZERO];
  if (Predicate.isUndefined(acc)) {
    return Option.none();
  }
  for (let idx = ONE; idx < factors.length; idx += ONE) {
    const next = factors[idx];
    if (Predicate.isNotUndefined(next)) {
      acc = tslFloat(acc.mul(next));
    }
  }
  return Option.some(acc);
};

const buildCustomPointLightFactor = (
  light: CustomPointLightHandle,
): Option.Option<TslHookInput> => {
  if (!hasCustomPointHooks(light)) {
    return Option.none();
  }
  const lightVec = tslLightPosition(light).sub(tslPositionWorld());
  const candidates = [
    buildRangeCullFactor(light.rangeNode, lightVec),
    optionalHookToFloat(light.attenuationNode),
    buildSetupLightFactor(light, lightVec),
    optionalHookToFloat(light.lightNode),
  ];
  const factors = EffArray.getSomes(candidates);
  return foldMulFloats(factors);
};

const spotEntries = (light: LightInput, slot: number): readonly CustomLightNodeEntry[] => {
  if (!("projection" in light)) {
    return [];
  }
  const { strength, tint } = spotNodes(light, slot);
  return EffArray.getSomes([
    strength.pipe(Option.map((node) => ({ slot, node }))),
    tint.pipe(Option.map((node) => ({ slot, node, isTint: true }))),
  ]);
};

const customEntriesFor = (light: LightInput, slot: number): readonly CustomLightNodeEntry[] => {
  if (!isCustomPointLightHandle(light)) {
    return spotEntries(light, slot);
  }
  if (light.disposed) {
    return [];
  }
  return EffArray.fromOption(
    buildCustomPointLightFactor(light).pipe(Option.map((node) => ({ slot, node }))),
  );
};

export const collectCustomLightNodes = (
  lights: readonly LightInput[] | undefined,
): readonly CustomLightNodeEntry[] => {
  const out: CustomLightNodeEntry[] = [];
  let slot = ZERO;
  for (const light of lights ?? []) {
    if (isDirectLightKind(light.kind)) {
      out.push(...customEntriesFor(light, slot));
      slot += ONE;
    }
  }
  return out;
};

const oppositeSide = (side: MaterialDescriptor["side"]): MaterialDescriptor["side"] => {
  if (side === "front") {
    return "back";
  }
  if (side === "back") {
    return "front";
  }
  return side;
};

const shadowSideOf = (
  { side, shadowSide }: MaterialDescriptor,
  casters: CasterRule,
): MaterialDescriptor["side"] => {
  if (Predicate.isNotUndefined(shadowSide)) {
    return shadowSide;
  }
  if (casters === "casting-or-receiving") {
    return side;
  }
  return oppositeSide(side);
};

export const shadowCasterMaterial = (
  material: MaterialDescriptor,
  casters: CasterRule,
): MaterialDescriptor => ({ ...material, side: shadowSideOf(material, casters) });

const serializeShadowNodeKey = (node: TslHookInput | undefined): string => {
  const compiled = compileHookInput(Option.fromUndefinedOr(node), "wgsl");
  if (Option.isNone(compiled)) {
    return "";
  }
  return `${EffArray.join(compiled.value.statements, ";")}:${compiled.value.code}`;
};

export const serializeLightLayout = (layout: LightLayout | undefined): string => {
  if (Predicate.isUndefined(layout)) {
    return "";
  }
  return `${String(layout.capacity)}${String(layout.hasArea)}`;
};

export const serializeCustomLightNodesKey = (
  nodes: readonly CustomLightNodeEntry[] | undefined,
): string => {
  if (Predicate.isUndefined(nodes) || nodes.length === ZERO) {
    return "";
  }
  const parts: string[] = [];
  for (const item of nodes) {
    parts.push(`${String(item.slot)}=${serializeShadowNodeKey(item.node)}`);
  }
  return EffArray.join(parts, "|");
};

/** @hime5 effect-three.renderer.shadow-light-hooks.scene-nodes */
interface SceneNodes {
  readonly lightLayout: LightLayout;
  readonly sceneFogNode?: TslHookInput;
  readonly lightShadowNodes?: readonly CustomLightNodeEntry[];
  readonly customLightNodes?: readonly CustomLightNodeEntry[];
}

/** @hime5 effect-three.renderer.shadow-light-hooks.scene-nodes-spec */
interface SceneNodesSpec {
  readonly item: Pick<SceneDrawItem, "receiveShadow">;
  readonly input: SceneRenderInput;
  readonly shadowNodes: readonly CustomLightNodeEntry[];
  readonly customLightNodes: readonly CustomLightNodeEntry[];
}

export const sceneNodesFor = (spec: SceneNodesSpec): SceneNodes => {
  let nodes: SceneNodes = { lightLayout: lightLayoutFor(spec.input.lights) };
  const sceneFogNode = readSceneFogNode(spec.input);
  if (Predicate.isNotUndefined(sceneFogNode)) {
    nodes = { ...nodes, sceneFogNode };
  }
  if (spec.item.receiveShadow && spec.shadowNodes.length > ZERO) {
    nodes = { ...nodes, lightShadowNodes: spec.shadowNodes };
  }
  if (spec.customLightNodes.length > ZERO) {
    nodes = { ...nodes, customLightNodes: spec.customLightNodes };
  }
  return nodes;
};
