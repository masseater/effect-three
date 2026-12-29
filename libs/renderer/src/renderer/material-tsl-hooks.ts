import { ZERO } from "@effect-three/core/numbers";
import { normalizeTslHook } from "@effect-three/shading/materials";
import { emitGlslExpr, emitWgslExpr, tslOutput } from "@effect-three/tsl/tsl";
import { Array as EffArray, Option, Predicate, String as EffString } from "effect";

import type { CoordinateSystemKind, MaterialDescriptor, TslHookInput } from "#/types.ts";

export type {
  UserTextureBinding,
  UserTextureKind,
  UserUniformBinding,
} from "./material-shader-chunks.ts";

export type TslAstParam = Parameters<typeof emitWgslExpr>[0];

/** @hime5 effect-three.renderer.material-tsl.update-cb */
export type ObjectUpdateCallback = (event: Readonly<{ object: unknown; frameId: number }>) => void;

/** @hime5 effect-three.renderer.material-tsl.dialect */
export type ShaderDialect = "wgsl" | "glsl";

/** @hime5 effect-three.renderer.material-tsl.stage */
export type HookStage = "vertex" | "fragment";

/** @hime5 effect-three.renderer.material-tsl.compiled-hook */
export interface CompiledHookExpr {
  readonly isRaw: boolean;
  readonly code: string;
  readonly statements: readonly string[];
  readonly isVec4: boolean;
  readonly updates: readonly ObjectUpdateCallback[];
}

/** @hime5 effect-three.renderer.material-tsl.resolved-stage */
export interface ResolvedStageHook {
  readonly fullOverride: Option.Option<string>;
  readonly inlineLines: readonly string[];
  readonly statements: readonly string[];
  readonly isClipOverride: boolean;
  readonly clipExpr: Option.Option<string>;
  readonly updates: readonly ObjectUpdateCallback[];
}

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

export const isAstNode = (val: unknown): val is TslAstParam =>
  Predicate.isObject(val) && Predicate.isString(val["op"]);

const isStmtLike = (val: unknown): val is TslStatementLike =>
  Predicate.isObject(val) && Predicate.isString(val["kind"]);

const hasStatementsProp = (val: object): val is Readonly<{ statements: readonly unknown[] }> =>
  "statements" in val && EffArray.isArray(val.statements);

const hasUpdatesProp = (val: object): val is Readonly<{ onObjectUpdates: readonly unknown[] }> =>
  "onObjectUpdates" in val && EffArray.isArray(val.onObjectUpdates);

const isUpdateCallback = (val: unknown): val is ObjectUpdateCallback => Predicate.isFunction(val);

export const extractHookAstNode = (hook: TslHookInput): Option.Option<TslAstParam> => {
  const raw: unknown = hook;
  if (!Predicate.isObject(raw)) {
    return Option.none();
  }
  if (isAstNode(raw)) {
    return Option.some(raw);
  }
  if ("ast" in raw && isAstNode(raw["ast"])) {
    return Option.some(raw["ast"]);
  }
  return Option.none();
};

export const extractAttachedStatements = (hook: TslHookInput): readonly TslStatementLike[] => {
  if (!Predicate.isObject(hook) || !hasStatementsProp(hook)) {
    return [];
  }
  const out: TslStatementLike[] = [];
  for (const item of hook.statements) {
    if (isStmtLike(item)) {
      out.push(item);
    }
  }
  return out;
};

export const extractAttachedUpdates = (hook: TslHookInput): readonly ObjectUpdateCallback[] => {
  if (!Predicate.isObject(hook) || !hasUpdatesProp(hook)) {
    return [];
  }
  const out: ObjectUpdateCallback[] = [];
  for (const item of hook.onObjectUpdates) {
    if (isUpdateCallback(item)) {
      out.push(item);
    }
  }
  return out;
};

const emitExprForDialect = (ast: TslAstParam, dialect: ShaderDialect): string => {
  if (dialect === "wgsl") {
    return emitWgslExpr(ast);
  }
  return emitGlslExpr(ast);
};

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

