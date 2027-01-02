import { NO_ITEMS } from "@effect-three/numbers";
import { Array as EffArray, Option, Predicate } from "effect";

import { activeScope, freshName, hasActiveScope } from "./active-scope.ts";
import { exprOf } from "./ast.ts";
import type { Expr, TslAst, TslStatement } from "./ast.ts";
import type { TslObjectUpdateCallback } from "./build-types.ts";
import { builtinTargetName } from "./builtin-target.ts";
import type { TslTypeTag } from "./contract.ts";

export { defaultBuildContext } from "./build-types.ts";
export { freshName, hasActiveScope, runCapturedBlock, runLabelledBlock } from "./active-scope.ts";
export type { TslBuildContext, TslObjectUpdateCallback } from "./build-types.ts";

export const recordStatements = (stmts: readonly TslStatement[]): void => {
  for (const { frame, root } of Option.toArray(activeScope())) {
    for (const stmt of stmts) {
      root.seenStmts.add(stmt);
      frame.statements.push(stmt);
    }
  }
};

export const recordStatement = (stmt: TslStatement): void => {
  recordStatements([stmt]);
};

export const recordObjectUpdates = (handlers: readonly TslObjectUpdateCallback[]): void => {
  for (const { frame, root } of Option.toArray(activeScope())) {
    for (const handler of handlers) {
      if (!root.seenUpdates.has(handler)) {
        root.seenUpdates.add(handler);
        frame.onObjectUpdates.push(handler);
      }
    }
  }
};

export const recordOnObjectUpdate = (onUpdate: TslObjectUpdateCallback): void => {
  recordObjectUpdates([onUpdate]);
};

const hoistStmtsToRoot = (stmts: readonly TslStatement[]): void => {
  for (const { root } of Option.toArray(activeScope())) {
    for (const stmt of stmts) {
      if (!root.seenStmts.has(stmt)) {
        root.seenStmts.add(stmt);
        root.hoisted.push(stmt);
      }
    }
  }
};

const hoistUpdatesToRoot = (handlers: readonly TslObjectUpdateCallback[]): void => {
  for (const { root } of Option.toArray(activeScope())) {
    for (const handler of handlers) {
      if (!root.seenUpdates.has(handler)) {
        root.seenUpdates.add(handler);
        root.onObjectUpdates.push(handler);
      }
    }
  }
};

const isStatementItem = Predicate.compose(
  Predicate.isObject,
  (val): val is TslStatement & typeof val => "kind" in val && Predicate.isString(val["kind"]),
);

const isUpdateHandler = Predicate.compose(
  Predicate.isFunction,
  (val): val is TslObjectUpdateCallback => Predicate.isFunction(val),
);

const extractStatements = (raw: unknown): readonly TslStatement[] => {
  if (!EffArray.isArray(raw)) {
    return [];
  }
  const out: TslStatement[] = [];
  for (const item of raw) {
    if (isStatementItem(item)) {
      out.push(item);
    }
  }
  return out;
};

const extractHandlers = (raw: unknown): readonly TslObjectUpdateCallback[] => {
  if (!EffArray.isArray(raw)) {
    return [];
  }
  const out: TslObjectUpdateCallback[] = [];
  for (const item of raw) {
    if (isUpdateHandler(item)) {
      out.push(item);
    }
  }
  return out;
};

export const hoistExprDependencies = (candidate: unknown): void => {
  if (!hasActiveScope() || !Predicate.isObject(candidate)) {
    return;
  }
  if ("statements" in candidate) {
    hoistStmtsToRoot(extractStatements(candidate["statements"]));
  }
  if ("onObjectUpdates" in candidate) {
    hoistUpdatesToRoot(extractHandlers(candidate["onObjectUpdates"]));
  }
};

/** @hime5 effect-three.tsl.scope-state.expr-deps */
export interface TslExprDeps {
  readonly statements?: readonly TslStatement[];
  readonly onObjectUpdates?: readonly TslObjectUpdateCallback[];
}

const packExprDeps = (
  stmts: readonly TslStatement[],
  updates: readonly TslObjectUpdateCallback[],
): TslExprDeps => {
  if (stmts.length > NO_ITEMS && updates.length > NO_ITEMS) {
    return { statements: stmts, onObjectUpdates: updates };
  }
  if (stmts.length > NO_ITEMS) {
    return { statements: stmts };
  }
  if (updates.length > NO_ITEMS) {
    return { onObjectUpdates: updates };
  }
  return {};
};

const collectUniqueStmts = (inputs: readonly unknown[]): readonly TslStatement[] => {
  const stmts: TslStatement[] = [];
  const seen = new Set<TslStatement>();
  for (const input of inputs) {
    if (Predicate.isObject(input) && "statements" in input) {
      for (const stmt of extractStatements(input["statements"])) {
        if (!seen.has(stmt)) {
          seen.add(stmt);
          stmts.push(stmt);
        }
      }
    }
  }
  return stmts;
};

