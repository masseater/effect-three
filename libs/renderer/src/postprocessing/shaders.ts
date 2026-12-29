import { HALF, ONE, TWO, ZERO } from "@effect-three/core/numbers";
import {
  addNode,
  assignStmt,
  attributeNode,
  clampNode,
  compileGlsl300,
  compileWgsl,
  exprOf,
  floatNode,
  mixNode,
  mulNode,
  powNode,
  shaderProgram,
  smoothstepNode,
  subNode,
  textureSampleNode,
  uniformNode,
  varyingNode,
  vec2Node,
  vec3FromVec2,
  vec4FromVec3,
  vec4Node,
} from "@effect-three/tsl/tsl";
import { Number as EffNumber } from "effect";

import type { PassKind, PostPassDescriptor } from "#/types.ts";

/** @hime5 effect-three.postprocessing.shaders.uv-step */
const SHADER_UV_STEP = 0.002;

type Vec4Expr = ReturnType<typeof vec4Node>;

type FloatExpr = ReturnType<typeof floatNode>;

/** @hime5 effect-three.postprocessing.shaders.expr-builder */
type PassExprBuilder = (pass: PostPassDescriptor, base: Vec4Expr, strength: FloatExpr) => Vec4Expr;

const paramOf = (pass: PostPassDescriptor, key: string, fallback: number): number =>
  pass.parameters[key] ?? fallback;

const uniformGainVec4 = (strength: FloatExpr): Vec4Expr =>
  exprOf("vec4", {
    op: "binary",
    type: "vec4",
    kind: "mul",
    left: strength.ast,
    right: vec4Node(ONE, ONE, { zz: ONE, ww: ONE }).ast,
  });

const buildSceneExpr: PassExprBuilder = (_pass, base) => base;

const buildBloomExpr: PassExprBuilder = (pass, base, strength) => {
  const boost = smoothstepNode(floatNode(pass.threshold), floatNode(ONE), strength);
  return addNode(
    base,
    exprOf("vec4", {
      op: "binary",
      type: "vec4",
      kind: "mul",
      left: base.ast,
      right: boost.ast,
    }),
  );
};

const buildVignetteExpr: PassExprBuilder = (pass, base, strength) => {
  const edge = clampNode(
    mulNode(strength, floatNode(pass.radius)),
    floatNode(ZERO),
    floatNode(ONE),
  );
  const dark = vec4Node(ZERO, ZERO, { zz: ZERO, ww: ONE });
  return mixNode(base, dark, exprOf("vec4", edge.ast));
};

const buildGradeExpr: PassExprBuilder = (pass, base, strength) => {
  const rawPow = paramOf(pass, "pow", pass.strength);
  const exponent = Math.max(Number.EPSILON, paramOf(pass, "gamma", rawPow));
  const expVec = vec4Node(exponent, exponent, { zz: exponent, ww: ONE });
  const safeBase = addNode(
    base,
    vec4Node(Number.EPSILON, Number.EPSILON, { zz: Number.EPSILON, ww: ZERO }),
  );
  return mulNode(powNode(safeBase, expVec), uniformGainVec4(strength));
};

const buildShaderExpr: PassExprBuilder = (pass, base, strength) => {
  const bias = paramOf(pass, "bias", ZERO);
  return addNode(
    mulNode(base, uniformGainVec4(strength)),
    vec4Node(bias, bias, { zz: bias, ww: ZERO }),
  );
};

const buildSpatialExpr: PassExprBuilder = (pass, base, strength) => {
  const uv = varyingNode("vec2", "vUv");
  const neighbor = textureSampleNode(
    "pass_tex",
    addNode(uv, vec2Node(SHADER_UV_STEP * pass.radius, ZERO)),
  );
  const delta = subNode(neighbor, base);
  const weight = exprOf("vec4", {
    op: "binary",
    type: "vec4",
    kind: "mul",
    left: strength.ast,
    right: vec4Node(pass.strength, pass.strength, { zz: pass.strength, ww: ZERO }).ast,
  });
  return addNode(base, mulNode(delta, weight));
};

/** @hime5 effect-three.postprocessing.shaders.dispatch */
const PASS_EXPR_BUILDERS: Record<PassKind, PassExprBuilder> = {
  scene: buildSceneExpr,
  bloom: buildBloomExpr,
  vignette: buildVignetteExpr,
  lut3d: buildGradeExpr,
  "color-grading": buildGradeExpr,
  film: buildGradeExpr,
  shader: buildShaderExpr,
  fxaa: buildSpatialExpr,
  smaa: buildSpatialExpr,
  taa: buildSpatialExpr,
  traa: buildSpatialExpr,
  ssao: buildSpatialExpr,
  gtao: buildSpatialExpr,
  ssr: buildSpatialExpr,
  dof: buildSpatialExpr,
  "motion-blur": buildSpatialExpr,
  outline: buildSpatialExpr,
};

const buildFullscreenVertexProgram = (): ReturnType<typeof shaderProgram> => {
  const pos = attributeNode("vec2", "aPosition");
  const uvExpr = addNode(mulNode(pos, vec2Node(HALF, HALF)), vec2Node(HALF, HALF));
  const clipPos = vec4FromVec3(vec3FromVec2(pos, floatNode(ZERO)), floatNode(ONE));
  return shaderProgram("vertex", clipPos, {
    attributes: [{ name: "aPosition", type: "vec2", location: ZERO }],
    varyings: [{ name: "vUv", type: "vec2", location: ZERO }],
    statements: [assignStmt("vUv", uvExpr)],
  });
};

const buildPassProgram = (pass: PostPassDescriptor): ReturnType<typeof shaderProgram> => {
  const strength = uniformNode("float", "pass_strength");
  const base = textureSampleNode("pass_tex", varyingNode("vec2", "vUv"));
  const safeStrength = EffNumber.clamp(pass.strength, { minimum: ZERO, maximum: Number.MAX_VALUE });
  const output = PASS_EXPR_BUILDERS[pass.kind]({ ...pass, strength: safeStrength }, base, strength);
  return shaderProgram("fragment", output, {
    bindings: [
      { name: "pass_tex", kind: "texture", type: "vec4", bindingIndex: ZERO },
      { name: "pass_strength", kind: "uniform", type: "float", bindingIndex: ONE },
      { name: "pass_tex_sampler", kind: "sampler", type: "void", bindingIndex: TWO },
    ],
    varyings: [{ name: "vUv", type: "vec2", location: ZERO }],
  });
};

export const compileFullscreenVertexWgsl = (): string =>
  compileWgsl(buildFullscreenVertexProgram());

export const compileFullscreenVertexGlsl = (): string =>
  compileGlsl300(buildFullscreenVertexProgram());

export const compilePassWgsl = (pass: PostPassDescriptor): string =>
  compileWgsl(buildPassProgram(pass));

export const compilePassGlsl = (pass: PostPassDescriptor): string =>
  compileGlsl300(buildPassProgram(pass));
