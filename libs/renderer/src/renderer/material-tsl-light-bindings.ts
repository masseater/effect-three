import { ONE, ZERO } from "@effect-three/core/numbers";
import { mat4Identity } from "@effect-three/math/math";
import { lookupTslResource, tslOutput, tslVec4 } from "@effect-three/tsl/tsl";
import { Array as EffArray, Option, Predicate, String as EffString } from "effect";

import type {
  CoordinateSystemKind,
  DirectionalShadowCasterHandle,
  MaterialDescriptor,
  TslHookInput,
} from "#/types.ts";

import { compileHookInput } from "./material-tsl-hooks.ts";
import type { HookStage, ShaderDialect, UserUniformBinding } from "./material-tsl-hooks.ts";
import { computeLightShadowMatrix } from "./shadow-pass.ts";

/** @hime5 effect-three.renderer.material-light-bindings.custom-light-node */
export interface CustomLightNodeSpec {
  readonly slot: number;
  readonly node: TslHookInput;
}

/** @hime5 effect-three.renderer.material-light-bindings.ident-char-re */
const IDENT_CHAR_RE = /^[A-Za-z0-9_$]$/u;

const isIdentCharAt = (text: string, idx: number): boolean =>
  Option.exists(EffString.charAt(idx)(text), (ch) => IDENT_CHAR_RE.test(ch));

export const hasShaderIdent = (corpus: string, ident: string): boolean => {
  if (EffString.isEmpty(ident)) {
    return false;
  }
  const parts = EffString.split(ident)(corpus);
  for (let idx = ZERO; idx + ONE < parts.length; idx += ONE) {
    const prev = parts[idx] ?? "";
    const next = parts[idx + ONE] ?? "";
    if (!isIdentCharAt(prev, prev.length - ONE) && !isIdentCharAt(next, ZERO)) {
      return true;
    }
  }
  return false;
};

/** @hime5 effect-three.renderer.material-aliases.wgsl-vert */
const WGSL_VERT_ALIASES: readonly (readonly [string, string])[] = [
  ["tsl_positionGeometry", "  let tsl_positionGeometry = inVert.aPosition;"],
  ["tsl_positionLocal", "  var tsl_positionLocal = inVert.aPosition;"],
  [
    "tsl_positionWorld",
    "  var tsl_positionWorld = (modelMat * vec4<f32>(inVert.aPosition, 1.0)).xyz;",
  ],
  [
    "tsl_positionView",
    "  var tsl_positionView = (uDraw.uViewMatrix * modelMat * vec4<f32>(inVert.aPosition, 1.0)).xyz;",
  ],
  ["tsl_normalGeometry", "  let tsl_normalGeometry = inVert.aNormal;"],
  ["tsl_normalLocal", "  var tsl_normalLocal = inVert.aNormal;"],
  ["tsl_normalWorld", "  var tsl_normalWorld = normalize(vertNormMat * inVert.aNormal);"],
  [
    "tsl_normalWorldGeometry",
    "  var tsl_normalWorldGeometry = normalize(vertNormMat * inVert.aNormal);",
  ],
  [
    "tsl_normalView",
    "  var tsl_normalView = normalize((uDraw.uViewMatrix * vec4<f32>(normalize(vertNormMat * inVert.aNormal), 0.0)).xyz);",
  ],
  [
    "tsl_normalViewGeometry",
    "  var tsl_normalViewGeometry = normalize((uDraw.uViewMatrix * vec4<f32>(normalize(vertNormMat * inVert.aNormal), 0.0)).xyz);",
  ],
  ["tsl_uv", "  let tsl_uv = inVert.aUv;"],
  ["tsl_cameraPosition", "  let tsl_cameraPosition = uDraw.uCameraPos.xyz;"],
  ["tsl_cameraViewMatrix", "  let tsl_cameraViewMatrix = uDraw.uViewMatrix;"],
  ["tsl_cameraProjectionMatrix", "  let tsl_cameraProjectionMatrix = uDraw.uProjMatrix;"],
  ["tsl_cameraWorldMatrix", "  let tsl_cameraWorldMatrix = uDraw.uCameraWorldMatrix;"],
  ["tsl_lightPosition", "  let tsl_lightPosition = vec3<f32>(0.0, 0.0, 0.0);"],
  [
    "tsl_modelViewProjection",
    "  var tsl_modelViewProjection = uDraw.uViewProjMatrix * modelMat * vec4<f32>(inVert.aPosition, 1.0);",
  ],
];

