import { NOTHING, NO_ITEMS, STEP, WHOLE } from "@effect-three/numbers";
import { Array as EffArray, Hash, Predicate, Record as EffRecord } from "effect";

import type { TslAst, TslStatement } from "#/tsl/ast.ts";
import { copyAstResource } from "#/tsl/resource-registry.ts";
import { childAstNodes } from "#/tsl/shared-texture.ts";
import { astTypeOf, emitShaderExpr } from "#/tsl/shared.ts";

import { WGSL_DIALECT } from "./wgsl-dialect.ts";

/** @hime5 effect-three.tsl.share-statement.radix */
const NAME_RADIX = 36;

/** @hime5 effect-three.tsl.share-statement.int32-offset */
const INT32_OFFSET = 2_147_483_648;

const isAst = Predicate.compose(Predicate.isObject, (val): val is TslAst & typeof val =>
  Predicate.isString(val["op"]),
);

const isCheapToRepeat = (ast: TslAst): boolean => {
  if (ast.op === "swizzle") {
    return childAstNodes(ast.target).length === NO_ITEMS;
  }
  return childAstNodes(ast).length === NO_ITEMS;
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
  const next = EffRecord.fromEntries(
    EffArray.map(
      ([name, value]: readonly [string, unknown]) => [name, mapField(value, rewrite)] as const,
    )(EffRecord.toEntries<string, unknown>({ ...ast })),
  );
  if (!isAst(next)) {
    return ast;
  }
  return copyAstResource(ast, next);
};

const countUses = (roots: readonly TslAst[]): ReadonlyMap<TslAst, number> => {
  const uses = new Map<TslAst, number>();
  const pending = [...roots];
  for (let ast = pending.pop(); Predicate.isNotUndefined(ast); ast = pending.pop()) {
    const seen = uses.get(ast) ?? NOTHING;
    uses.set(ast, seen + STEP);
    if (seen === NOTHING) {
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
    if (childAstNodes(ast).length === NO_ITEMS) {
      return ast;
    }
    const value = mapChildren(ast, (child) => this.rewrite(child));
    const repeated = (this.#uses.get(ast) ?? NOTHING) > WHOLE;
    if (repeated && !isCheapToRepeat(value) && astTypeOf(value) !== "bool") {
      return this.#bind(value);
    }
    return value;
  }

  public rewrite(ast: TslAst): TslAst {
    return this.#done.getOrInsertComputed(ast, () => this.#build(ast));
  }
}
