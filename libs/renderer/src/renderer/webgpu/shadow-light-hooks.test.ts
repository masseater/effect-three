import {
  ambientLight,
  createCustomPointLight,
  createDirectionalShadowCaster,
  directionalLight,
  tslShadow,
} from "@effect-three/shading/lights";
import { standardMaterial } from "@effect-three/shading/materials";
import { tslFloat, tslTexture, tslUniform, tslVec3 } from "@effect-three/tsl/tsl";
import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation, Verdict } from "@tanstack/oracles";
import { Option, Predicate, String as EffString } from "effect";
import { parseWgsl, validate } from "naga-wasm";

import { compileMaterialShaders } from "#/renderer/index.ts";
import { collectCustomLightNodes } from "#/renderer/shadow/index.ts";

import { pipelineCacheKey } from "./webgpu-pipelines.ts";

type TslHookInput = ReturnType<typeof collectCustomLightNodes>[number]["node"];

type CompiledShaders = ReturnType<typeof compileMaterialShaders>;

/** @hime5 effect-three.test.shadow-light-hooks.nums */
const PROBE = {
  zero: 0,
  one: 1,
  two: 2,
  size: 64,
  biasA: 0.0006,
  reach: 130,
  half: 0.5,
} as const;

/** @hime5 effect-three.test.shadow-light-hooks.authority */
const AUTHORITY =
  "Multi-caster shadow plans, directional caster hooks (setupShadowCoord, setupShadowFilter), and custom point light hooks (rangeNode, attenuationNode, setupLight) compile to naga-valid WGSL and produce distinct pipeline cache keys.";

const validateWgsl = (source: string): boolean => {
  const mod = parseWgsl(source);
  validate(mod).free();
  mod.free();
  return true;
};

const compileWithShadow = (id: string, node: TslHookInput): CompiledShaders =>
  compileMaterialShaders({
    material: standardMaterial({ id }),
    lightShadowNodes: [{ slot: PROBE.zero, node }],
  });

const verifyMultiCasterComposition = (): boolean => {
  const still = createDirectionalShadowCaster({ id: "sun-still", mapSize: PROBE.size });
  const live = createDirectionalShadowCaster({ id: "sun-live", mapSize: PROBE.size });
  const compiled = compileWithShadow("dual-shadow-mat", tslShadow(still).min(tslShadow(live)));
  return (
    compiled.userTextures.length === PROBE.two &&
    validateWgsl(compiled.vertexWgsl) &&
    validateWgsl(compiled.fragmentWgsl)
  );
};

const buildHookedCaster = (): ReturnType<typeof createDirectionalShadowCaster> =>
  createDirectionalShadowCaster({
    id: "hooked-sun",
    mapSize: PROBE.size,
    setupShadowCoord: (shadowPosition) => tslVec3(shadowPosition.xyz.add(PROBE.biasA)),
    setupShadowFilter: ({ depthTexture, shadowCoord }) =>
      tslTexture(depthTexture, shadowCoord.xy).compare(shadowCoord.zz),
  });

const checkShadowKeyDifference = (
  mat: ReturnType<typeof standardMaterial>,
  node: TslHookInput,
): boolean => {
  const baseReq = {
    material: mat,
    toneMapping: "none" as const,
    colorFormat: "rgba8unorm" as const,
    layout: { key: "", extras: [] },
    topology: "triangle-list" as const,
  };
  const lightShadowNodes = [{ slot: PROBE.zero, node }];
  return pipelineCacheKey(baseReq) !== pipelineCacheKey({ ...baseReq, lightShadowNodes });
};

const verifyCustomCasterHooksAndKeys = (): boolean => {
  const node = tslShadow(buildHookedCaster());
  const compiled = compileWithShadow("hooked-shadow-mat", node);
  return (
    checkShadowKeyDifference(standardMaterial({ id: "hooked-shadow-mat" }), node) &&
    validateWgsl(compiled.vertexWgsl) &&
    validateWgsl(compiled.fragmentWgsl)
  );
};

const verifyCustomPointLightHooks = (): boolean => {
  const rangeUniform = tslUniform(PROBE.reach * PROBE.reach);
  const flash = createCustomPointLight({
    id: "flash-0",
    distance: PROBE.reach,
    rangeNode: rangeUniform,
    attenuationNode: tslFloat(PROBE.half),
    setupLight: () => tslFloat(PROBE.one),
  });
  const customNodes = collectCustomLightNodes(
    [ambientLight({ id: "amb" }), directionalLight({ id: "sun" }), flash],
    (light) => ({ light, edge: tslUniform<number>(PROBE.reach) }),
  );
  const first = customNodes[PROBE.zero];
  if (
    Predicate.isUndefined(first) ||
    customNodes.length !== PROBE.one ||
    first.slot !== PROBE.one
  ) {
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
    "src/renderer/material-lit-lines.ts#emitMaterialLitFragment",
    "src/renderer/shadow/shadow-light-hooks.ts#collectCustomLightNodes",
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