/** @hime5 effect-three.renderer.material-aliases.glsl-vert */
const GLSL_VERT_ALIASES: readonly (readonly [string, string])[] = [
  ["tsl_positionGeometry", "  vec3 tsl_positionGeometry = aPosition;"],
  ["tsl_positionLocal", "  vec3 tsl_positionLocal = aPosition;"],
  ["tsl_positionWorld", "  vec3 tsl_positionWorld = (modelMat * vec4(aPosition, 1.0)).xyz;"],
  [
    "tsl_positionView",
    "  vec3 tsl_positionView = (uViewMatrix * modelMat * vec4(aPosition, 1.0)).xyz;",
  ],
  ["tsl_normalGeometry", "  vec3 tsl_normalGeometry = aNormal;"],
  ["tsl_normalLocal", "  vec3 tsl_normalLocal = aNormal;"],
  ["tsl_normalWorld", "  vec3 tsl_normalWorld = normalize(vertNormMat * aNormal);"],
  ["tsl_normalWorldGeometry", "  vec3 tsl_normalWorldGeometry = normalize(vertNormMat * aNormal);"],
  [
    "tsl_normalView",
    "  vec3 tsl_normalView = normalize((uViewMatrix * vec4(normalize(vertNormMat * aNormal), 0.0)).xyz);",
  ],
  [
    "tsl_normalViewGeometry",
    "  vec3 tsl_normalViewGeometry = normalize((uViewMatrix * vec4(normalize(vertNormMat * aNormal), 0.0)).xyz);",
  ],
  ["tsl_uv", "  vec2 tsl_uv = aUv;"],
  ["tsl_cameraPosition", "  vec3 tsl_cameraPosition = uCameraPos;"],
  ["tsl_cameraViewMatrix", "  mat4 tsl_cameraViewMatrix = uViewMatrix;"],
  ["tsl_cameraProjectionMatrix", "  mat4 tsl_cameraProjectionMatrix = uProjMatrix;"],
  ["tsl_cameraWorldMatrix", "  mat4 tsl_cameraWorldMatrix = uCameraWorldMatrix;"],
  ["tsl_lightPosition", "  vec3 tsl_lightPosition = vec3(0.0);"],
  [
    "tsl_modelViewProjection",
    "  vec4 tsl_modelViewProjection = uViewProjMatrix * modelMat * vec4(aPosition, 1.0);",
  ],
];

