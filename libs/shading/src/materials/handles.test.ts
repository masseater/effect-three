import { boolNode, floatNode, vec3Node, vec4Node } from "@effect-three/tsl/tsl";
import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import { Option, Predicate, String as EffString } from "effect";
import { double, record } from "fast-check";
import type { MeshPhysicalMaterial } from "three";

import type { MaterialSetupContext, TslHookInput } from "#/types.ts";

import type { MaterialDescriptor } from "./descriptors.ts";
import {
  basicMaterial,
  cloneMaterial,
  nodeMaterial,
  physicalMaterial,
  standardMaterial,
  withNodeHooks,
} from "./descriptors.ts";
import type { NodeMaterialHandle, NodeMaterialHandleOptions } from "./handles.ts";
import {
  createLineBasicNodeMaterial,
  createMeshBasicNodeMaterial,
  createMeshPhysicalNodeMaterial,
  createMeshStandardNodeMaterial,
  createNodeMaterial,
} from "./handles.ts";
import { normalizeTslHook } from "./tsl-hook.ts";

/** @hime5 effect-three.test.mat-handles.nothing */
const NOTHING = 0;

/** @hime5 effect-three.test.mat-handles.no-items */
const NO_ITEMS = 0;

/** @hime5 effect-three.test.mat-handles.sample-table */
const SAMPLE = { half: 0.5 } as const;

/** @hime5 effect-three.test.mat-handles.twice */
const TWICE = 2;

/** @hime5 effect-three.test.mat-handles.whole */
const WHOLE = 1;

/** @hime5 effect-three.test.mat-handles.runs */
const RUNS = 100;

/** @hime5 effect-three.test.mat-handles.offset-factor */
const OFFSET_FACTOR = -2;

/** @hime5 effect-three.test.mat-handles.offset-units */
const OFFSET_UNITS = -4;

/** @hime5 effect-three.test.mat-handles.frame-id */
const SAMPLE_FRAME = 7;

/** @hime5 effect-three.test.mat-handles.fixed-seeds */
const FIXED_SEEDS: readonly [number] = [WHOLE];

/** @hime5 effect-three.test.mat-handles.authority */
const AUTHORITY =
  "Mutable NodeMaterial handles support all 20 TSL slots, callbacks, CustomBlending, depthFunc, independent cloning, and backwards-compatible descriptors";

type MaterialHandlePlan = Readonly<
  Pick<MeshPhysicalMaterial, "roughness" | "metalness" | "clearcoat">
>;

/** @hime5 effect-three.test.mat-handles.plan-arb */
const matHandleArb = record({
  roughness: double({ min: 0, max: 1, noNaN: true }),
  metalness: double({ min: 0, max: 1, noNaN: true }),
  clearcoat: double({ min: 0, max: 1, noNaN: true }),
});

const buildNodeSlotOptions = (
  onDraw: (frame: number) => void,
): Partial<NodeMaterialHandleOptions> => {
  const scalar = floatNode(SAMPLE.half);
  const vec3Expr = vec3Node(WHOLE, NOTHING, NOTHING);
  const vec4Expr = vec4Node(WHOLE, SAMPLE.half, { zz: 0, ww: 1 });
  return {
    positionNode: vec3Expr,
    vertexNode: vec4Expr,
    fragmentNode: vec4Expr.ast,
    colorNode: vec3Expr,
    opacityNode: scalar,
    normalNode: vec3Expr,
    roughnessNode: scalar,
    metalnessNode: scalar,
    emissiveNode: "emissiveExpr",
    aoNode: scalar,
    clearcoatNode: scalar,
    clearcoatRoughnessNode: scalar,
    outputNode: vec4Node(WHOLE, WHOLE, { zz: 1, ww: 1 }),
    mrtNode: "mrtOut",
    maskNode: boolNode(true),
    maskShadowNode: boolNode(true),
    castShadowPositionNode: vec3Node(NOTHING, WHOLE, NOTHING),
    castShadowNode: "castShadow",
    backdropNode: "backdrop",
    backdropAlphaNode: scalar,
    setupPosition: (): TslHookInput => vec3Node(NOTHING, NOTHING, NOTHING),
    setupPositionView: (): TslHookInput => vec3Node(NOTHING, NOTHING, WHOLE),
    setupFog: (_ctx: MaterialSetupContext, out: TslHookInput): TslHookInput => out,
    onBeforeDraw: (ctx): void => {
      onDraw(ctx.frameId);
    },
  };
};

