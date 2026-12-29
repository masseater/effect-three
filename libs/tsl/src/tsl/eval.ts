import { ONE, ZERO } from "@effect-three/core/numbers";
import { Option, Predicate, Record as EffRecord } from "effect";

import type { TslAst, TslProgram, TslStatement } from "./ast.ts";
import { componentAt, evalBinary, evalSwizzle, evalTernary, evalUnary } from "./eval-ops.ts";
import { astTypeOf, collectStageIoNames } from "./shared.ts";

/** @hime5 effect-three.tsl.eval.env */
export interface TslEvalEnv {
  readonly uniforms?: Readonly<Record<string, readonly number[]>>;
  readonly attributes?: Readonly<Record<string, readonly number[]>>;
  readonly varyings?: Readonly<Record<string, readonly number[]>>;
  readonly locals?: Readonly<Record<string, readonly number[]>>;
}

/** @hime5 effect-three.tsl.eval.block-state */
interface BlockEvalState {
  readonly env: TslEvalEnv;
  readonly declared: ReadonlySet<string>;
  readonly declaredVaryings: ReadonlySet<string>;
  readonly returned: Option.Option<readonly number[]>;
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
): readonly number[] => Option.getOrElse(lookupOptional(table, name), () => [ZERO]);

const lookupVar = (env: TslEvalEnv, name: string): readonly number[] => {
  for (const table of [env.locals, env.attributes, env.varyings, env.uniforms]) {
    const hit = lookupOptional(table, name);
    if (Option.isSome(hit)) {
      return hit.value;
    }
  }
  return [ZERO];
};

const evalSelectAst = (
  ast: Extract<TslAst, { readonly op: "select" }>,
  env: TslEvalEnv,
  evaluate: (node: TslAst, ctx: TslEvalEnv) => readonly number[],
): readonly number[] => {
  if (componentAt(evaluate(ast.cond, env), ZERO) !== ZERO) {
    return evaluate(ast.whenTrue, env);
  }
  return evaluate(ast.whenFalse, env);
};

const evalConstruct = (
  parts: readonly TslAst[],
  env: TslEvalEnv,
  evaluate: (node: TslAst, ctx: TslEvalEnv) => readonly number[],
): readonly number[] => {
  const out: number[] = [];
  for (const part of parts) {
    out.push(...evaluate(part, env));
  }
  return out;
};

type TslEvalCompoundAst = Extract<
  TslAst,
  { readonly op: "binary" | "unary" | "ternary" | "select" | "swizzle" | "construct" }
>;

const evalCompoundAst = (
  ast: TslEvalCompoundAst,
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
    case "swizzle": {
      return evalSwizzle(evaluate(ast.target, env), ast.mask);
    }
    case "construct": {
      return evalConstruct(ast.parts, env, evaluate);
    }
    default: {
      return [ZERO];
    }
  }
};

export const evalAst = (ast: TslAst, env: TslEvalEnv = {}): readonly number[] => {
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
    case "storage":
    case "texture":
    case "call": {
      return [ZERO];
    }
    case "binary":
    case "unary":
    case "ternary":
    case "select":
    case "swizzle":
    case "construct": {
      return evalCompoundAst(ast, env, evalAst);
    }
    default: {
      return [ZERO];
    }
  }
};

const addDeclared = (names: ReadonlySet<string>, next: string): ReadonlySet<string> =>
  new Set([...names, next]);

const withFreshBlock = (
  state: BlockEvalState,
  extraDeclared: readonly string[] = [],
): BlockEvalState => ({
  ...state,
  declared: new Set(extraDeclared),
  returned: Option.none(),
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
  if (componentAt(evalAst(stmt.cond, state.env), ZERO) !== ZERO) {
    return restoreBlockScope(state, runBlock(stmt.thenBody, withFreshBlock(state)));
  }
  return restoreBlockScope(state, runBlock(stmt.elseBody, withFreshBlock(state)));
};

const execLoopStmt = (
  stmt: Extract<TslStatement, { readonly kind: "loop" }>,
  state: BlockEvalState,
  runBlock: (stmts: readonly TslStatement[], ctx: BlockEvalState) => BlockEvalState,
): BlockEvalState => {
  let current = state;
  for (let iter = ZERO; iter < stmt.count; iter += ONE) {
    const iterState: BlockEvalState = {
      ...withFreshBlock(current, [stmt.indexName]),
      env: {
        ...current.env,
        locals: EffRecord.set(current.env.locals ?? {}, stmt.indexName, [iter]),
      },
    };
    const next = restoreBlockScope(current, runBlock(stmt.body, iterState));
    if (Option.isSome(next.returned)) {
      return next;
    }
    current = next;
  }
  return current;
};

const execSwitchStmt = (
  stmt: Extract<TslStatement, { readonly kind: "switch" }>,
  state: BlockEvalState,
  runBlock: (stmts: readonly TslStatement[], ctx: BlockEvalState) => BlockEvalState,
): BlockEvalState => {
  const needle = Math.trunc(componentAt(evalAst(stmt.expr, state.env), ZERO));
  for (const branch of stmt.cases) {
    if (branch.match === needle) {
      return restoreBlockScope(state, runBlock(branch.body, withFreshBlock(state)));
    }
  }
  return restoreBlockScope(state, runBlock(stmt.fallback, withFreshBlock(state)));
};

const execStmt = (
  stmt: TslStatement,
  state: BlockEvalState,
  runBlock: (stmts: readonly TslStatement[], ctx: BlockEvalState) => BlockEvalState,
): BlockEvalState => {
  switch (stmt.kind) {
    case "let": {
      return execLetStmt(stmt, state);
    }
    case "assign": {
      return execAssignStmt(stmt, state);
    }
    case "if": {
      return execIfStmt(stmt, state, runBlock);
    }
    case "loop": {
      return execLoopStmt(stmt, state, runBlock);
    }
    case "switch": {
      return execSwitchStmt(stmt, state, runBlock);
    }
    case "return": {
      return { ...state, returned: Option.some(evalAst(stmt.value, state.env)) };
    }
    case "atomic-add":
    case "barrier": {
      return state;
    }
    default: {
      return state;
    }
  }
};

const execStmtList = (stmts: readonly TslStatement[], state: BlockEvalState): BlockEvalState => {
  let current = state;
  for (const stmt of stmts) {
    const step = execStmt(stmt, current, execStmtList);
    if (Option.isSome(step.returned)) {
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
  };
  const result = execStmtList(program.statements, initial);
  if (Option.isSome(result.returned)) {
    return result.returned.value;
  }
  return evalAst(program.output, result.env);
};