/** @hime5 effect-three.renderer.material-aliases.wgsl-frag */
const WGSL_FRAG_ALIASES: readonly (readonly [string, string])[] = [
  ["tsl_positionWorld", "  let tsl_positionWorld = vWorldPos;"],
  ["tsl_positionGeometry", "  let tsl_positionGeometry = vLocalPos;"],
  ["tsl_positionLocal", "  let tsl_positionLocal = vLocalPos;"],
  [
    "tsl_positionView",
    "  let tsl_positionView = (uMaterial.uViewMatrix * vec4<f32>(vWorldPos, 1.0)).xyz;",
  ],
  [
    "tsl_positionViewDirection",
    "  let tsl_positionViewDirection = select(normalize((uMaterial.uViewMatrix * vec4<f32>(uMaterial.uCameraAndDepth.xyz - vWorldPos, 0.0)).xyz), vec3<f32>(0.0, 0.0, 1.0), uMaterial.uProjMatrix[3][3] == 1.0);",
  ],
  ["tsl_normalWorld", "  var tsl_normalWorld = faceNormal;"],
  ["tsl_normalWorldGeometry", "  let tsl_normalWorldGeometry = geomNormal;"],
  [
    "tsl_normalView",
    "  var tsl_normalView = normalize((uMaterial.uViewMatrix * vec4<f32>(faceNormal, 0.0)).xyz);",
  ],
  [
    "tsl_normalViewGeometry",
    "  let tsl_normalViewGeometry = normalize((uMaterial.uViewMatrix * vec4<f32>(geomNormal, 0.0)).xyz);",
  ],
  ["tsl_normalGeometry", "  let tsl_normalGeometry = normalize(vNormal);"],
  ["tsl_normalLocal", "  let tsl_normalLocal = normalize(vNormal);"],
  ["tsl_uv", "  let tsl_uv = vUv;"],
  ["tsl_cameraPosition", "  let tsl_cameraPosition = uMaterial.uCameraAndDepth.xyz;"],
  ["tsl_cameraViewMatrix", "  let tsl_cameraViewMatrix = uMaterial.uViewMatrix;"],
  ["tsl_cameraProjectionMatrix", "  let tsl_cameraProjectionMatrix = uMaterial.uProjMatrix;"],
  ["tsl_cameraWorldMatrix", "  let tsl_cameraWorldMatrix = uMaterial.uCameraWorldMatrix;"],
  ["tsl_toneMappingExposure", "  let tsl_toneMappingExposure = uMaterial.uRenderParams.x;"],
  ["tsl_cameraNear", "  let tsl_cameraNear = uMaterial.uRenderParams.w;"],
  ["tsl_cameraFar", "  let tsl_cameraFar = uMaterial.uCameraAndDepth.w;"],
  [
    "tsl_screenUV",
    "  let tsl_screenUV = fragCoord.xy / max(uMaterial.uResolution.xy, vec2<f32>(1.0, 1.0));",
  ],
  ["tsl_screen_coord", "  let tsl_screen_coord = fragCoord;"],
  ["tsl_screenSize", "  let tsl_screenSize = uMaterial.uResolution.xy;"],
  ["tsl_lightPosition", "  let tsl_lightPosition = uLights.lightPosType[0].xyz;"],
  ["tsl_lightShadowMatrix", "  let tsl_lightShadowMatrix = uMaterial.uLightShadowMatrix;"],
  [
    "tsl_viewportLinearDepth",
    "  let _vpDepthRaw = _sampleDepth_tsl_viewport_depth_texture(fragCoord.xy / max(uMaterial.uResolution.xy, vec2<f32>(1.0, 1.0))).x;\n  let tsl_viewportLinearDepth = clamp((uMaterial.uRenderParams.w * _vpDepthRaw) / max(uMaterial.uCameraAndDepth.w - _vpDepthRaw * (uMaterial.uCameraAndDepth.w - uMaterial.uRenderParams.w), 0.0001), 0.0, 1.0);",
  ],
];

