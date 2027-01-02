import {
  createCustomPointLight,
  createDirectionalShadowCaster,
} from "@effect-three/shading/lights";
import {
  createMeshStandardNodeMaterial,
  createNodeMaterial,
  standardMaterial,
} from "@effect-three/shading/materials";
import { perspectiveCamera } from "@effect-three/spatial/cameras";
import {
  tslCameraFar,
  tslCameraNear,
  tslCameraProjectionMatrix,
  tslCameraWorldMatrix,
  tslFn,
  tslLightPosition,
  tslLightShadowMatrix,
  tslMix,
  tslNormalLocal,
  tslNormalWorld,
  tslOutput,
  tslPositionLocal,
  tslPositionWorld,
  tslVarying,
  tslVec3,
  tslVec4,
  tslViewportDepthTexture,
  tslViewportLinearDepth,
} from "@effect-three/tsl/tsl";
import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation, Verdict } from "@tanstack/oracles";
import { Option, Predicate, String as EffString } from "effect";
import { parseWgsl, validate } from "naga-wasm";

import {
  compileMaterialShaders,
  computeMaterialHooksKey,
} from "#/renderer/material-program/index.ts";

import { packDrawUniforms, packMaterialUniforms, packSceneLights } from "./webgpu-pack.ts";

/** @hime5 effect-three.test.tsl-hooks-post.nums */
const PROBE = {
  zero: 0,
  one: 1,
  two: 2,
  four: 4,
  twelve: 12,
  fortyEight: 48,
  sixtyFour: 64,
  eighty: 80,
  half: 0.5,
  quarter: 0.25,
  pointEight: 0.8,
  eps: 1e-4,
} as const;

/** @hime5 effect-three.test.tsl-hooks-post.authority */
const AUTHORITY =
  "effect-three 0.3.1 shader builders pass naga-wasm WGSL validation for cameraWorldMatrix/ProjectionMatrix, sceneFogNode, vec4 fragmentNode, viewportLinearDepth, post-skinning positionWorld/normalWorld, and keyed light uniforms.";

const validateWgsl = (wgsl: string): boolean => {
  try {
    validate(parseWgsl(wgsl));
    return true;
  } catch {
    return false;
  }
};

const checkPackedCamMats = (drawBuf: Float32Array, matBuf: Float32Array, proj0: number): boolean =>
  Math.abs((drawBuf[PROBE.eighty + PROBE.twelve] ?? PROBE.zero) - PROBE.one) < PROBE.eps &&
  Math.abs((matBuf[PROBE.fortyEight] ?? PROBE.zero) - proj0) < PROBE.eps &&
  Math.abs((matBuf[PROBE.sixtyFour + PROBE.twelve] ?? PROBE.zero) - PROBE.one) < PROBE.eps;

const verifyCameraMatricesAndPacking = (): boolean => {
  const localPos4 = tslVec4(tslPositionLocal(), PROBE.one);
  const worldPos4 = tslCameraWorldMatrix().mul(tslVec4(tslPositionWorld(), PROBE.one));
  const mat = createNodeMaterial({
    id: "cam-mat",
    positionNode: tslCameraWorldMatrix().mul(localPos4).xyz,
    outputNode: tslCameraProjectionMatrix().mul(worldPos4),
  });
  const compiled = compileMaterialShaders({ material: mat });
  const cam = perspectiveCamera({
    position: { x: PROBE.one, y: PROBE.two, zz: PROBE.four },
    aspect: PROBE.one,
    near: PROBE.quarter,
    far: PROBE.eighty,
  });
  const drawBuf = packDrawUniforms(cam.worldMatrix, cam.projectionMatrix, cam);
  const matBuf = packMaterialUniforms({
    material: mat.toDescriptor(),
    camera: cam,
    lights: packSceneLights(),
    exposure: PROBE.one,
    hasAlbedoMap: PROBE.zero,
  });
  return (
    checkPackedCamMats(drawBuf, matBuf, cam.projectionMatrix[PROBE.zero]) &&
    validateWgsl(compiled.vertexWgsl) &&
    validateWgsl(compiled.fragmentWgsl)
  );
};

const makePiercedMaterial = (share: number): ReturnType<typeof createMeshStandardNodeMaterial> =>
  createMeshStandardNodeMaterial({
    id: `fog-${String(share)}`,
    setupFog: (ctx, output) => {
      if (Predicate.isUndefined(ctx.sceneFogNode)) {
        return output;
      }
      return tslMix(tslOutput(), tslVec4(PROBE.one, PROBE.one, PROBE.one, PROBE.one), share);
    },
  });

