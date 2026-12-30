import {
  ambientLight,
  createCustomPointLight,
  createDirectionalShadowCaster,
  directionalLight,
} from "@effect-three/shading/lights";
import { standardMaterial } from "@effect-three/shading/materials";
import { tslFloat, tslTexture, tslUniform, tslVec3 } from "@effect-three/tsl/tsl";
import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation, Verdict } from "@tanstack/oracles";
import { Option, Predicate, String as EffString } from "effect";
import { parseWgsl, validate } from "naga-wasm";

import { collectShadowPassPlan, createRendererRuntimeState } from "./backend-shared.ts";
import { compileMaterialShaders } from "./material-shaders.ts";
import {
  collectCustomLightNodes,
  resolveCombinedShadowNode,
  resolveEffectiveShadowBias,
} from "./shadow-light-hooks.ts";
import { pipelineCacheKey } from "./webgpu-pipelines.ts";

/** @hime5 effect-three.test.shadow-light-hooks.nums */
const NUM = {
  zero: 0,
  one: 1,
  two: 2,
  size: 64,
  biasA: 0.0006,
  biasB: 0.00012,
  swellA: 0.24,
  swellB: 0.08,
  softA: 1.9,
  softB: 2.1,
  reach: 130,
  half: 0.5,
} as const;

/** @hime5 effect-three.test.shadow-light-hooks.authority */
const AUTHORITY =
  "Multi-caster shadow plans, directional caster hooks (setupShadowCoord, setupShadowFilter, depthBiasLift, normalOffsetSwell, softness), and custom point light hooks (rangeNode, attenuationNode, setupLight) compile to naga-valid WGSL and produce distinct pipeline cache keys.";

const makeTestState = (): ReturnType<typeof createRendererRuntimeState> =>
  createRendererRuntimeState({
    backend: "webgpu",
    width: NUM.size,
    height: NUM.size,
    pixelRatio: NUM.one,
    toneMapping: "none",
    toneMappingExposure: NUM.one,
  });

const validateWgsl = (source: string): boolean => {
  const mod = parseWgsl(source);
  validate(mod).free();
  mod.free();
  return true;
};

const verifyMultiCasterComposition = (): boolean => {
  const state = makeTestState();
  const still = createDirectionalShadowCaster({
    id: "sun-still",
    mapSize: NUM.size,
    depthBiasLift: NUM.biasA,
    normalOffsetSwell: NUM.swellA,
    softness: NUM.softA,
  });
  const live = createDirectionalShadowCaster({
    id: "sun-live",
    mapSize: NUM.size,
    depthBiasLift: NUM.biasB,
    normalOffsetSwell: NUM.swellB,
    softness: NUM.softB,
  });
  const plan = collectShadowPassPlan([], [still, live], {
    store: state.shadowTargets,
    depthMode: "webgpu-zero-to-one",
  });
  const first = plan[NUM.zero];
  const combined = resolveCombinedShadowNode(plan);
  if (Predicate.isUndefined(first) || Option.isNone(combined)) {
    return false;
  }
  const compiled = compileMaterialShaders({
    material: standardMaterial({ id: "dual-shadow-mat" }),
    hasShadowMap: true,
    customShadowNode: combined.value,
  });
  return (
    plan.length === NUM.two &&
    resolveEffectiveShadowBias(first) === NUM.biasA &&
    compiled.userTextures.length >= NUM.two &&
    validateWgsl(compiled.vertexWgsl) &&
    validateWgsl(compiled.fragmentWgsl)
  );
};

const buildHookedCaster = (): ReturnType<typeof createDirectionalShadowCaster> =>
  createDirectionalShadowCaster({
    id: "hooked-sun",
    mapSize: NUM.size,
    bias: NUM.biasA,
    setupShadowCoord: () => tslVec3(NUM.half, NUM.half, NUM.half),
    setupShadowFilter: ({ depthTexture, shadowCoord }) => {
      if (Predicate.isObject(shadowCoord) && "ast" in shadowCoord && "type" in shadowCoord) {
        const coord = tslVec3(NUM.half, NUM.half, NUM.half);
        return tslTexture(depthTexture, coord.xy).compare(coord.zz);
      }
      return tslFloat(NUM.one);
    },
  });