/** @hime5 effect-three.renderer.material-aliases.glsl-frag */
const GLSL_FRAG_ALIASES: readonly (readonly [string, string])[] = [
  ["tsl_positionWorld", "  vec3 tsl_positionWorld = vWorldPos;"],
  ["tsl_positionGeometry", "  vec3 tsl_positionGeometry = vLocalPos;"],
  ["tsl_positionLocal", "  vec3 tsl_positionLocal = vLocalPos;"],
  ["tsl_positionView", "  vec3 tsl_positionView = (uViewMatrix * vec4(vWorldPos, 1.0)).xyz;"],
  [
    "tsl_positionViewDirection",
    "  vec3 tsl_positionViewDirection = (uProjMatrix[3][3] == 1.0) ? vec3(0.0, 0.0, 1.0) : normalize((uViewMatrix * vec4(uCameraPos - vWorldPos, 0.0)).xyz);",
  ],
  ["tsl_normalWorld", "  vec3 tsl_normalWorld = faceNormal;"],
  ["tsl_normalWorldGeometry", "  vec3 tsl_normalWorldGeometry = geomNormal;"],
  [
    "tsl_normalView",
    "  vec3 tsl_normalView = normalize((uViewMatrix * vec4(faceNormal, 0.0)).xyz);",
  ],
  [
    "tsl_normalViewGeometry",
    "  vec3 tsl_normalViewGeometry = normalize((uViewMatrix * vec4(geomNormal, 0.0)).xyz);",
  ],
  ["tsl_normalGeometry", "  vec3 tsl_normalGeometry = normalize(vNormal);"],
  ["tsl_normalLocal", "  vec3 tsl_normalLocal = normalize(vNormal);"],
  ["tsl_uv", "  vec2 tsl_uv = vUv;"],
  ["tsl_cameraPosition", "  vec3 tsl_cameraPosition = uCameraPos;"],
  ["tsl_cameraViewMatrix", "  mat4 tsl_cameraViewMatrix = uViewMatrix;"],
  ["tsl_cameraProjectionMatrix", "  mat4 tsl_cameraProjectionMatrix = uProjMatrix;"],
  ["tsl_cameraWorldMatrix", "  mat4 tsl_cameraWorldMatrix = uCameraWorldMatrix;"],
  ["tsl_toneMappingExposure", "  float tsl_toneMappingExposure = uExposure;"],
  ["tsl_cameraNear", "  float tsl_cameraNear = uNearPlane;"],
  ["tsl_cameraFar", "  float tsl_cameraFar = uFarPlane;"],
  [
    "tsl_screenUV",
    "  vec2 tsl_screenUV = vec2(gl_FragCoord.x, uResolution.y - gl_FragCoord.y) / max(uResolution, vec2(1.0, 1.0));",
  ],
  [
    "tsl_screen_coord",
    "  vec4 tsl_screen_coord = vec4(gl_FragCoord.x, uResolution.y - gl_FragCoord.y, gl_FragCoord.zw);",
  ],
  ["tsl_screenSize", "  vec2 tsl_screenSize = uResolution;"],
  ["tsl_lightPosition", "  vec3 tsl_lightPosition = uLightPosType[0].xyz;"],
  ["tsl_lightShadowMatrix", "  mat4 tsl_lightShadowMatrix = uLightShadowMatrix;"],
  [
    "tsl_viewportLinearDepth",
    "  float _vpDepthRaw = texture(tsl_viewport_depth_texture, gl_FragCoord.xy / max(uResolution, vec2(1.0, 1.0))).x;\n  float tsl_viewportLinearDepth = clamp((uNearPlane * _vpDepthRaw) / max(uFarPlane - _vpDepthRaw * (uFarPlane - uNearPlane), 0.0001), 0.0, 1.0);",
  ],
];

const selectAliasTable = (
  dialect: ShaderDialect,
  stage: HookStage,
): readonly (readonly [string, string])[] => {
  if (dialect === "wgsl" && stage === "vertex") {
    return WGSL_VERT_ALIASES;
  }
  if (dialect === "glsl" && stage === "vertex") {
    return GLSL_VERT_ALIASES;
  }
  if (dialect === "wgsl") {
    return WGSL_FRAG_ALIASES;
  }
  return GLSL_FRAG_ALIASES;
};

export const emitReferencedAliases = (
  codeCorpus: string,
  dialect: ShaderDialect,
  stage: HookStage,
): readonly string[] => {
  const table = selectAliasTable(dialect, stage);
  const out: string[] = [];
  for (const [token, decl] of table) {
    if (hasShaderIdent(codeCorpus, token)) {
      out.push(decl);
    }
  }
  return out;
};