const verifyFogContextAndVec4Fragment = (): boolean => {
  const fogA = makePiercedMaterial(PROBE.quarter);
  const fogB = makePiercedMaterial(PROBE.pointEight);
  const fogNode = tslVec4(PROBE.half, PROBE.half, PROBE.half, PROBE.one);
  const keyDiff = computeMaterialHooksKey(fogA, fogNode) !== computeMaterialHooksKey(fogB, fogNode);
  const fogCompiled = compileMaterialShaders({ material: fogA, sceneFogNode: fogNode });
  const fragMat = createNodeMaterial({
    id: "vec4-frag",
    fragmentNode: tslVec4(PROBE.one, PROBE.half, PROBE.quarter, PROBE.pointEight),
  });
  const fragCompiled = compileMaterialShaders({ material: fragMat });
  return (
    keyDiff &&
    EffString.includes("outAlpha = tsl_frag_hook.w;")(fragCompiled.fragmentWgsl) &&
    EffString.includes("outAlpha = tsl_frag_hook.w;")(fragCompiled.fragmentGlsl) &&
    validateWgsl(fogCompiled.fragmentWgsl) &&
    validateWgsl(fragCompiled.fragmentWgsl)
  );
};

const buildDepthLightSkinMaterial = (): ReturnType<typeof createMeshStandardNodeMaterial> => {
  const still = createDirectionalShadowCaster({ id: "still-sun" });
  const live = createDirectionalShadowCaster({ id: "live-sun" });
  const lampA = createCustomPointLight({
    id: "flash-lamp",
    position: { x: PROBE.one, y: PROBE.two, zz: PROBE.four },
  });
  const lampB = createCustomPointLight({
    id: "flash-lamp",
    position: { x: PROBE.four, y: PROBE.one, zz: PROBE.two },
  });
  const postPosVar = tslVarying(tslPositionWorld(), "vSkinnedWorld");
  return createMeshStandardNodeMaterial({
    id: "skin-vp-light",
    positionNode: tslFn(() => {
      tslNormalLocal().assign(tslVec3(PROBE.zero, PROBE.one, PROBE.zero));
      return tslPositionLocal().add(tslVec3(PROBE.one, PROBE.zero, PROBE.zero));
    })(),
    setupPositionView: () => tslPositionWorld().add(tslNormalWorld()),
    colorNode: tslFn(() => {
      const wall = tslViewportLinearDepth()
        .mul(tslCameraFar().sub(tslCameraNear()))
        .add(tslCameraNear())
        .add(tslViewportDepthTexture());
      const shA = tslLightShadowMatrix(still).mul(tslVec4(postPosVar, PROBE.one)).xyz;
      const shB = tslLightShadowMatrix(live).mul(tslVec4(tslPositionWorld(), PROBE.one)).xyz;
      const lSum = tslLightPosition(lampA).add(tslLightPosition(lampB));
      return shA
        .add(shB)
        .add(lSum)
        .add(tslVec3(wall, wall, wall));
    })(),
  });
};

const hasViewportDepthTex = (
  textures: ReturnType<typeof compileMaterialShaders>["userTextures"],
): boolean => {
  for (const tex of textures) {
    if (tex.name === "tsl_viewport_depth_texture" && tex.isDepthSampled === true) {
      return true;
    }
  }
  return false;
};

const verifyViewportDepthAndKeyedLightsAndPostSkin = (): boolean => {
  const compiled = compileMaterialShaders({ material: buildDepthLightSkinMaterial() });
  const nodeCompiled = compileMaterialShaders({
    material: standardMaterial({ id: "daylight-open" }),
    lightShadowNodes: [
      { slot: PROBE.zero, node: tslPositionWorld().y.clamp(PROBE.zero, PROBE.one) },
    ],
  });
  return (
    hasViewportDepthTex(compiled.userTextures) &&
    EffString.includes("tsl_positionWorld = worldPos.xyz;")(compiled.vertexWgsl) &&
    compiled.userUniforms.length === PROBE.four &&
    EffString.includes("lightShadow = (lightShadow *")(nodeCompiled.fragmentWgsl) &&
    validateWgsl(compiled.vertexWgsl) &&
    validateWgsl(compiled.fragmentWgsl) &&
    validateWgsl(nodeCompiled.fragmentWgsl)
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
  id: "effect-three.renderer.tsl-hooks-and-postprocessing-031",
  owns: [
    "src/renderer/material-tsl-light-bindings.ts#emitVertPostPositionUpdates",
    "src/renderer/surface-nodes/material-tsl-light-bindings.ts#resolveKeyedLightUniform",
  ],
  law: {
    statement: AUTHORITY,
    authority: AUTHORITY,
    limits:
      "WGSL naga-wasm validation of 0.3.1 camera matrices, fog context, vec4 fragment, viewport depth, post-skinning builtins, and keyed lights.",
  },
  histories: {
    enumerated: [{ caseId: "renderer-031-shaders" }],
  },
  model: () => ({ ok: true }),
  driver: (_plan, observe) => {
    observe("cameraMats", verifyCameraMatricesAndPacking());
    observe("fogAndVec4", verifyFogContextAndVec4Fragment());
    observe("depthLightsSkin", verifyViewportDepthAndKeyedLightsAndPostSkin());
  },
  check: (_plan, observations, expected) => {
    for (const key of ["cameraMats", "fogAndVec4", "depthLightsSkin"] as const) {
      const verdict = checkObs(observations, key, expected.ok);
      if (verdict !== pass) {
        return verdict;
      }
    }
    return pass;
  },
});
