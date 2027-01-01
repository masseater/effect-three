import {
  createCustomPointLight,
  createDirectionalShadowCaster,
  tslShadow,
} from "@effect-three/shading/lights";
import { standardMaterial } from "@effect-three/shading/materials";
import { tslFloat, tslUniform } from "@effect-three/tsl/tsl";
import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation, Verdict } from "@tanstack/oracles";
import { Option, String as EffString } from "effect";

import { compileMaterialShaders } from "./material-shaders.ts";
import { collectCustomLightNodes } from "./shadow-light-hooks.ts";
import { buildGlMatShaderSpec, glMaterialProgramKey } from "./webgl2-programs.ts";

/** @hime5 effect-three.test.webgl2-programs.nums */
const NUM = {
  zero: 0,
  one: 1,
  size: 64,
  reach: 80,
  half: 0.5,
} as const;

/** @hime5 effect-three.test.webgl2-programs.authority */
const AUTHORITY =
  "WebGL2 shader spec builder and program cache key forward lightShadowNodes and customLightNodes into valid GLSL ES 3.00 shaders and produce distinct keys per hook configuration.";

const buildDualGlShadowNode = (): ReturnType<typeof tslShadow> => {
  const still = createDirectionalShadowCaster({ id: "gl-still", mapSize: NUM.size });
  const live = createDirectionalShadowCaster({ id: "gl-live", mapSize: NUM.size });
  return tslFloat(tslShadow(still).min(tslShadow(live)));
};

const verifyGlShadowAndLightForwarding = (): boolean => {
  const lightShadowNodes = [{ slot: NUM.zero, node: buildDualGlShadowNode() }];
  const flash = createCustomPointLight({
    id: "gl-flash",
    distance: NUM.reach,
    rangeNode: tslUniform(NUM.reach * NUM.reach),
    attenuationNode: tslFloat(NUM.half),
  });
  const customLightNodes = collectCustomLightNodes([flash]);
  const baseReq = {
    material: standardMaterial({ id: "gl-mat" }),
    toneMapping: "none" as const,
    layout: { key: "", extras: [] },
    mrtAttachmentCount: NUM.one,
  };
  const withHooksReq = { ...baseReq, lightShadowNodes, customLightNodes };
  const compiled = compileMaterialShaders(buildGlMatShaderSpec(withHooksReq));
  return (
    glMaterialProgramKey(baseReq) !== glMaterialProgramKey(withHooksReq) &&
    glMaterialProgramKey(withHooksReq) === glMaterialProgramKey({ ...withHooksReq }) &&
    EffString.includes("tsl_lightPosition")(compiled.fragmentGlsl) &&
    EffString.includes("sampler2DShadow")(compiled.fragmentGlsl)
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
  id: "effect-three.renderer.webgl2-program-shadow-and-light-hooks",
  owns: [
    "src/renderer/webgl2-programs.ts#buildGlMatShaderSpec",
    "src/renderer/webgl2-programs.ts#glMaterialProgramKey",
  ],
  law: {
    statement: AUTHORITY,
    authority: AUTHORITY,
    limits: "Dual WebGL2 directional casters and custom point light hook forwarding.",
  },
  histories: {
    enumerated: [{ caseId: "webgl2-program-hooks" }],
  },
  model: () => ({ ok: true }),
  driver: (_plan, observe) => {
    observe("glForwarding", verifyGlShadowAndLightForwarding());
  },
  check: (_plan, observations, expected) => checkObs(observations, "glForwarding", expected.ok),
});