const buildSamplePhysicalHandle = (
  plan: MaterialHandlePlan,
  onDraw: (frame: number) => void,
): NodeMaterialHandle =>
  createMeshPhysicalNodeMaterial({
    id: "hero-physical",
    roughness: plan.roughness,
    metalness: plan.metalness,
    clearcoat: plan.clearcoat,
    blending: "custom",
    blendEquation: "add",
    blendSrc: "one",
    blendDst: "one-minus-src-alpha",
    depthFunc: "greater-equal",
    fog: false,
    toneMapped: false,
    forceSinglePass: true,
    polygonOffset: true,
    polygonOffsetFactor: OFFSET_FACTOR,
    polygonOffsetUnits: OFFSET_UNITS,
    premultipliedAlpha: true,
    ...buildNodeSlotOptions(onDraw),
  });

const allTwentySlotsPresent = (desc: MaterialDescriptor): boolean =>
  Option.isSome(desc.hooks.positionNode) &&
  Option.isSome(desc.hooks.vertexNode) &&
  Option.isSome(desc.hooks.fragmentNode) &&
  Option.isSome(desc.hooks.colorNode) &&
  Option.isSome(desc.hooks.opacityNode) &&
  Option.isSome(desc.hooks.normalNode) &&
  Option.isSome(desc.hooks.roughnessNode) &&
  Option.isSome(desc.hooks.metalnessNode) &&
  Option.isSome(desc.hooks.emissiveNode) &&
  Option.isSome(desc.hooks.aoNode) &&
  Option.isSome(desc.hooks.clearcoatNode) &&
  Option.isSome(desc.hooks.clearcoatRoughnessNode) &&
  Option.isSome(desc.hooks.outputNode) &&
  Option.isSome(desc.hooks.mrtNode) &&
  Option.isSome(desc.hooks.maskNode) &&
  Option.isSome(desc.hooks.maskShadowNode) &&
  Option.isSome(desc.hooks.castShadowPositionNode) &&
  Option.isSome(desc.hooks.castShadowNode) &&
  Option.isSome(desc.hooks.backdropNode) &&
  Option.isSome(desc.hooks.backdropAlphaNode);

const allCallbacksAndStatePresent = (desc: MaterialDescriptor): boolean =>
  Option.isSome(desc.hooks.setupPosition) &&
  Option.isSome(desc.hooks.setupPositionView) &&
  Option.isSome(desc.hooks.setupFog) &&
  Option.isSome(desc.hooks.onBeforeDraw) &&
  desc.blending === "custom" &&
  desc.blendEquation === "add" &&
  desc.blendSrc === "one" &&
  desc.blendDst === "one-minus-src-alpha" &&
  desc.depthFunc === "greater-equal" &&
  !desc.fog &&
  !desc.toneMapped &&
  desc.forceSinglePass &&
  desc.polygonOffset &&
  desc.polygonOffsetFactor === OFFSET_FACTOR &&
  desc.polygonOffsetUnits === OFFSET_UNITS &&
  desc.premultipliedAlpha;

const mutateClonedMaterial = (orig: Readonly<Pick<NodeMaterialHandle, "clone">>): boolean => {
  const cloned = orig.clone();
  cloned.color.red = NOTHING;
  cloned.depthFunc = "greater";
  cloned.blending = "additive";
  cloned.maskNode = boolNode(false);
  const clonedDesc = cloned.toDescriptor();
  cloned.dispose();
  return (
    cloned.disposed && clonedDesc.depthFunc === "greater" && clonedDesc.blending === "additive"
  );
};

const verifyPhysicalCloneAndCallbacks = (plan: MaterialHandlePlan): boolean => {
  const tracker = { frame: 0 };
  const orig = buildSamplePhysicalHandle(plan, (frame): void => {
    tracker.frame = frame;
  });
  const desc = orig.toDescriptor();
  if (Option.isSome(desc.hooks.onBeforeDraw)) {
    desc.hooks.onBeforeDraw.value({ frameId: SAMPLE_FRAME });
  }
  const cloneOk = mutateClonedMaterial(orig);
  const fogOk =
    Option.isSome(desc.hooks.setupFog) &&
    desc.hooks.setupFog.value({ stage: "fragment" }, "fogOut") === "fogOut";
  return (
    allTwentySlotsPresent(desc) &&
    allCallbacksAndStatePresent(desc) &&
    tracker.frame === SAMPLE_FRAME &&
    fogOk &&
    cloneOk &&
    orig.color.red === WHOLE &&
    orig.depthFunc === "greater-equal" &&
    orig.blending === "custom" &&
    !orig.disposed
  );
};

