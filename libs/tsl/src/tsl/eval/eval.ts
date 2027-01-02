import { LONE_ITEM, NOTHING, STEP, WHOLE, X_OFFSET } from "@effect-three/numbers";
import { Option, Predicate, Record as EffRecord } from "effect";

import type { TslAst, TslProgram, TslStatement } from "#/tsl/ast.ts";
import { builtinTargetName } from "#/tsl/builtin-target.ts";
import type { TslTypeTag } from "#/tsl/contract.ts";
import { astTypeOf, collectStageIoNames } from "#/tsl/shared.ts";

import { evalCastValues, evalIndexValues } from "./eval-bits.ts";
import { componentAt, evalBinary, evalSwizzle, evalTernary, evalUnary } from "./eval-ops.ts";
import { vectorWidthOf } from "./vector-width.ts";

/** @hime5 effect-three.tsl.eval.env */
interface TslEvalEnv {
  readonly uniforms?: Readonly<Record<string, readonly number[]>>;
  readonly attributes?: Readonly<Record<string, readonly number[]>>;
  readonly varyings?: Readonly<Record<string, readonly number[]>>;
  readonly locals?: Readonly<Record<string, readonly number[]>>;
  readonly builtins?: Readonly<Record<string, readonly number[]>>;
}

/** @hime5 effect-three.tsl.eval.block-state */
interface BlockEvalState {
  readonly env: TslEvalEnv;
  readonly declared: ReadonlySet<string>;
  readonly declaredVaryings: ReadonlySet<string>;
  readonly returned: Option.Option<readonly number[]>;
  readonly broke: boolean;
}

const lookupOptional = (
  table: Readonly<Record<string, readonly number[]>> | undefined,
  name: string,
): Option.Option<readonly number[]> => {
  if (Predicate.isUndefined(table)) {
    return Option.none();
  }
  return EffRecord.get(table, name);
};

const lookupEnv = (
  table: Readonly<Record<string, readonly number[]>> | undefined,
  name: string,
): readonly number[] => Option.getOrElse(lookupOptional(table, name), () => [NOTHING]);

const lookupVar = (env: TslEvalEnv, name: string): readonly number[] => {
  for (const table of [env.locals, env.attributes, env.varyings, env.uniforms, env.builtins]) {
    const hit = lookupOptional(table, name);
    if (Option.isSome(hit)) {
      return hit.value;
    }
  }
  return [NOTHING];
};

const lookupBuiltin = (
  env: TslEvalEnv,
  name: Extract<TslAst, { readonly op: "builtin" }>["name"],
  key?: string,
): readonly number[] => {
  const canonical = builtinTargetName(name, key);
  for (const lookupKey of [canonical, name]) {
    const hit = lookupVar(env, lookupKey);
    if (hit.length > LONE_ITEM || (hit[X_OFFSET] ?? NOTHING) !== NOTHING) {
      return hit;
    }
  }
  return lookupVar(env, canonical);
};

const evalSelectAst = (
  ast: Extract<TslAst, { readonly op: "select" }>,
  env: TslEvalEnv,
  evaluate: (node: TslAst, ctx: TslEvalEnv) => readonly number[],
): readonly number[] => {
  if (componentAt(evaluate(ast.cond, env), X_OFFSET) !== NOTHING) {
    return evaluate(ast.whenTrue, env);
  }
  return evaluate(ast.whenFalse, env);
};

const evalConstruct = (
  ast: Extract<TslAst, { readonly op: "construct" }>,
  env: TslEvalEnv,
  evaluate: (node: TslAst, ctx: TslEvalEnv) => readonly number[],
): readonly number[] => {
  const out: number[] = [];
  for (const part of ast.parts) {
    out.push(...evaluate(part, env));
  }
  const width = vectorWidthOf(ast.type);
  if (out.length === LONE_ITEM && width > WHOLE) {
    const scalar = out[X_OFFSET] ?? NOTHING;
    while (out.length < width) {
      out.push(scalar);
    }
  }
  return out;
};

type TslEvalMathAst = Extract<TslAst, { readonly op: "binary" | "unary" | "ternary" | "select" }>;

