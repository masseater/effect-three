import { astTypeOf, exprOf, shareRepeatedExprs, tslOutput } from "@effect-three/tsl/tsl";
import { Array as EffArray, Option, Predicate, String as EffString } from "effect";

import type { CoordinateSystemKind, MaterialDescriptor, TslHookInput } from "#/types.ts";

import { emitExprForDialect, emitTslStatements, isAstNode } from "./material-tsl-stmts.ts";
import type { ShaderDialect, TslAstParam, TslStatementLike } from "./material-tsl-stmts.ts";

export type {
  UserTextureBinding,
  UserTextureKind,
  UserUniformBinding,
} from "./material-shader-chunks.ts";
export { isAstNode } from "./material-tsl-stmts.ts";
export { readsIntegers, texelRead } from "./texel-reads.ts";
export type {
  ShaderDialect,
  TslAstParam,
  TslStatementLike,
  VaryingSourceKind,
} from "./material-tsl-stmts.ts";

/** @hime5 effect-three.renderer.material-tsl.update-cb */
export type ObjectUpdateCallback = (event: Readonly<{ object: unknown; frameId: number }>) => void;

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

type TslExprBlock = ReturnType<typeof shareRepeatedExprs>;

type TslBlockStatement = TslExprBlock["statements"][number];

const isBlockStatement = (val: unknown): val is TslBlockStatement =>
  Predicate.isObject(val) && Predicate.isString(val["kind"]);

const hasStatementsProp = (val: object): val is Readonly<{ statements: readonly unknown[] }> =>
  "statements" in val && EffArray.isArray(val.statements);

const hasUpdatesProp = (val: object): val is Readonly<{ onObjectUpdates: readonly unknown[] }> =>
  "onObjectUpdates" in val && EffArray.isArray(val.onObjectUpdates);

const isUpdateCallback = (val: unknown): val is ObjectUpdateCallback => Predicate.isFunction(val);

const readHookAst = (hook: TslHookInput): Option.Option<TslAstParam> => {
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

const readHookStatements = (hook: TslHookInput): readonly TslBlockStatement[] => {
  if (!Predicate.isObject(hook) || !hasStatementsProp(hook)) {
    return [];
  }
  const out: TslBlockStatement[] = [];
  for (const item of hook.statements) {
    if (isBlockStatement(item)) {
      out.push(item);
    }
  }
  return out;
};

/** @hime5 effect-three.renderer.material-tsl.hook-expr */
export type HookExpr = ReturnType<typeof exprOf> &
  Readonly<{ statements: readonly TslBlockStatement[] }>;

export const readHookExpr = (hook: TslHookInput): Option.Option<HookExpr> =>
  Option.map(readHookAst(hook), (ast) => ({
    ...exprOf(astTypeOf(ast), ast),
    statements: readHookStatements(hook),
  }));

const readSharedBlock = (hook: TslHookInput): Option.Option<TslExprBlock> =>
  Option.map(readHookAst(hook), (output) =>
    shareRepeatedExprs({ statements: readHookStatements(hook), output }),
  );

export const extractHookAstNode = (hook: TslHookInput): Option.Option<TslAstParam> =>
  Option.map(readSharedBlock(hook), (block) => block.output);

export const extractAttachedStatements = (hook: TslHookInput): readonly TslStatementLike[] =>
  Option.match(readSharedBlock(hook), {
    onNone: () => readHookStatements(hook),
    onSome: (block) => block.statements,
  });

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

const isVec4Hook = (hook: TslHookInput): boolean => {
  const astOpt = readHookAst(hook);
  if (Option.isSome(astOpt) && "type" in astOpt.value && astOpt.value.type === "vec4") {
    return true;
  }
  return Predicate.isObject(hook) && "type" in hook && hook.type === "vec4";
};

const compileAstHook = (hook: TslHookInput, dialect: ShaderDialect): CompiledHookExpr => {
  const code = Option.match(extractHookAstNode(hook), {
    onNone: () => "",
    onSome: (ast) => emitExprForDialect(ast, dialect),
  });
  return {
    isRaw: false,
    code,
    statements: emitTslStatements(extractAttachedStatements(hook), dialect, "  "),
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
  if (Predicate.isString(hook)) {
    return Option.some({
      isRaw: true,
      code: hook,
      statements: [],
      isVec4: false,
      updates: extractAttachedUpdates(hook),
    });
  }
  return Option.some(compileAstHook(hook, dialect));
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

export const isRawHook = (hook: TslHookInput): hook is string => Predicate.isString(hook);

const resolveCompiledStageHook = (
  item: CompiledHookExpr,
  dialect: ShaderDialect,
  stage: HookStage,
): ResolvedStageHook => {
  if (item.isRaw) {
    return resolveRawStageHook(item, dialect, stage);
  }
  if (stage === "fragment") {
    return { ...emptyResolvedStage(), updates: item.updates };
  }
  if (item.isVec4) {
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

export const resolveStageHook = (
  hookOpt: Option.Option<TslHookInput>,
  dialect: ShaderDialect,
  stage: HookStage,
): ResolvedStageHook => {
  const compiled = compileHookInput(hookOpt, dialect);
  if (Option.isNone(compiled)) {
    return emptyResolvedStage();
  }
  return resolveCompiledStageHook(compiled.value, dialect, stage);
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

const extractNormalProp = (rec: Readonly<Record<string, unknown>>): Option.Option<TslHookInput> => {
  if ("normal" in rec && isTslHookValue(rec["normal"])) {
    return Option.some(rec["normal"]);
  }
  return Option.none();
};

export const extractMrtNormalHookInput = (
  mrtOpt: MaterialDescriptor["hooks"]["mrtNode"],
): Option.Option<TslHookInput> => {
  if (Option.isNone(mrtOpt)) {
    return Option.none();
  }
  const raw: unknown = mrtOpt.value;
  if (hasAttachmentsRecord(raw)) {
    return extractNormalProp(raw.attachments);
  }
  if (Predicate.isObject(raw) && !isTslHookValue(raw)) {
    return extractNormalProp(raw);
  }
  if (isTslHookValue(raw)) {
    return Option.some(raw);
  }
  return Option.none();
};

export const extractMrtNormalHook = (
  mrtOpt: MaterialDescriptor["hooks"]["mrtNode"],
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
    if (Predicate.isNotUndefined(sceneFogNode)) {
      return Option.some(
        material.hooks.setupFog.value(
          { coordinateSystem: coord, stage: "fragment", sceneFogNode },
          baseInput,
        ),
      );
    }
    return Option.some(
      material.hooks.setupFog.value({ coordinateSystem: coord, stage: "fragment" }, baseInput),
    );
  }
  return Option.fromUndefinedOr(sceneFogNode);
};
