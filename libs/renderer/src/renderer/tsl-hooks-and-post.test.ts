import {
  createCustomPointLight,
  createDirectionalShadowCaster,
} from "@effect-three/shading/lights";
import {
  createMeshStandardNodeMaterial,
  createNodeMaterial,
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
  tslShadowFactor,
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

import { compileMaterialShaders } from "./material-shaders.ts";
import { computeMaterialHooksKey } from "./material-tsl-aliases.ts";
import { packDrawUniforms, packMaterialUniforms } from "./webgpu-pack.ts";

/** @hime5 effect-three.test.tsl-hooks-post.nums */
const NUM = {
  zero: 0,
  one: 1,
  two: 2,
  four: 4,
  twelve: 12,
  seventyTwo: 72,
  eighty: 80,
  eightyEight: 88,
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

const makeEmptyLights = (): Parameters<typeof packMaterialUniforms>[0]["lights"] => ({
  lightCount: NUM.zero,
  ambient: [NUM.zero, NUM.zero, NUM.zero],
  hemiSky: [NUM.zero, NUM.zero, NUM.zero],
  hemiGround: [NUM.zero, NUM.zero, NUM.zero],
  hemiDir: [NUM.zero, NUM.one, NUM.zero],
  hasHemi: NUM.zero,
  posType: new Float32Array(NUM.four),
  colorInt: new Float32Array(NUM.four),
  dirDecay: new Float32Array(NUM.four),
  spotParams: new Float32Array(NUM.four),
});

const checkPackedCamMats = (drawBuf: Float32Array, matBuf: Float32Array, proj0: number): boolean =>
  Math.abs((drawBuf[NUM.eighty + NUM.twelve] ?? NUM.zero) - NUM.one) < NUM.eps &&
  Math.abs((matBuf[NUM.seventyTwo] ?? NUM.zero) - proj0) < NUM.eps &&
  Math.abs((matBuf[NUM.eightyEight + NUM.twelve] ?? NUM.zero) - NUM.one) < NUM.eps;

const verifyCameraMatricesAndPacking = (): boolean => {
  const localPos4 = tslVec4(tslPositionLocal(), NUM.one);
  const worldPos4 = tslCameraWorldMatrix().mul(tslVec4(tslPositionWorld(), NUM.one));
  const mat = createNodeMaterial({
    id: "cam-mat",
    positionNode: tslCameraWorldMatrix().mul(localPos4).xyz,
    outputNode: tslCameraProjectionMatrix().mul(worldPos4),
  });
  const compiled = compileMaterialShaders({ material: mat });
  const cam = perspectiveCamera({
    position: { x: NUM.one, y: NUM.two, zz: NUM.four },
    aspect: NUM.one,
    near: NUM.quarter,
    far: NUM.eighty,
  });
  const drawBuf = packDrawUniforms(cam.worldMatrix, cam.projectionMatrix, cam);
  const matBuf = packMaterialUniforms({
    material: mat.toDescriptor(),
    camera: cam,
    lights: makeEmptyLights(),
    exposure: NUM.one,
    hasAlbedoMap: NUM.zero,
  });
  return (
    checkPackedCamMats(drawBuf, matBuf, cam.projectionMatrix[NUM.zero]) &&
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
      return tslMix(tslOutput(), tslVec4(NUM.one, NUM.one, NUM.one, NUM.one), share);
    },
  });

const verifyFogContextAndVec4Fragment = (): boolean => {
  const fogA = makePiercedMaterial(NUM.quarter);
  const fogB = makePiercedMaterial(NUM.pointEight);
  const fogNode = tslVec4(NUM.half, NUM.half, NUM.half, NUM.one);
  const keyDiff = computeMaterialHooksKey(fogA, fogNode) !== computeMaterialHooksKey(fogB, fogNode);
  const fogCompiled = compileMaterialShaders({ material: fogA, sceneFogNode: fogNode });
  const fragMat = createNodeMaterial({
    id: "vec4-frag",
    fragmentNode: tslVec4(NUM.one, NUM.half, NUM.quarter, NUM.pointEight),
  });
  const fragCompiled = compileMaterialShaders({ material: fragMat });
  return (
    keyDiff &&
    EffString.includes("outAlpha = tsl_frag_hook.w;")(fragCompiled.fragmentWgsl) &&
    EffString.includes("outAlpha = tsl_frag_hook.a;")(fragCompiled.fragmentGlsl) &&
    validateWgsl(fogCompiled.fragmentWgsl) &&
    validateWgsl(fragCompiled.fragmentWgsl)
  );
};

const buildDepthLightSkinMaterial = (): ReturnType<typeof createMeshStandardNodeMaterial> => {
  const still = createDirectionalShadowCaster({ id: "still-sun" });
  const live = createDirectionalShadowCaster({ id: "live-sun" });
  const lampA = createCustomPointLight({
    id: "flash-lamp",
    position: { x: NUM.one, y: NUM.two, zz: NUM.four },
  });
  const lampB = createCustomPointLight({
    id: "flash-lamp",
    position: { x: NUM.four, y: NUM.one, zz: NUM.two },
  });
  const postPosVar = tslVarying(tslPositionWorld(), "vSkinnedWorld");
  return createMeshStandardNodeMaterial({
    id: "skin-vp-light",
    positionNode: tslFn(() => {
      tslNormalLocal().assign(tslVec3(NUM.zero, NUM.one, NUM.zero));
      return tslPositionLocal().add(tslVec3(NUM.one, NUM.zero, NUM.zero));
    })(),
    setupPositionView: () => tslPositionWorld().add(tslNormalWorld()),
    colorNode: tslFn(() => {
      const wall = tslViewportLinearDepth()
        .mul(tslCameraFar().sub(tslCameraNear()))
        .add(tslCameraNear())
        .add(tslViewportDepthTexture());
      const shA = tslLightShadowMatrix(still).mul(tslVec4(postPosVar, NUM.one)).xyz;
      const shB = tslLightShadowMatrix(live).mul(tslVec4(tslPositionWorld(), NUM.one)).xyz;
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
  const nodeShadowMat = createNodeMaterial({
    id: "daylight-open",
    colorNode: tslVec3(tslShadowFactor(), tslShadowFactor(), tslShadowFactor()),
  });
  const nodeCompiled = compileMaterialShaders({
    material: nodeShadowMat,
    hasShadowMap: true,
    customShadowNode: tslPositionWorld().y.clamp(NUM.zero, NUM.one),
  });
  return (
    hasViewportDepthTex(compiled.userTextures) &&
    EffString.includes("tsl_positionWorld = worldPos.xyz;")(compiled.vertexWgsl) &&
    compiled.userUniforms.length === NUM.four &&
    EffString.includes("let tsl_shadowFactor = shadowFactor;")(nodeCompiled.fragmentWgsl) &&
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
    "src/renderer/material-tsl-light-bindings.ts#resolveKeyedLightUniform",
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
