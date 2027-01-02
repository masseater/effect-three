import { MIDPOINT, NOTHING, WHOLE } from "@effect-three/numbers";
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
    right: vec4Node(WHOLE, WHOLE, { zz: 1, ww: 1 }).ast,
  });

const buildSceneExpr: PassExprBuilder = (_pass, base) => base;

const buildBloomExpr: PassExprBuilder = (pass, base, strength) => {
  const boost = smoothstepNode(floatNode(pass.threshold), floatNode(WHOLE), strength);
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
    floatNode(NOTHING),
    floatNode(WHOLE),
  );
  const dark = vec4Node(NOTHING, NOTHING, { zz: 0, ww: 1 });
  return mixNode(base, dark, exprOf("vec4", edge.ast));
};

const buildGradeExpr: PassExprBuilder = (pass, base, strength) => {
  const rawPow = paramOf(pass, "pow", pass.strength);
  const exponent = Math.max(Number.EPSILON, paramOf(pass, "gamma", rawPow));
  const expVec = vec4Node(exponent, exponent, { zz: exponent, ww: 1 });
  const safeBase = addNode(
    base,
    vec4Node(Number.EPSILON, Number.EPSILON, { zz: Number.EPSILON, ww: 0 }),
  );
  return mulNode(powNode(safeBase, expVec), uniformGainVec4(strength));
};

const buildShaderExpr: PassExprBuilder = (pass, base, strength) => {
  const bias = paramOf(pass, "bias", NOTHING);
  return addNode(
    mulNode(base, uniformGainVec4(strength)),
    vec4Node(bias, bias, { zz: bias, ww: 0 }),
  );
};

const buildSpatialExpr: PassExprBuilder = (pass, base, strength) => {
  const uv = varyingNode("vec2", "vUv");
  const neighbor = textureSampleNode(
    "pass_tex",
    addNode(uv, vec2Node(SHADER_UV_STEP * pass.radius, NOTHING)),
  );
  const delta = subNode(neighbor, base);
  const weight = exprOf("vec4", {
    op: "binary",
    type: "vec4",
    kind: "mul",
    left: strength.ast,
    right: vec4Node(pass.strength, pass.strength, { zz: pass.strength, ww: 0 }).ast,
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
  const uvExpr = addNode(mulNode(pos, vec2Node(MIDPOINT, MIDPOINT)), vec2Node(MIDPOINT, MIDPOINT));
  const clipPos = vec4FromVec3(vec3FromVec2(pos, floatNode(NOTHING)), floatNode(WHOLE));
  return shaderProgram("vertex", clipPos, {
    attributes: [{ name: "aPosition", type: "vec2", location: 0 }],
    varyings: [{ name: "vUv", type: "vec2", location: 0 }],
    statements: [assignStmt("vUv", uvExpr)],
  });
};

const buildPassProgram = (pass: PostPassDescriptor): ReturnType<typeof shaderProgram> => {
  const strength = uniformNode("float", "pass_strength");
  const base = textureSampleNode("pass_tex", varyingNode("vec2", "vUv"));
  const safeStrength = EffNumber.clamp(pass.strength, { minimum: 0, maximum: Number.MAX_VALUE });
  const output = PASS_EXPR_BUILDERS[pass.kind]({ ...pass, strength: safeStrength }, base, strength);
  return shaderProgram("fragment", output, {
    bindings: [
      { name: "pass_tex", kind: "texture", type: "vec4", bindingIndex: 0 },
      { name: "pass_strength", kind: "uniform", type: "float", bindingIndex: 1 },
      { name: "pass_tex_sampler", kind: "sampler", type: "void", bindingIndex: 2 },
    ],
    varyings: [{ name: "vUv", type: "vec2", location: 0 }],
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