/** @hime5 effect-three.renderer.material-light-bindings.wgsl-vert-sync */
const WGSL_VERT_POST_SYNC: readonly (readonly [string, string])[] = [
  ["tsl_positionWorld", "  tsl_positionWorld = worldPos.xyz;"],
  ["tsl_positionView", "  tsl_positionView = (uDraw.uViewMatrix * worldPos).xyz;"],
  ["tsl_normalWorld", "  tsl_normalWorld = normalize(vertNormMat * localNorm);"],
  ["tsl_normalWorldGeometry", "  tsl_normalWorldGeometry = normalize(vertNormMat * localNorm);"],
  [
    "tsl_normalView",
    "  tsl_normalView = normalize((uDraw.uViewMatrix * vec4<f32>(normalize(vertNormMat * localNorm), 0.0)).xyz);",
  ],
  [
    "tsl_normalViewGeometry",
    "  tsl_normalViewGeometry = normalize((uDraw.uViewMatrix * vec4<f32>(normalize(vertNormMat * localNorm), 0.0)).xyz);",
  ],
  ["tsl_modelViewProjection", "  tsl_modelViewProjection = uDraw.uViewProjMatrix * worldPos;"],
];

/** @hime5 effect-three.renderer.material-light-bindings.glsl-vert-sync */
const GLSL_VERT_POST_SYNC: readonly (readonly [string, string])[] = [
  ["tsl_positionWorld", "  tsl_positionWorld = worldPos.xyz;"],
  ["tsl_positionView", "  tsl_positionView = (uViewMatrix * worldPos).xyz;"],
  ["tsl_normalWorld", "  tsl_normalWorld = normalize(vertNormMat * localNorm);"],
  ["tsl_normalWorldGeometry", "  tsl_normalWorldGeometry = normalize(vertNormMat * localNorm);"],
  [
    "tsl_normalView",
    "  tsl_normalView = normalize((uViewMatrix * vec4(normalize(vertNormMat * localNorm), 0.0)).xyz);",
  ],
  [
    "tsl_normalViewGeometry",
    "  tsl_normalViewGeometry = normalize((uViewMatrix * vec4(normalize(vertNormMat * localNorm), 0.0)).xyz);",
  ],
  ["tsl_modelViewProjection", "  tsl_modelViewProjection = uViewProjMatrix * worldPos;"],
];

export const emitVertPostPositionUpdates = (
  corpus: string,
  dialect: ShaderDialect,
): readonly string[] => {
  let table = GLSL_VERT_POST_SYNC;
  if (dialect === "wgsl") {
    table = WGSL_VERT_POST_SYNC;
  }
  const out: string[] = [];
  for (const [token, line] of table) {
    if (hasShaderIdent(corpus, token)) {
      out.push(line);
    }
  }
  return out;
};

const emitSingleCustomLightNode = (
  entry: CustomLightNodeSpec,
  dialect: ShaderDialect,
): readonly string[] => {
  const compiled = compileHookInput(Option.some(entry.node), dialect);
  if (Option.isNone(compiled)) {
    return [];
  }
  const slotStr = String(entry.slot);
  if (dialect === "wgsl") {
    return [
      `    if (idx == ${slotStr}u) {`,
      ...compiled.value.statements,
      `      atten = atten * max(0.0, ${compiled.value.code});`,
      "    }",
    ];
  }
  return [
    `    if (idx == ${slotStr}) {`,
    ...compiled.value.statements,
    `      atten *= max(0.0, ${compiled.value.code});`,
    "    }",
  ];
};

export const emitCustomLightNodeLines = (
  nodes: readonly CustomLightNodeSpec[] | undefined,
  dialect: ShaderDialect,
): readonly string[] => {
  if (Predicate.isUndefined(nodes) || nodes.length === ZERO) {
    return [];
  }
  const out: string[] = [];
  for (const entry of nodes) {
    out.push(...emitSingleCustomLightNode(entry, dialect));
  }
  return out;
};

