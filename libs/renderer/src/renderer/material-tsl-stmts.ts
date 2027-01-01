import { ONE, ZERO } from "@effect-three/core/numbers";
import { astTypeOf, emitGlslMaterialExpr, emitWgslExpr } from "@effect-three/tsl/tsl";
import {
  Array as EffArray,
  Option,
  Predicate,
  Record as EffRecord,
  String as EffString,
} from "effect";

export type TslAstParam = Parameters<typeof emitWgslExpr>[0];

/** @hime5 effect-three.renderer.material-tsl.dialect */
export type ShaderDialect = "wgsl" | "glsl";

/** @hime5 effect-three.renderer.material-tsl.stmt-like */
export interface TslStatementLike {
  readonly kind: string;
  readonly name?: string;
  readonly target?: string;
  readonly value?: TslAstParam;
  readonly coord?: TslAstParam;
  readonly cond?: TslAstParam;
  readonly thenBody?: readonly TslStatementLike[];
  readonly elseBody?: readonly TslStatementLike[];
  readonly count?: number;
  readonly indexName?: string;
  readonly body?: readonly TslStatementLike[];
  readonly start?: TslAstParam;
  readonly end?: TslAstParam;
}

/** @hime5 effect-three.renderer.material-tsl.block-emitter */
type StmtBlockEmitter = (
  stmts: readonly TslStatementLike[],
  dialect: ShaderDialect,
  indent: string,
) => readonly string[];

/** @hime5 effect-three.renderer.material-tsl.glsl-type-map */
const GLSL_TYPE_MAP: Readonly<Record<string, string>> = {
  float: "float",
  int: "int",
  uint: "uint",
  bool: "bool",
  vec2: "vec2",
  vec3: "vec3",
  vec4: "vec4",
  ivec2: "ivec2",
  uvec2: "uvec2",
  uvec3: "uvec3",
  mat3: "mat3",
  mat4: "mat4",
};

export const isAstNode = (val: unknown): val is TslAstParam =>
  Predicate.isObject(val) && Predicate.isString(val["op"]);

export const emitExprForDialect = (ast: TslAstParam, dialect: ShaderDialect): string => {
  if (dialect === "wgsl") {
    return emitWgslExpr(ast);
  }
  return emitGlslMaterialExpr(ast);
};

const glslTypeForAst = (ast: TslAstParam): string => {
  const tag = astTypeOf(ast);
  return GLSL_TYPE_MAP[tag] ?? "float";
};

const emitLetLine = (
  stmt: TslStatementLike,
  dialect: ShaderDialect,
  indent: string,
): readonly string[] => {
  if (Predicate.isUndefined(stmt.name) || !isAstNode(stmt.value)) {
    return [];
  }
  const exprCode = emitExprForDialect(stmt.value, dialect);
  if (dialect === "wgsl") {
    return [`${indent}var ${stmt.name} = ${exprCode};`];
  }
  return [`${indent}${glslTypeForAst(stmt.value)} ${stmt.name} = ${exprCode};`];
};

const emitIfLines = (
  stmt: TslStatementLike,
  ctx: Readonly<{ dialect: ShaderDialect; indent: string; emitBlock: StmtBlockEmitter }>,
): readonly string[] => {
  if (!isAstNode(stmt.cond)) {
    return [];
  }
  const condCode = emitExprForDialect(stmt.cond, ctx.dialect);
  const innerIndent = `${ctx.indent}  `;
  const thenLines = ctx.emitBlock(stmt.thenBody ?? [], ctx.dialect, innerIndent);
  const elseLines = ctx.emitBlock(stmt.elseBody ?? [], ctx.dialect, innerIndent);
  if (elseLines.length === ZERO) {
    return [`${ctx.indent}if (${condCode}) {`, ...thenLines, `${ctx.indent}}`];
  }
  return [
    `${ctx.indent}if (${condCode}) {`,
    ...thenLines,
    `${ctx.indent}} else {`,
    ...elseLines,
    `${ctx.indent}}`,
  ];
};

