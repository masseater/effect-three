import { ONE, ZERO } from "@effect-three/core/numbers";
import { Array as EffArray, Hash, Predicate, Record as EffRecord, pipe } from "effect";

import type { TslAst, TslStatement } from "./ast.ts";
import { copyAstResource } from "./resource-registry.ts";
import { childAstNodes } from "./shared-texture.ts";
import { astTypeOf, emitShaderExpr } from "./shared.ts";
import { WGSL_DIALECT } from "./wgsl-dialect.ts";

/** @hime5 effect-three.tsl.share-statement.radix */
const NAME_RADIX = 36;

/** @hime5 effect-three.tsl.share-statement.int32-offset */
const INT32_OFFSET = 2_147_483_648;

const isAst = (val: unknown): val is TslAst =>
  Predicate.isObject(val) && Predicate.isString(val["op"]);

const isCheapToRepeat = (ast: TslAst): boolean => {
  if (ast.op === "swizzle") {
    return childAstNodes(ast.target).length === ZERO;
  }
  return childAstNodes(ast).length === ZERO;
};

const mapField = (value: unknown, rewrite: (ast: TslAst) => TslAst): unknown => {
  if (isAst(value)) {
    return rewrite(value);
  }
  if (EffArray.isArray(value)) {
    return EffArray.map((item: unknown) => mapField(item, rewrite))(value);
  }
  return value;
};

const mapChildren = (ast: TslAst, rewrite: (child: TslAst) => TslAst): TslAst => {
  const fields: Readonly<Record<string, unknown>> = ast;
  const next: unknown = pipe(
    fields,
    EffRecord.map((value) => mapField(value, rewrite)),
  );
  if (!isAst(next)) {
    return ast;
  }
  copyAstResource(ast, next);
  return next;
};

const countUses = (roots: readonly TslAst[]): ReadonlyMap<TslAst, number> => {
  const uses = new Map<TslAst, number>();
  const pending = [...roots];
  for (let ast = pending.pop(); Predicate.isNotUndefined(ast); ast = pending.pop()) {
    const seen = uses.get(ast) ?? ZERO;
    uses.set(ast, seen + ONE);
    if (seen === ZERO) {
      pending.push(...childAstNodes(ast));
    }
  }
  return uses;
};

const sharedName = (value: TslAst): string => {
  const code = emitShaderExpr(value, WGSL_DIALECT);
  const digest = (Hash.string(code) + INT32_OFFSET).toString(NAME_RADIX);
  return `tsl_s_${digest}_${code.length.toString(NAME_RADIX)}`;
};

/** @hime5 effect-three.tsl.share-statement.local-names */
export interface LocalNames {
  readonly claim: (name: string) => boolean;
  readonly nest: () => LocalNames;
}

export const makeLocalNames = (outer: Iterable<string> = []): LocalNames => {
  const names = new Set(outer);
  return {
    claim: (name): boolean => {
      const isNew = !names.has(name);
      names.add(name);
      return isNew;
    },
    nest: () => makeLocalNames(names),
  };
};

export class StatementSharer {
  readonly #uses: ReadonlyMap<TslAst, number>;
  readonly #names: LocalNames;
  readonly #done = new Map<TslAst, TslAst>();
  readonly #lines: TslStatement[] = [];

  public constructor(roots: readonly TslAst[], names: LocalNames) {
    this.#uses = countUses(roots);
    this.#names = names;
  }

  public get lines(): readonly TslStatement[] {
    return this.#lines;
  }

  #bind(value: TslAst): TslAst {
    const name = sharedName(value);
    if (this.#names.claim(name)) {
      this.#lines.push({ kind: "let", name, value });
    } else {
      this.#lines.push({ kind: "assign", target: name, value });
    }
    return { op: "var", type: astTypeOf(value), name };
  }

  #build(ast: TslAst): TslAst {
    if (childAstNodes(ast).length === ZERO) {
      return ast;
    }
    const value = mapChildren(ast, (child) => this.rewrite(child));
    const repeated = (this.#uses.get(ast) ?? ZERO) > ONE;
    if (repeated && !isCheapToRepeat(value) && astTypeOf(value) !== "bool") {
      return this.#bind(value);
    }
    return value;
  }

  public rewrite(ast: TslAst): TslAst {
    return this.#done.getOrInsertComputed(ast, () => this.#build(ast));
  }
}
