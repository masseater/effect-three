import {
  createMeshStandardNodeMaterial,
  createNodeMaterial,
} from "@effect-three/shading/materials";
import { createDepthTexture } from "@effect-three/shading/textures";
import {
  tslCameraProjectionMatrix,
  tslCameraWorldMatrix,
  tslFloat,
  tslFn,
  tslIf,
  tslMrt,
  tslNormalLocal,
  tslNormalWorld,
  tslOnObjectUpdate,
  tslPositionLocal,
  tslPositionWorld,
  tslScreenUV,
  tslTexture,
  tslVarying,
  tslVec2,
  tslVec3,
  tslVec4,
  tslViewportDepthTexture,
  tslViewportLinearDepth,
  tslViewportTexture,
} from "@effect-three/tsl/tsl";
import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation, Verdict } from "@tanstack/oracles";
import { Option, String as EffString } from "effect";
import { parseWgsl, validate } from "naga-wasm";

import { normalizeMaterialInput } from "./backend-shared.ts";
import { compileMaterialShaders } from "./material-shaders.ts";
import { collectMaterialObjectUpdates } from "./material-tsl-aliases.ts";

/** @hime5 effect-three.test.dawn-uniformity.authority */
const AUTHORITY =
  "WGSL uniformity emits textureSampleCompareLevel and textureSampleLevel, shadow shaders sync localNorm/post-position and declare WebGL2 camera uniforms, and collectMaterialObjectUpdates unwraps mrtNode, resolves setup/custom hooks, and deduplicates callbacks.";

/** @hime5 effect-three.test.dawn-uniformity.nums */
const NUM = {
  zero: 0,
  one: 1,
  three: 3,
  sixteen: 16,
  half: 0.5,
  far: 10,
} as const;

type AnyTslExpr = ReturnType<ReturnType<typeof tslFn>>;

const validateWgsl = (code: string): boolean => {
  try {
    validate(parseWgsl(code));
    return true;
  } catch {
    return false;
  }
};

const buildUniformityShadowNode = (): AnyTslExpr => {
  const depthTex = createDepthTexture({
    id: "sun-depth-u",
    width: NUM.sixteen,
    height: NUM.sixteen,
    format: "depth16unorm",
    compareFunction: "less-equal",
  });
  return tslFn(() => {
    const open = tslFloat(NUM.one).toVar();
    const inside = tslPositionWorld().x.greaterThan(tslFloat(NUM.zero));
    tslIf(inside, () => {
      const sample = tslTexture(depthTex, tslVec2(NUM.half, NUM.half)).compare(tslFloat(NUM.half));
      open.assign(sample);
    });
    return open;
  })();
};

const buildUniformityVpMaterial = (): ReturnType<typeof createNodeMaterial> =>
  createNodeMaterial({
    id: "non-uniform-vp",
    outputNode: tslFn(() => {
      const col = tslVec4(NUM.zero, NUM.zero, NUM.zero, NUM.one).toVar();
      tslIf(tslPositionWorld().x.greaterThan(tslFloat(NUM.zero)), () => {
        const seen = tslViewportTexture(tslScreenUV()).rgb;
        col.assign(tslVec4(seen.red, tslViewportDepthTexture(), tslViewportLinearDepth(), NUM.one));
      });
      return col;
    })(),
  });

const verifyShadowUniformityCodegen = (): boolean => {
  const { fragmentWgsl } = compileMaterialShaders({
    material: createMeshStandardNodeMaterial({ id: "non-uniform-shadow" }),
    lightShadowNodes: [{ slot: NUM.zero, node: buildUniformityShadowNode() }],
  });
  return (
    !EffString.includes("textureSampleCompare(")(fragmentWgsl) &&
    EffString.includes("textureSampleCompareLevel(")(fragmentWgsl) &&
    validateWgsl(fragmentWgsl)
  );
};

