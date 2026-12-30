import { ONE, ZERO } from "@effect-three/core/numbers";
import { Array as EffArray, Predicate } from "effect";

import type { TslStage, TslTypeTag } from "#/types.ts";

import { exprOf } from "./ast.ts";
import type { Expr, TslAst, TslBinding, TslProgram, TslStatement } from "./ast.ts";
import { computeKernel } from "./ops.ts";
import { builtinTargetName } from "./shared-texture.ts";

/** @hime5 effect-three.tsl.coerce.render-group */
export interface TslRenderGroup {
  readonly kind: "render-group";
  readonly name: string;
}

/** @hime5 effect-three.tsl.coerce.object-update-event */
interface TslObjectUpdateEvent {
  readonly object: unknown;
  readonly frameId: number;
}

/** @hime5 effect-three.tsl.coerce.object-update-callback */
export type TslObjectUpdateCallback = (event: TslObjectUpdateEvent) => void;

/** @hime5 effect-three.tsl.coerce.coord-system */
type TslCoordinateSystem = "webgpu" | "webgl2";

/** @hime5 effect-three.tsl.coerce.build-context */
export interface TslBuildContext {
  readonly coordinateSystem: TslCoordinateSystem;
  readonly stage: TslStage;
  readonly renderer: Readonly<{ readonly coordinateSystem: TslCoordinateSystem }>;
}

/** @hime5 effect-three.tsl.coerce.compute-node */
export interface TslComputeNode {
  readonly kind: "compute";
  readonly statements: readonly TslStatement[];
  readonly workgroupSize: readonly [number, number, number];
  readonly onObjectUpdates: readonly TslObjectUpdateCallback[];
  dispatchSize: [number, number, number];
  disposed: boolean;
  readonly toProgram: (bindings?: readonly TslBinding[]) => TslProgram;
  readonly dispose: () => void;
}

export const defaultBuildContext = (
  coordinateSystem: TslCoordinateSystem = "webgpu",
  stage: TslStage = "fragment",
): TslBuildContext => ({
  coordinateSystem,
  stage,
  renderer: { coordinateSystem },
});

/** @hime5 effect-three.tsl.scope-state.frame */
interface MutableScopeFrame {
  readonly hoisted: TslStatement[];
  readonly statements: TslStatement[];
  readonly onObjectUpdates: TslObjectUpdateCallback[];
  readonly seenStmts: Set<TslStatement>;
  readonly seenUpdates: Set<TslObjectUpdateCallback>;
}

/** @hime5 effect-three.tsl.scope-state.stack */
const SCOPE_STACK: MutableScopeFrame[] = [];

/** @hime5 effect-three.tsl.scope-state.counters */
const COUNTERS = { localVar: ZERO, globalId: ZERO };

const currentFrame = (): MutableScopeFrame | undefined => SCOPE_STACK[SCOPE_STACK.length - ONE];

const rootFrame = (): MutableScopeFrame | undefined => SCOPE_STACK[ZERO];

export const hasActiveScope = (): boolean => SCOPE_STACK.length > ZERO;

export const pushScopeFrame = (): void => {
  SCOPE_STACK.push({
    hoisted: [],
    statements: [],
    onObjectUpdates: [],
    seenStmts: new Set<TslStatement>(),
    seenUpdates: new Set<TslObjectUpdateCallback>(),
  });
};

export const popScopeFrame = (): Readonly<{
  statements: readonly TslStatement[];
  onObjectUpdates: readonly TslObjectUpdateCallback[];
}> => {
  const frame = SCOPE_STACK.pop();
  if (Predicate.isUndefined(frame)) {
    return { statements: [], onObjectUpdates: [] };
  }
  return {
    statements: [...frame.hoisted, ...frame.statements],
    onObjectUpdates: [...frame.onObjectUpdates],
  };
};

export const nextLocalName = (prefix = "tsl_v"): string => {
  const idx = COUNTERS.localVar;
  COUNTERS.localVar += ONE;
  return `${prefix}_${idx}`;
};

export const nextGlobalName = (prefix: string): string => {
  const idx = COUNTERS.globalId;
  COUNTERS.globalId += ONE;
  return `${prefix}_${idx}`;
};