const resolveLoopBoundCode = (
  node: TslAstParam | undefined,
  fallback: string,
  dialect: ShaderDialect,
): string => {
  if (isAstNode(node)) {
    return emitExprForDialect(node, dialect);
  }
  return fallback;
};

const emitLoopLines = (
  stmt: TslStatementLike,
  ctx: Readonly<{ dialect: ShaderDialect; indent: string; emitBlock: StmtBlockEmitter }>,
): readonly string[] => {
  const idxName = stmt.indexName ?? "tsl_idx";
  const bodyLines = ctx.emitBlock(stmt.body ?? [], ctx.dialect, `${ctx.indent}  `);
  const count = Math.max(ZERO, Math.trunc(stmt.count ?? ZERO));
  const startCode = resolveLoopBoundCode(stmt.start, "0", ctx.dialect);
  const endCode = resolveLoopBoundCode(stmt.end, String(count), ctx.dialect);
  if (ctx.dialect === "wgsl") {
    return [
      `${ctx.indent}for (var ${idxName}: i32 = i32(${startCode}); ${idxName} < i32(${endCode}); ${idxName} = ${idxName} + 1i) {`,
      ...bodyLines,
      `${ctx.indent}}`,
    ];
  }
  return [
    `${ctx.indent}for (int ${idxName} = int(${startCode}); ${idxName} < int(${endCode}); ${idxName}++) {`,
    ...bodyLines,
    `${ctx.indent}}`,
  ];
};

const emitTextureStoreStmt = (
  stmt: TslStatementLike,
  dialect: ShaderDialect,
  indent: string,
): readonly string[] => {
  if (
    dialect !== "wgsl" ||
    Predicate.isUndefined(stmt.name) ||
    !isAstNode(stmt.coord) ||
    !isAstNode(stmt.value)
  ) {
    return [];
  }
  const coordCode = emitWgslExpr(stmt.coord);
  const valCode = emitWgslExpr(stmt.value);
  return [`${indent}textureStore(${stmt.name}, vec2<u32>(${coordCode}), ${valCode});`];
};

const emitKeywordStmt = (kind: string, indent: string): readonly string[] => {
  if (kind === "break") {
    return [`${indent}break;`];
  }
  if (kind === "discard") {
    return [`${indent}discard;`];
  }
  return [];
};

const emitSimpleStmt = (
  stmt: TslStatementLike,
  dialect: ShaderDialect,
  indent: string,
): readonly string[] => {
  if (stmt.kind === "let") {
    return emitLetLine(stmt, dialect, indent);
  }
  if (stmt.kind === "assign" && Predicate.isNotUndefined(stmt.target) && isAstNode(stmt.value)) {
    return [`${indent}${stmt.target} = ${emitExprForDialect(stmt.value, dialect)};`];
  }
  if (stmt.kind === "texture-store") {
    return emitTextureStoreStmt(stmt, dialect, indent);
  }
  return emitKeywordStmt(stmt.kind, indent);
};

const emitSingleStmt = (
  stmt: TslStatementLike,
  ctx: Readonly<{ dialect: ShaderDialect; indent: string; emitBlock: StmtBlockEmitter }>,
): readonly string[] => {
  if (stmt.kind === "if") {
    return emitIfLines(stmt, ctx);
  }
  if (stmt.kind === "loop") {
    return emitLoopLines(stmt, ctx);
  }
  return emitSimpleStmt(stmt, ctx.dialect, ctx.indent);
};

export const emitTslStatements = (
  stmts: readonly TslStatementLike[],
  dialect: ShaderDialect,
  indent: string,
): readonly string[] => {
  const out: string[] = [];
  for (const stmt of stmts) {
    out.push(...emitSingleStmt(stmt, { dialect, indent, emitBlock: emitTslStatements }));
  }
  return out;
};

/** @hime5 effect-three.renderer.material-stmts.local-keywords */
const LOCAL_KEYWORDS: ReadonlySet<string> = new Set(["var", ...EffRecord.values(GLSL_TYPE_MAP)]);