const readNumProp = (obj: Readonly<Record<string, unknown>>, key: string): number => {
  const val = obj[key];
  if (Predicate.isNumber(val)) {
    return val;
  }
  return ZERO;
};

const readLightPositionVec = (light: unknown): readonly [number, number, number] => {
  if (!Predicate.isObject(light) || !Predicate.isObject(light["position"])) {
    return [ZERO, ZERO, ZERO];
  }
  const pos = light["position"];
  const xVal = readNumProp(pos, "x");
  const yVal = readNumProp(pos, "y");
  if (Predicate.isNumber(pos["zz"])) {
    return [xVal, yVal, pos["zz"]];
  }
  return [xVal, yVal, readNumProp(pos, "z")];
};

const isShadowCasterObj = (light: unknown): light is DirectionalShadowCasterHandle =>
  Predicate.isObject(light) &&
  "consumeUpdate" in light &&
  "frustum" in light &&
  "position" in light &&
  "target" in light;

const extractNumericList = (raw: readonly unknown[]): readonly number[] => {
  const out: number[] = [];
  for (const val of raw) {
    if (Predicate.isNumber(val)) {
      out.push(val);
    }
  }
  return out;
};

const readLightShadowMat = (light: unknown, coord: CoordinateSystemKind): readonly number[] => {
  if (isShadowCasterObj(light)) {
    let depthMode: Parameters<typeof computeLightShadowMatrix>[1] = "webgpu-zero-to-one";
    if (coord === "webgl2") {
      depthMode = "webgl-neg-one-to-one";
    }
    return computeLightShadowMatrix(light, depthMode);
  }
  if (Predicate.isObject(light) && EffArray.isArray(light["shadowMatrix"])) {
    const nums = extractNumericList(light["shadowMatrix"]);
    if (nums.length > ZERO) {
      return nums;
    }
  }
  return mat4Identity();
};

export const resolveKeyedLightUniform = (
  spec: Readonly<{
    builtinName: "lightPosition" | "lightShadowMatrix";
    targetName: string;
    ast: object;
    coord: CoordinateSystemKind;
  }>,
): UserUniformBinding => {
  const metaOpt = lookupTslResource(spec.ast);
  const lightObj = Option.match(metaOpt, {
    onNone: (): unknown => Option.getOrUndefined(Option.none()),
    onSome: (meta): unknown => {
      if (meta.kind === "light") {
        return meta.light;
      }
      return Option.getOrUndefined(Option.none());
    },
  });
  if (spec.builtinName === "lightPosition") {
    return {
      name: spec.targetName,
      type: "vec3",
      readValue: (): unknown => readLightPositionVec(lightObj),
    };
  }
  return {
    name: spec.targetName,
    type: "mat4",
    readValue: (): unknown => readLightShadowMat(lightObj, spec.coord),
  };
};

export const hashSetupFogHook = (
  setupFogOpt: MaterialDescriptor["hooks"]["setupFog"],
  hashFn: (hookOpt: Option.Option<TslHookInput>) => string,
  sceneFogNode?: TslHookInput,
): string => {
  if (Option.isNone(setupFogOpt)) {
    return "";
  }
  const sentinel = tslOutput();
  const fogArg: unknown = sceneFogNode ?? tslVec4(ZERO, ZERO, ZERO, ONE);
  const gpuFog = hashFn(
    Option.some(
      setupFogOpt.value(
        { coordinateSystem: "webgpu", stage: "fragment", sceneFogNode: fogArg },
        sentinel,
      ),
    ),
  );
  const glFog = hashFn(
    Option.some(
      setupFogOpt.value(
        { coordinateSystem: "webgl2", stage: "fragment", sceneFogNode: fogArg },
        sentinel,
      ),
    ),
  );
  return `${gpuFog}~${glFog}`;
};