type TslEvalDataAst = Extract<TslAst, { readonly op: "swizzle" | "construct" | "cast" | "index" }>;

const evalMathAst = (
  ast: TslEvalMathAst,
  env: TslEvalEnv,
  evaluate: (node: TslAst, ctx: TslEvalEnv) => readonly number[],
): readonly number[] => {
  switch (ast.op) {
    case "binary": {
      return evalBinary(
        ast.kind,
        { left: evaluate(ast.left, env), right: evaluate(ast.right, env) },
        { left: astTypeOf(ast.left), right: astTypeOf(ast.right) },
      );
    }
    case "unary": {
      return evalUnary(ast.kind, evaluate(ast.arg, env));
    }
    case "ternary": {
      return evalTernary(ast.kind, [
        evaluate(ast.first, env),
        evaluate(ast.second, env),
        evaluate(ast.third, env),
      ]);
    }
    case "select": {
      return evalSelectAst(ast, env, evaluate);
    }
    default: {
      return [NOTHING];
    }
  }
};

const evalDataAst = (
  ast: TslEvalDataAst,
  env: TslEvalEnv,
  evaluate: (node: TslAst, ctx: TslEvalEnv) => readonly number[],
): readonly number[] => {
  switch (ast.op) {
    case "swizzle": {
      return evalSwizzle(evaluate(ast.target, env), ast.mask);
    }
    case "construct": {
      return evalConstruct(ast, env, evaluate);
    }
    case "cast": {
      return evalCastValues(evaluate(ast.value, env), ast.type);
    }
    case "index": {
      const targetTag: TslTypeTag = astTypeOf(ast.target);
      return evalIndexValues(
        evaluate(ast.target, env),
        componentAt(evaluate(ast.index, env), X_OFFSET),
        { targetTag, elemTag: ast.type },
      );
    }
    default: {
      return [NOTHING];
    }
  }
};

type TslEvalLeafAst = Extract<
  TslAst,
  { readonly op: "literal" | "uniform" | "attribute" | "varying" | "var" | "builtin" }
>;

const evalLeafAst = (ast: TslEvalLeafAst, env: TslEvalEnv): readonly number[] => {
  switch (ast.op) {
    case "literal": {
      return ast.values;
    }
    case "uniform": {
      return lookupEnv(env.uniforms, ast.name);
    }
    case "attribute": {
      return lookupEnv(env.attributes, ast.name);
    }
    case "varying": {
      return lookupEnv(env.varyings, ast.name);
    }
    case "var": {
      return lookupVar(env, ast.name);
    }
    case "builtin": {
      return lookupBuiltin(env, ast.name, ast.key);
    }
    default: {
      return [NOTHING];
    }
  }
};

const evalTextureFallback = (ast: TslAst): readonly number[] => {
  if (ast.op === "texture-size") {
    return [WHOLE, WHOLE];
  }
  if (
    ast.op === "texture-compare" ||
    ast.op === "storage" ||
    ast.op === "texture" ||
    ast.op === "call"
  ) {
    return [NOTHING];
  }
  return [NOTHING, NOTHING, NOTHING, WHOLE];
};

const isLeafOp = (ast: TslAst): ast is TslEvalLeafAst =>
  ast.op === "literal" ||
  ast.op === "uniform" ||
  ast.op === "attribute" ||
  ast.op === "varying" ||
  ast.op === "var" ||
  ast.op === "builtin";

const isMathOp = (ast: TslAst): ast is TslEvalMathAst =>
  ast.op === "binary" || ast.op === "unary" || ast.op === "ternary" || ast.op === "select";

const isDataOp = (ast: TslAst): ast is TslEvalDataAst =>
  ast.op === "swizzle" || ast.op === "construct" || ast.op === "cast" || ast.op === "index";

/** @hime5 effect-three.tsl.eval.evaluate */
type Evaluate = (ast: TslAst, env: TslEvalEnv) => readonly number[];

const evalInnerAst = (ast: TslAst, env: TslEvalEnv, evaluate: Evaluate): readonly number[] => {
  if (isMathOp(ast)) {
    return evalMathAst(ast, env, evaluate);
  }
  if (isDataOp(ast)) {
    return evalDataAst(ast, env, evaluate);
  }
  return evalTextureFallback(ast);
};