const verifyOtherFactoriesAndCompat = (): boolean => {
  const nodeMat = createNodeMaterial({ hooks: { outputNode: Option.some(floatNode(WHOLE)) } });
  const basicMat = createMeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    depthFunc: "greater",
  });
  const stdMat = createMeshStandardNodeMaterial({ roughness: 0.5, metalness: SAMPLE.half / TWICE });
  const lineMat = createLineBasicNodeMaterial({ depthTest: false, transparent: true, fog: false });
  const imm = withNodeHooks(nodeMaterial(), {
    outputNode: Option.some(vec4Node(WHOLE, WHOLE, { zz: 1, ww: 1 })),
    maskNode: Option.some(boolNode(true)),
  });
  const immClone = cloneMaterial(imm);
  return (
    nodeMat.kind === "node" &&
    Option.isSome(nodeMat.toDescriptor().hooks.outputNode) &&
    basicMat.kind === "basic" &&
    basicMat.toDescriptor().depthFunc === "greater" &&
    stdMat.kind === "standard" &&
    stdMat.toDescriptor().roughness === SAMPLE.half &&
    lineMat.kind === "line-basic" &&
    !lineMat.toDescriptor().depthTest &&
    !lineMat.toDescriptor().fog &&
    basicMaterial().kind === "basic" &&
    standardMaterial().kind === "standard" &&
    physicalMaterial().ior === WHOLE + SAMPLE.half &&
    Option.isSome(immClone.hooks.outputNode) &&
    immClone.id === imm.id
  );
};

const verifyTslHookNormalization = (): boolean => {
  const raw = normalizeTslHook("litColor * 0.9");
  const fromExpr = normalizeTslHook(floatNode(SAMPLE.half));
  const fromAst = normalizeTslHook(vec3Node(WHOLE, NOTHING, NOTHING).ast);
  return (
    raw.kind === "raw" &&
    raw.code === "litColor * 0.9" &&
    fromExpr.kind === "ast" &&
    fromExpr.wgsl.length > NO_ITEMS &&
    fromExpr.glsl.length > NO_ITEMS &&
    fromAst.kind === "ast" &&
    EffString.includes("vec3")(fromAst.wgsl) &&
    EffString.includes("vec3")(fromAst.glsl)
  );
};

const pickMatHandleObs = (observations: readonly Observation[], checkpoint: string): unknown => {
  for (const entry of observations) {
    if (entry.checkpoint === checkpoint) {
      return entry.value;
    }
  }
  return false;
};

oracleProperty({
  id: "effect-three.materials.node-material-handles-slots-blending-and-cloning",
  owns: [
    "src/materials/handles.ts#createMeshPhysicalNodeMaterial",
    "src/materials/handles.ts#createNodeMaterial",
    "src/materials/handles.ts#createMeshBasicNodeMaterial",
    "src/materials/handles.ts#createMeshStandardNodeMaterial",
    "src/materials/handles.ts#createLineBasicNodeMaterial",
    "src/materials/descriptors.ts#cloneMaterial",
    "src/materials/tsl-hook.ts#normalizeTslHook",
  ],
  law: {
    statement:
      "Mutable NodeMaterial handles preserve all 20 TSL slots, setup/draw callbacks, CustomBlending, depthFunc, independent cloning, and immutable compatibility.",
    authority: AUTHORITY,
    limits: "Roughness, metalness, and clearcoat in [0, 1].",
  },
  histories: {
    arbitrary: matHandleArb,
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: () => ({ ok: true }),
  driver: (plan, observe) => {
    observe(
      "ok",
      verifyPhysicalCloneAndCallbacks(plan) &&
        verifyOtherFactoriesAndCompat() &&
        verifyTslHookNormalization(),
    );
  },
  check: (_plan, observations, expected) => {
    const val = pickMatHandleObs(observations, "ok");
    if (!Predicate.isBoolean(val) || val !== expected.ok) {
      return Option.fromUndefinedOr(differs("ok", "ok", val, expected.ok)).pipe(
        Option.getOrElse(() => pass),
      );
    }
    return pass;
  },
});