/** @hime5 effect-three.renderer.material-stmts.local-decl */
interface LocalDeclaration {
  readonly name: string;
  readonly assignment: string;
}

const readLocalDeclaration = (line: string): Option.Option<LocalDeclaration> => {
  const [head, ...value] = EffString.split(" = ")(line);
  const [first, second, keyword = "", name = "", ...rest] = EffString.split(" ")(head);
  if (first !== "" || second !== "" || rest.length > ZERO || !LOCAL_KEYWORDS.has(keyword)) {
    return Option.none();
  }
  return Option.some({ name, assignment: EffArray.join([`  ${name}`, ...value], " = ") });
};

const assignIfDeclared = (line: string, declared: ReadonlySet<string>): string =>
  readLocalDeclaration(line).pipe(
    Option.filter(({ name }) => declared.has(name)),
    Option.match({ onNone: () => line, onSome: ({ assignment }) => assignment }),
  );

class LocalScopes {
  #scopes: readonly ReadonlySet<string>[] = [new Set()];

  public visible(): ReadonlySet<string> {
    return this.#scopes[this.#scopes.length - ONE] ?? new Set();
  }

  public declare(name: string): void {
    this.#scopes = [...EffArray.dropRight(this.#scopes, ONE), new Set([...this.visible(), name])];
  }

  public leave(line: string): void {
    if (!EffString.startsWith(" ")(line)) {
      this.#scopes = [new Set()];
    } else if (EffString.startsWith("}")(EffString.trimStart(line))) {
      this.#scopes = EffArray.dropRight(this.#scopes, ONE);
    }
  }

  public enter(line: string): void {
    if (EffString.endsWith("{")(line)) {
      this.#scopes = [...this.#scopes, this.visible()];
    }
  }
}

export const declareLocalsOnce = (lines: readonly string[]): readonly string[] => {
  const scopes = new LocalScopes();
  const out: string[] = [];
  for (const line of lines) {
    scopes.leave(line);
    out.push(assignIfDeclared(line, scopes.visible()));
    const declaration = readLocalDeclaration(line);
    if (Option.isSome(declaration)) {
      scopes.declare(declaration.value.name);
    }
    scopes.enter(line);
  }
  return out;
};

/** @hime5 effect-three.renderer.material-stmts.depth-tex-ref */
interface DepthSampledTexRef {
  readonly name: string;
  readonly isDepthSampled?: boolean;
}

const rewriteOneWgslDepthLine = (
  line: string,
  depthTexs: readonly DepthSampledTexRef[],
  hasViewportColor: boolean,
): string => {
  let cur = line;
  for (const tex of depthTexs) {
    cur = EffString.replaceAll(
      `textureSample(${tex.name}, ${tex.name}_sampler, `,
      `_sampleDepth_${tex.name}(`,
    )(cur);
    cur = EffString.replaceAll(
      `textureSampleLevel(${tex.name}, ${tex.name}_sampler, `,
      `_sampleDepthLod_${tex.name}(`,
    )(cur);
    cur = EffString.replaceAll(`textureLoad(${tex.name}, `, `_loadDepth_${tex.name}(`)(cur);
  }
  if (hasViewportColor) {
    cur = EffString.replaceAll(
      "textureSample(tsl_viewport_texture, tsl_viewport_texture_sampler, ",
      "_sampleViewport_tsl_viewport_texture(",
    )(cur);
  }
  return cur;
};

const collectDepthAndViewportRefs = (
  textures: readonly DepthSampledTexRef[],
): Readonly<{ depthTexs: readonly DepthSampledTexRef[]; hasViewportColor: boolean }> => {
  const depthTexs: DepthSampledTexRef[] = [];
  let hasViewportColor = false;
  for (const tex of textures) {
    if (tex.isDepthSampled === true) {
      depthTexs.push(tex);
    } else if (tex.name === "tsl_viewport_texture") {
      hasViewportColor = true;
    }
  }
  return { depthTexs, hasViewportColor };
};