const verifyUniformityCodegen = (): boolean => {
  const compiled = compileMaterialShaders({ material: buildUniformityVpMaterial() });
  const frag = compiled.fragmentWgsl;
  return (
    verifyShadowUniformityCodegen() &&
    EffString.includes(
      "textureSampleLevel(tsl_viewport_depth_texture, tsl_viewport_depth_texture_sampler, uv, 0)",
    )(frag) &&
    EffString.includes(
      "textureSampleLevel(tsl_viewport_texture, tsl_viewport_texture_sampler, uv, 0.0)",
    )(frag) &&
    validateWgsl(compiled.vertexWgsl) &&
    validateWgsl(frag)
  );
};

const buildSkinnedCamShadowMat = (): ReturnType<typeof createMeshStandardNodeMaterial> => {
  const mat = createMeshStandardNodeMaterial({ id: "skinned-cam-shadow" });
  mat.setupPosition = (): AnyTslExpr =>
    tslFn(() => {
      tslPositionLocal().assign(tslPositionLocal().add(tslVec3(NUM.zero, NUM.one, NUM.zero)));
      tslNormalLocal().assign(tslNormalLocal());
      return tslFloat(NUM.zero);
    })();
  const vW = tslVarying(tslPositionWorld().add(tslNormalWorld()), "vShadowPost");
  mat.positionNode = tslPositionLocal().add(tslCameraWorldMatrix().element(NUM.three).xyz);
  mat.maskNode = vW.x
    .add(tslCameraProjectionMatrix().element(NUM.zero).x)
    .add(tslCameraWorldMatrix().element(NUM.zero).x)
    .greaterThan(tslFloat(-NUM.far));
  return mat;
};

const verifyShadowShaderLocalSyncAndUniforms = (): boolean => {
  const compiled = compileMaterialShaders({
    material: buildSkinnedCamShadowMat(),
    coordinateSystem: "webgl2",
  });
  const glVert = compiled.shadowVertexGlsl;
  const wgVert = compiled.shadowVertexWgsl;
  const glslOk =
    EffString.includes("uniform mat4 uCameraWorldMatrix;")(glVert) &&
    EffString.includes("vec3 localNorm = aNormal;")(glVert) &&
    EffString.includes("localPos = tsl_positionLocal;")(glVert) &&
    EffString.includes("localNorm = tsl_normalLocal;")(glVert) &&
    EffString.includes("tsl_positionWorld = worldPos.xyz;")(glVert) &&
    EffString.includes("tsl_normalWorld = normalize(vertNormMat * localNorm);")(glVert) &&
    EffString.includes("uniform mat4 uProjMatrix;")(compiled.shadowFragmentGlsl) &&
    EffString.includes("uniform mat4 uCameraWorldMatrix;")(compiled.shadowFragmentGlsl);
  const wgslOk =
    EffString.includes("var localNorm = inVert.aNormal;")(wgVert) &&
    EffString.includes("localPos = tsl_positionLocal;")(wgVert) &&
    EffString.includes("localNorm = tsl_normalLocal;")(wgVert) &&
    EffString.includes("tsl_positionWorld = worldPos.xyz;")(wgVert) &&
    EffString.includes("tsl_normalWorld = normalize(vertNormMat * localNorm);")(wgVert) &&
    validateWgsl(wgVert) &&
    validateWgsl(compiled.shadowFragmentWgsl);
  return glslOk && wgslOk;
};

const makeTrackedExpr = (onHit: (tag: string) => void, tag: string): AnyTslExpr =>
  tslFn(() => {
    tslOnObjectUpdate(() => {
      onHit(tag);
    });
    return tslFloat(NUM.one);
  })();