const evaluateOnce = (): Evaluate => {
  const values = new Map<TslAst, readonly number[]>();
  const evaluate: Evaluate = (ast, env) => {
    if (isLeafOp(ast)) {
      return evalLeafAst(ast, env);
    }
    return values.getOrInsertComputed(ast, () => evalInnerAst(ast, env, evaluate));
  };
  return evaluate;
};

export const evalAst = (ast: TslAst, env: TslEvalEnv = {}): readonly number[] =>
  evaluateOnce()(ast, env);

const addDeclared = (names: ReadonlySet<string>, next: string): ReadonlySet<string> =>
  new Set([...names, next]);

const withFreshBlock = (
  state: BlockEvalState,
  extraDeclared: readonly string[] = [],
): BlockEvalState => ({
  ...state,
  declared: new Set(extraDeclared),
  returned: Option.none(),
  broke: false,
});

const restoreBlockScope = (outer: BlockEvalState, inner: BlockEvalState): BlockEvalState => {
  const outerLocals = outer.env.locals ?? {};
  const innerLocals = inner.env.locals ?? {};
  let mergedLocals = outerLocals;
  for (const name of EffRecord.keys(outerLocals)) {
    if (!inner.declared.has(name)) {
      const updated = EffRecord.get(innerLocals, name);
      if (Option.isSome(updated)) {
        mergedLocals = EffRecord.set(mergedLocals, name, updated.value);
      }
    }
  }
  return {
    ...outer,
    env: { ...inner.env, locals: mergedLocals },
    returned: inner.returned,
    broke: inner.broke,
  };
};

const execLetStmt = (
  stmt: Extract<TslStatement, { readonly kind: "let" }>,
  state: BlockEvalState,
): BlockEvalState => {
  const val = evalAst(stmt.value, state.env);
  const nextLocals = EffRecord.set(state.env.locals ?? {}, stmt.name, val);
  return {
    ...state,
    env: { ...state.env, locals: nextLocals },
    declared: addDeclared(state.declared, stmt.name),
  };
};

const isVaryingAssignTarget = (target: string, state: BlockEvalState): boolean => {
  if (Option.isSome(lookupOptional(state.env.locals, target))) {
    return false;
  }
  return (
    state.declaredVaryings.has(target) || Option.isSome(lookupOptional(state.env.varyings, target))
  );
};

const execAssignStmt = (
  stmt: Extract<TslStatement, { readonly kind: "assign" }>,
  state: BlockEvalState,
): BlockEvalState => {
  const val = evalAst(stmt.value, state.env);
  if (isVaryingAssignTarget(stmt.target, state)) {
    const nextVaryings = EffRecord.set(state.env.varyings ?? {}, stmt.target, val);
    return { ...state, env: { ...state.env, varyings: nextVaryings } };
  }
  const nextLocals = EffRecord.set(state.env.locals ?? {}, stmt.target, val);
  return { ...state, env: { ...state.env, locals: nextLocals } };
};

const execIfStmt = (
  stmt: Extract<TslStatement, { readonly kind: "if" }>,
  state: BlockEvalState,
  runBlock: (stmts: readonly TslStatement[], ctx: BlockEvalState) => BlockEvalState,
): BlockEvalState => {
  if (componentAt(evalAst(stmt.cond, state.env), X_OFFSET) !== NOTHING) {
    return restoreBlockScope(state, runBlock(stmt.thenBody, withFreshBlock(state)));
  }
  return restoreBlockScope(state, runBlock(stmt.elseBody, withFreshBlock(state)));
};

const evalLoopRange = (
  stmt: Extract<TslStatement, { readonly kind: "loop" }>,
  env: TslEvalEnv,
): Readonly<{ start: number; end: number }> => {
  let start = 0;
  if (Predicate.isNotUndefined(stmt.start)) {
    start = Math.trunc(componentAt(evalAst(stmt.start, env), X_OFFSET));
  }
  let end = stmt.count;
  if (Predicate.isNotUndefined(stmt.end)) {
    end = Math.trunc(componentAt(evalAst(stmt.end, env), X_OFFSET));
  }
  return { start, end };
};