export const recordStatement = (stmt: TslStatement): void => {
  const frame = currentFrame();
  if (Predicate.isNotUndefined(frame)) {
    frame.statements.push(stmt);
    const root = rootFrame();
    if (Predicate.isNotUndefined(root)) {
      root.seenStmts.add(stmt);
    }
  }
};

export const recordStatements = (stmts: readonly TslStatement[]): void => {
  const frame = currentFrame();
  const root = rootFrame();
  if (Predicate.isUndefined(frame) || Predicate.isUndefined(root)) {
    return;
  }
  for (const stmt of stmts) {
    if (!root.seenStmts.has(stmt)) {
      root.seenStmts.add(stmt);
      frame.statements.push(stmt);
    }
  }
};

export const recordOnObjectUpdate = (onUpdate: TslObjectUpdateCallback): void => {
  const frame = currentFrame();
  const root = rootFrame();
  if (Predicate.isUndefined(frame) || Predicate.isUndefined(root)) {
    return;
  }
  if (!root.seenUpdates.has(onUpdate)) {
    root.seenUpdates.add(onUpdate);
    frame.onObjectUpdates.push(onUpdate);
  }
};

export const recordObjectUpdates = (handlers: readonly TslObjectUpdateCallback[]): void => {
  for (const handler of handlers) {
    recordOnObjectUpdate(handler);
  }
};

const hoistStmtsToRoot = (stmts: readonly TslStatement[]): void => {
  const root = rootFrame();
  if (Predicate.isUndefined(root)) {
    return;
  }
  for (const stmt of stmts) {
    if (!root.seenStmts.has(stmt)) {
      root.seenStmts.add(stmt);
      root.hoisted.push(stmt);
    }
  }
};

const hoistUpdatesToRoot = (handlers: readonly TslObjectUpdateCallback[]): void => {
  const root = rootFrame();
  if (Predicate.isUndefined(root)) {
    return;
  }
  for (const handler of handlers) {
    if (!root.seenUpdates.has(handler)) {
      root.seenUpdates.add(handler);
      root.onObjectUpdates.push(handler);
    }
  }
};

const isStatementItem = (val: unknown): val is TslStatement =>
  Predicate.isObject(val) && "kind" in val && Predicate.isString(val["kind"]);

const isUpdateHandler = (val: unknown): val is TslObjectUpdateCallback => Predicate.isFunction(val);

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
  if (stmts.length > ZERO && updates.length > ZERO) {
    return { statements: stmts, onObjectUpdates: updates };
  }
  if (stmts.length > ZERO) {
    return { statements: stmts };
  }
  if (updates.length > ZERO) {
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
  let name = nextLocalName("tsl_v");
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

const ignoreElse = (elseBody: readonly TslStatement[]): void => {
  if (elseBody.length < ZERO) {
    COUNTERS.localVar += ZERO;
  }
};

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
  const frame = currentFrame();
  if (Predicate.isUndefined(frame)) {
    return { stmt, slot: { attachElse: ignoreElse } };
  }
  const slotIdx = frame.statements.length;
  frame.statements.push(stmt);
  const attachElse = (elseBody: readonly TslStatement[]): void => {
    const existing = frame.statements[slotIdx];
    if (Predicate.isNotUndefined(existing) && existing.kind === "if") {
      frame.statements[slotIdx] = replaceIfElse(existing, elseBody);
    }
  };
  return { stmt, slot: { attachElse } };
};

export const makeComputeNode = (
  statements: readonly TslStatement[],
  dispatchSize: readonly [number, number, number],
  options: Readonly<{
    workgroupSize?: readonly [number, number, number];
    onObjectUpdates?: readonly TslObjectUpdateCallback[];
  }> = {},
): TslComputeNode => {
  const workgroupSize: readonly [number, number, number] = options.workgroupSize ?? [ONE, ONE, ONE];
  const onObjectUpdates = options.onObjectUpdates ?? [];
  const [dx, dy, dz] = dispatchSize;
  const node: TslComputeNode = {
    kind: "compute",
    statements,
    workgroupSize,
    onObjectUpdates,
    dispatchSize: [dx, dy, dz],
    disposed: false,
    toProgram: (bindings: readonly TslBinding[] = []): TslProgram =>
      computeKernel("main", { bindings, statements, workgroupSize }),
    dispose: (): void => {
      node.disposed = true;
    },
  };
  return node;
};