export const finishWgslBody = (
  source: readonly string[],
  textures: readonly DepthSampledTexRef[],
): readonly string[] => {
  const lines = declareLocalsOnce(source);
  const { depthTexs, hasViewportColor } = collectDepthAndViewportRefs(textures);
  if (depthTexs.length === ZERO && !hasViewportColor) {
    return lines;
  }
  const out: string[] = [];
  for (const line of lines) {
    out.push(rewriteOneWgslDepthLine(line, depthTexs, hasViewportColor));
  }
  return out;
};

/** @hime5 effect-three.renderer.material-glsl.inst-inputs */
const GLSL_INSTANCE_MATRIX_INPUTS: readonly string[] = [
  "layout(location = 12) in vec4 aInstMat0;",
  "layout(location = 13) in vec4 aInstMat1;",
  "layout(location = 14) in vec4 aInstMat2;",
  "layout(location = 15) in vec4 aInstMat3;",
];

/** @hime5 effect-three.renderer.material-stmts.glsl-attr-ref */
interface GlslVertAttrRef {
  readonly name: string;
  readonly location: number;
  readonly glslType: string;
}

/** @hime5 effect-three.renderer.material-stmts.varying-source-kind */
export type VaryingSourceKind = "attribute" | "varying";

/** @hime5 effect-three.renderer.material-stmts.glsl-varying-ref */
interface GlslVaryingRef {
  readonly name: string;
  readonly glslType: string;
  readonly isInteger: boolean;
  readonly sourceKind: VaryingSourceKind;
  readonly glslSourceExpr: string;
}

export const glslExtraVertInputs = (
  extras: readonly GlslVertAttrRef[],
  hasInstanceMatrix: boolean,
): readonly string[] => {
  const out: string[] = [];
  for (const attr of extras) {
    out.push(`layout(location = ${String(attr.location)}) in ${attr.glslType} ${attr.name};`);
  }
  if (hasInstanceMatrix) {
    out.push(...GLSL_INSTANCE_MATRIX_INPUTS);
  }
  return out;
};

const glslVaryingName = (item: GlslVaryingRef): string => {
  if (item.sourceKind === "attribute") {
    return `_v_attr_${item.name}`;
  }
  return item.name;
};

export const glslVaryingDecls = (
  varyings: readonly GlslVaryingRef[],
  isOutput: boolean,
): readonly string[] => {
  let dir = "in";
  if (isOutput) {
    dir = "out";
  }
  const out: string[] = [
    `${dir} vec3 vWorldPos;`,
    `${dir} vec3 vNormal;`,
    `${dir} vec2 vUv;`,
    `${dir} vec3 vLocalPos;`,
  ];
  for (const item of varyings) {
    let qual = "";
    if (item.isInteger) {
      qual = "flat ";
    }
    out.push(`${qual}${dir} ${item.glslType} ${glslVaryingName(item)};`);
  }
  return out;
};

export const glslVertVaryingAssignLines = (
  varyings: readonly GlslVaryingRef[],
): readonly string[] => {
  const out: string[] = [];
  for (const item of varyings) {
    out.push(`  ${glslVaryingName(item)} = ${item.glslSourceExpr};`);
  }
  return out;
};

export const glslFragAttrVaryingLocals = (
  varyings: readonly GlslVaryingRef[],
): readonly string[] => {
  const out: string[] = [];
  for (const item of varyings) {
    if (item.sourceKind === "attribute") {
      out.push(`  ${item.glslType} ${item.name} = ${glslVaryingName(item)};`);
    }
  }
  return out;
};

export const glslModelMatLines = (hasInstanceMatrix: boolean): readonly string[] => {
  if (hasInstanceMatrix) {
    return [
      "  mat4 instMat = mat4(aInstMat0, aInstMat1, aInstMat2, aInstMat3);",
      "  mat4 modelMat = uModelMatrix * instMat;",
      "  mat3 vertNormMat = mat3(modelMat);",
    ];
  }
  return ["  mat4 modelMat = uModelMatrix;", "  mat3 vertNormMat = uNormalMatrix;"];
};