const loopIterState = (state: BlockEvalState, indexName: string, iter: number): BlockEvalState => ({
  ...withFreshBlock(state, [indexName]),
  env: {
    ...state.env,
    locals: EffRecord.set(state.env.locals ?? {}, indexName, [iter]),
  },
});

const execLoopStmt = (
  stmt: Extract<TslStatement, { readonly kind: "loop" }>,
  state: BlockEvalState,
  runBlock: (stmts: readonly TslStatement[], ctx: BlockEvalState) => BlockEvalState,
): BlockEvalState => {
  const range = evalLoopRange(stmt, state.env);
  let current = state;
  for (let iter = range.start; iter < range.end; iter += STEP) {
    const next = restoreBlockScope(
      current,
      runBlock(stmt.body, loopIterState(current, stmt.indexName, iter)),
    );
    if (Option.isSome(next.returned)) {
      return next;
    }
    current = { ...next, broke: false };
    if (next.broke) {
      return current;
    }
  }
  return current;
};

const execSwitchStmt = (
  stmt: Extract<TslStatement, { readonly kind: "switch" }>,
  state: BlockEvalState,
  runBlock: (stmts: readonly TslStatement[], ctx: BlockEvalState) => BlockEvalState,
): BlockEvalState => {
  const needle = Math.trunc(componentAt(evalAst(stmt.expr, state.env), X_OFFSET));
  for (const branch of stmt.cases) {
    if (branch.match === needle) {
      const done = restoreBlockScope(state, runBlock(branch.body, withFreshBlock(state)));
      return { ...done, broke: false };
    }
  }
  const fallback = restoreBlockScope(state, runBlock(stmt.fallback, withFreshBlock(state)));
  return { ...fallback, broke: false };
};

type ControlEvalStmt = Extract<TslStatement, { readonly kind: "if" | "loop" | "switch" }>;

type SimpleEvalStmt = Exclude<TslStatement, ControlEvalStmt>;

const execControlStmt = (
  stmt: ControlEvalStmt,
  state: BlockEvalState,
  runBlock: (stmts: readonly TslStatement[], ctx: BlockEvalState) => BlockEvalState,
): BlockEvalState => {
  if (stmt.kind === "if") {
    return execIfStmt(stmt, state, runBlock);
  }
  if (stmt.kind === "loop") {
    return execLoopStmt(stmt, state, runBlock);
  }
  return execSwitchStmt(stmt, state, runBlock);
};

const execSimpleStmt = (stmt: SimpleEvalStmt, state: BlockEvalState): BlockEvalState => {
  if (stmt.kind === "let") {
    return execLetStmt(stmt, state);
  }
  if (stmt.kind === "assign") {
    return execAssignStmt(stmt, state);
  }
  if (stmt.kind === "break") {
    return { ...state, broke: true };
  }
  if (stmt.kind === "return") {
    return { ...state, returned: Option.some(evalAst(stmt.value, state.env)) };
  }
  return state;
};

const execStmt = (
  stmt: TslStatement,
  state: BlockEvalState,
  runBlock: (stmts: readonly TslStatement[], ctx: BlockEvalState) => BlockEvalState,
): BlockEvalState => {
  if (stmt.kind === "if" || stmt.kind === "loop" || stmt.kind === "switch") {
    return execControlStmt(stmt, state, runBlock);
  }
  return execSimpleStmt(stmt, state);
};

const execStmtList = (stmts: readonly TslStatement[], state: BlockEvalState): BlockEvalState => {
  let current = state;
  for (const stmt of stmts) {
    const step = execStmt(stmt, current, execStmtList);
    if (Option.isSome(step.returned) || step.broke) {
      return step;
    }
    current = step;
  }
  return current;
};

export const evalProgram = (program: TslProgram, env: TslEvalEnv = {}): readonly number[] => {
  const initial: BlockEvalState = {
    env,
    declared: new Set<string>(),
    declaredVaryings: collectStageIoNames(program.varyings ?? []),
    returned: Option.none(),
    broke: false,
  };
  const result = execStmtList(program.statements, initial);
  if (Option.isSome(result.returned)) {
    return result.returned.value;
  }
  return evalAst(program.output, result.env);
};