const checkShadowKeyDifference = (
  mat: ReturnType<typeof standardMaterial>,
  customShadowNode: NonNullable<Parameters<typeof compileMaterialShaders>[0]["customShadowNode"]>,
): boolean => {
  const baseReq = {
    material: mat,
    toneMapping: "none" as const,
    colorFormat: "rgba8unorm" as const,
    layout: { key: "", extras: [] },
    topology: "triangle-list" as const,
    hasShadowMap: true,
  };
  return pipelineCacheKey(baseReq) !== pipelineCacheKey({ ...baseReq, customShadowNode });
};

const verifyCustomCasterHooksAndKeys = (): boolean => {
  const state = makeTestState();
  const plan = collectShadowPassPlan([], [buildHookedCaster()], {
    store: state.shadowTargets,
    depthMode: "webgpu-zero-to-one",
  });
  const nodeOpt = resolveCombinedShadowNode(plan);
  if (Option.isNone(nodeOpt)) {
    return false;
  }
  const mat = standardMaterial({ id: "hooked-shadow-mat" });
  const compiled = compileMaterialShaders({
    material: mat,
    hasShadowMap: true,
    customShadowNode: nodeOpt.value,
  });
  return (
    checkShadowKeyDifference(mat, nodeOpt.value) &&
    validateWgsl(compiled.vertexWgsl) &&
    validateWgsl(compiled.fragmentWgsl)
  );
};

const verifyCustomPointLightHooks = (): boolean => {
  const rangeUniform = tslUniform(NUM.reach * NUM.reach);
  const flash = createCustomPointLight({
    id: "flash-0",
    distance: NUM.reach,
    rangeNode: rangeUniform,
    attenuationNode: tslFloat(NUM.half),
    setupLight: () => tslFloat(NUM.one),
  });
  const customNodes = collectCustomLightNodes([
    ambientLight({ id: "amb" }),
    directionalLight({ id: "sun" }),
    flash,
  ]);
  const first = customNodes[NUM.zero];
  if (Predicate.isUndefined(first) || customNodes.length !== NUM.one || first.slot !== NUM.one) {
    return false;
  }
  const compiled = compileMaterialShaders({
    material: standardMaterial({ id: "flash-mat" }),
    customLightNodes: customNodes,
  });
  return (
    EffString.includes("tsl_lightPosition")(compiled.fragmentWgsl) &&
    validateWgsl(compiled.vertexWgsl) &&
    validateWgsl(compiled.fragmentWgsl)
  );
};

const checkObs = (
  observations: readonly Observation[],
  key: string,
  expectedVal: boolean,
): Verdict => {
  for (const item of observations) {
    if (item.checkpoint === key) {
      if (item.value === expectedVal) {
        return pass;
      }
      return Option.getOrElse(
        Option.fromUndefinedOr(differs(key, key, item.value, expectedVal)),
        () => pass,
      );
    }
  }
  return Option.getOrElse(
    Option.fromUndefinedOr(differs(key, key, false, expectedVal)),
    () => pass,
  );
};

oracleProperty({
  id: "effect-three.renderer.shadow-and-point-light-hooks",
  owns: [
    "src/renderer/shadow-light-hooks.ts#resolveCombinedShadowNode",
    "src/renderer/shadow-light-hooks.ts#collectCustomLightNodes",
  ],
  law: {
    statement: AUTHORITY,
    authority: AUTHORITY,
    limits: "Dual directional casters, custom shadow hooks, and custom point light hooks.",
  },
  histories: {
    enumerated: [{ caseId: "shadow-and-point-hooks" }],
  },
  model: () => ({ ok: true }),
  driver: (_plan, observe) => {
    observe("multiCaster", verifyMultiCasterComposition());
    observe("casterHooks", verifyCustomCasterHooksAndKeys());
    observe("pointLightHooks", verifyCustomPointLightHooks());
  },
  check: (_plan, observations, expected) => {
    for (const key of ["multiCaster", "casterHooks", "pointLightHooks"] as const) {
      const verdict = checkObs(observations, key, expected.ok);
      if (verdict !== pass) {
        return verdict;
      }
    }
    return pass;
  },
});