/** @hime5 effect-three.renderer.material-wgsl.draw-struct */
export const WGSL_DRAW_UNIFORM_HEADER: readonly string[] = [
  "struct DrawUniforms {",
  "  uModelMatrix: mat4x4<f32>,",
  "  uViewProjMatrix: mat4x4<f32>,",
  "  uNormalMatrix: mat3x3<f32>,",
  "  uCameraPos: vec4<f32>,",
  "  uViewMatrix: mat4x4<f32>,",
  "  uProjMatrix: mat4x4<f32>,",
  "  uCameraWorldMatrix: mat4x4<f32>,",
  "}",
  "@group(0) @binding(0) var<uniform> uDraw: DrawUniforms;",
];

/** @hime5 effect-three.renderer.material-wgsl.mat-struct */
export const WGSL_MATERIAL_UNIFORM_STRUCT: readonly string[] = [
  "struct MaterialUniforms {",
  "  uBaseColor: vec4<f32>,",
  "  uEmissive: vec4<f32>,",
  "  uPbrParams: vec4<f32>,",
  "  uRenderParams: vec4<f32>,",
  "  uCameraAndDepth: vec4<f32>,",
  "  uAmbientColor: vec4<f32>,",
  "  uHemiSky: vec4<f32>,",
  "  uHemiGround: vec4<f32>,",
  "  uHemiDir: vec4<f32>,",
  "  uResolution: vec4<f32>,",
  "  uViewMatrix: mat4x4<f32>,",
  "  uLightShadowMatrix: mat4x4<f32>,",
  "  uProjMatrix: mat4x4<f32>,",
  "  uCameraWorldMatrix: mat4x4<f32>,",
  "  uSpecular: vec4<f32>,",
  "  uSheen: vec4<f32>,",
  "  uFilm: vec4<f32>,",
  "  uLobes: vec4<f32>,",
  "}",
];

/** @hime5 effect-three.renderer.material-wgsl.shadow-helper */
export const WGSL_SHADOW_HELPER: readonly string[] = [
  "@group(0) @binding(5) var uShadowMap: texture_depth_2d;",
  "@group(0) @binding(6) var uShadowSampler: sampler_comparison;",
  "fn sampleShadowFactor(worldPos: vec3<f32>) -> f32 {",
  "  let clipPos = uMaterial.uLightShadowMatrix * vec4<f32>(worldPos, 1.0);",
  "  let ndc = clipPos.xyz / max(clipPos.w, 1e-6);",
  "  let suv = vec2<f32>(ndc.x * 0.5 + 0.5, 0.5 - ndc.y * 0.5);",
  "  let bias = select(uMaterial.uHemiDir.w, 0.002, uMaterial.uHemiDir.w <= 0.0);",
  "  let cmpDepth = clamp(ndc.z - bias, 0.0, 1.0);",
  "  let raw = textureSampleCompareLevel(uShadowMap, uShadowSampler, clamp(suv, vec2<f32>(0.0), vec2<f32>(1.0)), cmpDepth);",
  "  let inBounds = suv.x >= 0.0 && suv.x <= 1.0 && suv.y >= 0.0 && suv.y <= 1.0 && ndc.z >= 0.0 && ndc.z <= 1.0;",
  "  return select(1.0, raw, inBounds);",
  "}",
];

export const assembleFragCorpus = (
  blocks: readonly (readonly string[])[],
  makeShadowLines: (baseCorpus: string) => readonly string[],
): Readonly<{ shadowLines: readonly string[]; corpus: string }> => {
  const baseCorpus = EffArray.join(EffArray.flatten(blocks), "\n");
  const shadowLines = makeShadowLines(baseCorpus);
  return { shadowLines, corpus: `${baseCorpus}\n${EffArray.join(shadowLines, "\n")}` };
};