const glslTypeForAst = (ast: TslAstParam): string => {
  if ("type" in ast && Predicate.isString(ast.type)) {
    return GLSL_TYPE_MAP[ast.type] ?? "float";
  }
  return "vec4";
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

const emitStatements: StmtBlockEmitter = (stmts, dialect, indent): readonly string[] => {
  const out: string[] = [];
  const ctx = { dialect, indent, emitBlock: emitStatements };
  for (const stmt of stmts) {
    if (stmt.kind === "if") {
      out.push(...emitIfLines(stmt, ctx));
    } else if (stmt.kind === "loop") {
      out.push(...emitLoopLines(stmt, ctx));
    } else {
      out.push(...emitSimpleStmt(stmt, dialect, indent));
    }
  }
  return out;
};

const isVec4Hook = (hook: TslHookInput): boolean => {
  if (!Predicate.isObject(hook)) {
    return false;
  }
  if ("type" in hook && hook.type === "vec4") {
    return true;
  }
  if ("ast" in hook && Predicate.isObject(hook.ast)) {
    return hook.ast["type"] === "vec4";
  }
  return false;
};

const compileAstHook = (
  hook: TslHookInput,
  normalized: Readonly<{ wgsl: string; glsl: string }>,
  dialect: ShaderDialect,
): CompiledHookExpr => {
  let code = normalized.glsl;
  if (dialect === "wgsl") {
    code = normalized.wgsl;
  }
  return {
    isRaw: false,
    code,
    statements: emitStatements(extractAttachedStatements(hook), dialect, "  "),
    isVec4: isVec4Hook(hook),
    updates: extractAttachedUpdates(hook),
  };
};

export const compileHookInput = (
  hookOpt: Option.Option<TslHookInput>,
  dialect: ShaderDialect,
): Option.Option<CompiledHookExpr> => {
  if (!Option.isOption(hookOpt) || Option.isNone(hookOpt)) {
    return Option.none();
  }
  const hook = hookOpt.value;
  const normalized = normalizeTslHook(hook);
  if (normalized.kind === "raw") {
    return Option.some({
      isRaw: true,
      code: normalized.code,
      statements: [],
      isVec4: false,
      updates: extractAttachedUpdates(hook),
    });
  }
  return Option.some(compileAstHook(hook, normalized, dialect));
};

const resolveFullOverride = (
  src: string,
  dialect: ShaderDialect,
): Option.Option<Option.Option<string>> => {
  if (EffString.includes("@vertex")(src) || EffString.includes("@fragment")(src)) {
    if (dialect === "wgsl") {
      return Option.some(Option.some(src));
    }
    return Option.some(Option.none());
  }
  if (EffString.includes("#version")(src)) {
    if (dialect === "glsl") {
      return Option.some(Option.some(src));
    }
    return Option.some(Option.none());
  }
  return Option.none();
};

const resolveInlineHookLine = (src: string, stage: HookStage): string => {
  if (EffString.includes(";")(src)) {
    return `  ${src}`;
  }
  if (stage === "vertex") {
    return `  worldPos = ${src};`;
  }
  return `  litColor = ${src};`;
};

const emptyResolvedStage = (): ResolvedStageHook => ({
  fullOverride: Option.none(),
  inlineLines: [],
  statements: [],
  isClipOverride: false,
  clipExpr: Option.none(),
  updates: [],
});

const resolveRawStageHook = (
  item: CompiledHookExpr,
  dialect: ShaderDialect,
  stage: HookStage,
): ResolvedStageHook => {
  const fullOpt = resolveFullOverride(item.code, dialect);
  if (Option.isSome(fullOpt)) {
    return { ...emptyResolvedStage(), fullOverride: fullOpt.value, updates: item.updates };
  }
  return {
    ...emptyResolvedStage(),
    inlineLines: [resolveInlineHookLine(item.code, stage)],
    updates: item.updates,
  };
};

export const resolveStageHook = (
  hookOpt: Option.Option<TslHookInput>,
  dialect: ShaderDialect,
  stage: HookStage,
): ResolvedStageHook => {
  const compiled = compileHookInput(hookOpt, dialect);
  if (Option.isNone(compiled)) {
    return emptyResolvedStage();
  }
  const item = compiled.value;
  if (item.isRaw) {
    return resolveRawStageHook(item, dialect, stage);
  }
  if (stage === "vertex" && item.isVec4) {
    return {
      ...emptyResolvedStage(),
      statements: item.statements,
      isClipOverride: true,
      clipExpr: Option.some(item.code),
      updates: item.updates,
    };
  }
  return {
    ...emptyResolvedStage(),
    statements: item.statements,
    inlineLines: [resolveInlineHookLine(item.code, stage)],
    updates: item.updates,
  };
};

export const isTslHookValue = (val: unknown): val is TslHookInput => {
  if (Predicate.isString(val)) {
    return true;
  }
  if (!Predicate.isObject(val)) {
    return false;
  }
  if (Predicate.isString(val["op"])) {
    return true;
  }
  const { ast } = val;
  return Predicate.isObject(ast) && Predicate.isString(ast["op"]);
};

const hasAttachmentsRecord = (
  val: unknown,
): val is Readonly<{ attachments: Readonly<Record<string, unknown>> }> =>
  Predicate.isObject(val) && Predicate.isObject(val["attachments"]);

export const extractMrtNormalHookInput = (
  mrtOpt: Option.Option<TslHookInput>,
): Option.Option<TslHookInput> => {
  if (Option.isNone(mrtOpt)) {
    return Option.none();
  }
  const raw: unknown = mrtOpt.value;
  if (hasAttachmentsRecord(raw)) {
    const { attachments } = raw;
    if ("normal" in attachments && isTslHookValue(attachments["normal"])) {
      return Option.some(attachments["normal"]);
    }
    return Option.none();
  }
  return mrtOpt;
};

export const extractMrtNormalHook = (
  mrtOpt: Option.Option<TslHookInput>,
  dialect: ShaderDialect,
): Option.Option<CompiledHookExpr> => compileHookInput(extractMrtNormalHookInput(mrtOpt), dialect);

export const resolveSetupHookOption = (
  setupOpt: MaterialDescriptor["hooks"]["setupPosition"],
  coord: CoordinateSystemKind,
  stage: HookStage,
): Option.Option<TslHookInput> => {
  if (Option.isNone(setupOpt)) {
    return Option.none();
  }
  return Option.fromUndefinedOr(setupOpt.value({ coordinateSystem: coord, stage }));
};

export const resolveFogHookOption = (
  material: MaterialDescriptor,
  sceneFogNode: TslHookInput | undefined,
  coord: CoordinateSystemKind,
): Option.Option<TslHookInput> => {
  if (!material.fog) {
    return Option.none();
  }
  const baseInput: TslHookInput = tslOutput();
  if (Option.isSome(material.hooks.setupFog)) {
    return Option.some(
      material.hooks.setupFog.value({ coordinateSystem: coord, stage: "fragment" }, baseInput),
    );
  }
  return Option.fromUndefinedOr(sceneFogNode);
};