const buildTrackedMatA = (
  onHit: (tag: string) => void,
): ReturnType<typeof createMeshStandardNodeMaterial> => {
  const shared = makeTrackedExpr(onHit, "shared");
  const matA = createMeshStandardNodeMaterial({ id: "updates-a", fog: true });
  matA.colorNode = tslVec3(shared, shared, shared);
  matA.emissiveNode = tslVec3(shared, NUM.zero, NUM.zero);
  matA.mrtNode = {
    normal: tslVec4(makeTrackedExpr(onHit, "mrt-plain"), NUM.zero, NUM.zero, NUM.one),
  };
  matA.setupPosition = (): ReturnType<typeof tslVec3> =>
    tslVec3(makeTrackedExpr(onHit, "setup-pos"), NUM.zero, NUM.zero);
  matA.setupPositionView = (): ReturnType<typeof tslVec3> =>
    tslVec3(makeTrackedExpr(onHit, "setup-view"), NUM.zero, NUM.zero);
  matA.setupFog = (): ReturnType<typeof tslVec4> =>
    tslVec4(makeTrackedExpr(onHit, "setup-fog"), NUM.zero, NUM.zero, NUM.one);
  return matA;
};

const runUpdatesForMatA = (onHit: (tag: string) => void): void => {
  const matA = buildTrackedMatA(onHit);
  const updates = collectMaterialObjectUpdates(normalizeMaterialInput(matA), {
    coordinateSystem: "webgpu",
    lightShadowNodes: [{ slot: NUM.zero, node: makeTrackedExpr(onHit, "custom-shadow") }],
    customLightNodes: [{ slot: NUM.zero, node: makeTrackedExpr(onHit, "custom-light") }],
  });
  for (const fn of updates) {
    fn({ object: matA, frameId: NUM.one });
  }
};

const hasAllRequiredTags = (hits: readonly string[], required: readonly string[]): boolean => {
  for (const tag of required) {
    if (!hits.includes(tag)) {
      return false;
    }
  }
  return true;
};

const countSharedHits = (hits: readonly string[]): number => {
  let count: number = NUM.zero;
  for (const item of hits) {
    if (item === "shared") {
      count += NUM.one;
    }
  }
  return count;
};

const verifyCollectMaterialObjectUpdates = (): boolean => {
  const hits: string[] = [];
  const onHit = (tag: string): void => {
    hits.push(tag);
  };
  runUpdatesForMatA(onHit);
  const matB = createMeshStandardNodeMaterial({ id: "updates-b" });
  matB.mrtNode = tslMrt({
    normal: tslVec4(makeTrackedExpr(onHit, "mrt-handle"), NUM.zero, NUM.zero, NUM.one),
  });
  for (const fn of collectMaterialObjectUpdates(normalizeMaterialInput(matB))) {
    fn({ object: matB, frameId: NUM.one });
  }
  const required = [
    "mrt-plain",
    "mrt-handle",
    "setup-pos",
    "setup-view",
    "setup-fog",
    "custom-shadow",
    "custom-light",
  ];
  return countSharedHits(hits) === NUM.one && hasAllRequiredTags(hits, required);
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
  id: "effect-three.renderer.dawn-uniformity-shadow-and-updates",
  owns: [
    "src/renderer/material-shader-slots.ts#wgslUserBindingHeader",
    "src/renderer/material-shadow-shaders.ts#compileShadowShadersForPlan",
    "src/renderer/material-tsl-aliases.ts#collectMaterialObjectUpdates",
  ],
  law: {
    statement: AUTHORITY,
    authority: AUTHORITY,
    limits:
      "WGSL naga-wasm validation, shadow vertex/fragment sync, and collectMaterialObjectUpdates.",
  },
  histories: {
    enumerated: [{ caseId: "dawn-uniformity-shadow-updates" }],
  },
  model: () => ({ ok: true }),
  driver: (_plan, observe) => {
    observe("uniformity", verifyUniformityCodegen());
    observe("shadowSync", verifyShadowShaderLocalSyncAndUniforms());
    observe("objectUpdates", verifyCollectMaterialObjectUpdates());
  },
  check: (_plan, observations, expected) => {
    for (const key of ["uniformity", "shadowSync", "objectUpdates"] as const) {
      const verdict = checkObs(observations, key, expected.ok);
      if (verdict !== pass) {
        return verdict;
      }
    }
    return pass;
  },
});
