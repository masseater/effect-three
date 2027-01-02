import { X_OFFSET, Y_OFFSET } from "@effect-three/numbers";
import { Option } from "effect";

import type { TslAst, TslFnDef, TslProgram, TslStatement } from "#/tsl/ast.ts";
import { copyAstResource } from "#/tsl/resource-registry.ts";

import { StatementSharer, makeLocalNames } from "./share-statement.ts";
import type { LocalNames } from "./share-statement.ts";

/** @hime5 effect-three.tsl.share.expr-block */
export interface TslExprBlock {
  readonly statements: readonly TslStatement[];
  readonly output: TslAst;
}

/** @hime5 effect-three.tsl.share.block-cache */
const BLOCK_CACHE = new WeakMap<TslAst, readonly [readonly TslStatement[], TslExprBlock]>();

class BlockSharer {
  readonly #names: LocalNames;

  public constructor(names: LocalNames) {
    this.#names = names;
  }

  #nested(stmts: readonly TslStatement[]): readonly TslStatement[] {
    return new BlockSharer(this.#names.nest()).statements(stmts);
  }

  public value(value: TslAst): readonly [readonly TslStatement[], TslAst] {
    const sharer = new StatementSharer([value], this.#names);
    const next = sharer.rewrite(value);
    return [sharer.lines, next];
  }

  #store(stmt: Extract<TslStatement, { readonly kind: "texture-store" }>): readonly TslStatement[] {
    const sharer = new StatementSharer([stmt.coord, stmt.value], this.#names);
    const coord = sharer.rewrite(stmt.coord);
    const value = sharer.rewrite(stmt.value);
    return [...sharer.lines, copyAstResource(stmt, { ...stmt, coord, value })];
  }

  #switch(stmt: Extract<TslStatement, { readonly kind: "switch" }>): readonly TslStatement[] {
    const [lines, expr] = this.value(stmt.expr);
    const cases: Readonly<{ match: number; body: readonly TslStatement[] }>[] = [];
    for (const { match, body } of stmt.cases) {
      cases.push({ match, body: this.#nested(body) });
    }
    return [...lines, { kind: "switch", expr, cases, fallback: this.#nested(stmt.fallback) }];
  }

  #control(
    stmt: Extract<TslStatement, { readonly kind: "if" | "loop" | "switch" }>,
  ): readonly TslStatement[] {
    if (stmt.kind === "loop") {
      return [{ ...stmt, body: this.#nested(stmt.body) }];
    }
    if (stmt.kind === "switch") {
      return this.#switch(stmt);
    }
    const [lines, cond] = this.value(stmt.cond);
    const thenBody = this.#nested(stmt.thenBody);
    const elseBody = this.#nested(stmt.elseBody);
    return [...lines, { kind: "if", cond, thenBody, elseBody }];
  }

  #statement(stmt: TslStatement): readonly TslStatement[] {
    if (stmt.kind === "if" || stmt.kind === "loop" || stmt.kind === "switch") {
      return this.#control(stmt);
    }
    if (stmt.kind === "texture-store") {
      return this.#store(stmt);
    }
    if (stmt.kind === "let" || stmt.kind === "assign" || stmt.kind === "return") {
      const [lines, value] = this.value(stmt.value);
      return [...lines, { ...stmt, value }];
    }
    return [stmt];
  }

  public statements(stmts: readonly TslStatement[]): readonly TslStatement[] {
    const out: TslStatement[] = [];
    for (const stmt of stmts) {
      out.push(...this.#statement(stmt));
    }
    return out;
  }
}

const buildSharedBlock = (block: TslExprBlock): TslExprBlock => {
  const sharer = new BlockSharer(makeLocalNames());
  const statements = sharer.statements(block.statements);
  const [lines, output] = sharer.value(block.output);
  return { statements: [...statements, ...lines], output };
};

const isSameBlock = (left: readonly TslStatement[], right: readonly TslStatement[]): boolean => {
  for (const [index, stmt] of left.entries()) {
    if (stmt !== right[index]) {
      return false;
    }
  }
  return left.length === right.length;
};

export const shareRepeatedExprs = (block: TslExprBlock): TslExprBlock => {
  const cached = Option.fromUndefinedOr(BLOCK_CACHE.get(block.output));
  if (Option.isSome(cached) && isSameBlock(cached.value[X_OFFSET], block.statements)) {
    return cached.value[Y_OFFSET];
  }
  const shared = buildSharedBlock(block);
  BLOCK_CACHE.set(block.output, [block.statements, shared]);
  return shared;
};

const shareHelpers = (helpers: readonly TslFnDef[]): readonly TslFnDef[] => {
  const out: TslFnDef[] = [];
  for (const helper of helpers) {
    const body = new BlockSharer(makeLocalNames()).statements(helper.body);
    out.push({ ...helper, body });
  }
  return out;
};

export const shareProgramExprs = (program: TslProgram): TslProgram => ({
  ...program,
  ...shareRepeatedExprs(program),
  helpers: shareHelpers(program.helpers),
});