const collectUniqueUpdates = (inputs: readonly unknown[]): readonly TslObjectUpdateCallback[] => {
  const updates: TslObjectUpdateCallback[] = [];
  const seen = new Set<TslObjectUpdateCallback>();
  for (const input of inputs) {
    if (Predicate.isObject(input) && "onObjectUpdates" in input) {
      for (const fn of extractHandlers(input["onObjectUpdates"])) {
        if (!seen.has(fn)) {
          seen.add(fn);
          updates.push(fn);
        }
      }
    }
  }
  return updates;
};

export const extractExprDeps = (candidate: unknown): TslExprDeps => {
  if (!Predicate.isObject(candidate)) {
    return {};
  }
  let stmts: readonly TslStatement[] = [];
  if ("statements" in candidate) {
    stmts = extractStatements(candidate["statements"]);
  }
  let updates: readonly TslObjectUpdateCallback[] = [];
  if ("onObjectUpdates" in candidate) {
    updates = extractHandlers(candidate["onObjectUpdates"]);
  }
  return packExprDeps(stmts, updates);
};

export const mergeExprDeps = (inputs: readonly unknown[]): TslExprDeps => {
  if (hasActiveScope()) {
    return {};
  }
  return packExprDeps(collectUniqueStmts(inputs), collectUniqueUpdates(inputs));
};

export const attachExprDeps = <TTag extends TslTypeTag>(
  expr: Expr<TTag>,
  inputs: readonly unknown[],
): Expr<TTag> => {
  const deps = mergeExprDeps(inputs);
  if (Predicate.isUndefined(deps.statements) && Predicate.isUndefined(deps.onObjectUpdates)) {
    return expr;
  }
  return { ...expr, ...deps };
};

export const retagExpr = <TTag extends TslTypeTag>(tag: TTag, expr: Expr<TslTypeTag>): Expr<TTag> =>
  attachExprDeps(exprOf(tag, expr.ast), [expr]);

export const recordVarBinding = (ast: TslAst, tag: TslTypeTag, explicitName?: string): TslAst => {
  if (!hasActiveScope()) {
    return ast;
  }
  let name = freshName("tsl_v");
  if (Predicate.isNotUndefined(explicitName) && explicitName !== "") {
    name = explicitName;
  }
  recordStatement({ kind: "let", name, value: ast });
  return { op: "var", type: tag, name };
};

const assignmentTargetName = (targetAst: TslAst): string => {
  if (targetAst.op === "var" || targetAst.op === "varying" || targetAst.op === "attribute") {
    return targetAst.name;
  }
  if (targetAst.op === "builtin") {
    return builtinTargetName(targetAst.name, targetAst.key);
  }
  return "";
};

export const recordAssignment = (targetAst: TslAst, valueAst: TslAst): void => {
  const name = assignmentTargetName(targetAst);
  if (name === "") {
    return;
  }
  recordStatement({ kind: "assign", target: name, value: valueAst });
};

/** @hime5 effect-three.tsl.scope-state.if-slot */
export interface IfBranchSlot {
  readonly attachElse: (elseBody: readonly TslStatement[]) => void;
}

const replaceIfElse = (
  stmt: Extract<TslStatement, { readonly kind: "if" }>,
  elseBody: readonly TslStatement[],
): Extract<TslStatement, { readonly kind: "if" }> => ({
  kind: "if",
  cond: stmt.cond,
  thenBody: stmt.thenBody,
  elseBody,
});

export const recordIfBranch = (
  cond: TslAst,
  thenBody: readonly TslStatement[],
): Readonly<{ stmt: Extract<TslStatement, { readonly kind: "if" }>; slot: IfBranchSlot }> => {
  const stmt: Extract<TslStatement, { readonly kind: "if" }> = {
    kind: "if",
    cond,
    thenBody,
    elseBody: [],
  };
  const attachers: ((elseBody: readonly TslStatement[]) => void)[] = [];
  for (const { frame } of Option.toArray(activeScope())) {
    const slotIdx = frame.statements.length;
    frame.statements.push(stmt);
    attachers.push((elseBody) => {
      const existing = frame.statements[slotIdx];
      if (Predicate.isNotUndefined(existing) && existing.kind === "if") {
        frame.statements[slotIdx] = replaceIfElse(existing, elseBody);
      }
    });
  }
  const attachElse = (elseBody: readonly TslStatement[]): void => {
    for (const attach of attachers) {
      attach(elseBody);
    }
  };
  return { stmt, slot: { attachElse } };
};
