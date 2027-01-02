import { NO_ITEMS } from "@effect-three/numbers";
import { Predicate } from "effect";

import type { TslAst, TslStatement } from "#/tsl/ast.ts";
import type { TslIntScalarTag } from "#/tsl/contract.ts";

export const emitShaderBlockLines = (
  stmts: readonly TslStatement[],
  renderStmt: (stmt: TslStatement) => readonly string[],
): readonly string[] => {
  const out: string[] = [];
  for (const stmt of stmts) {
    out.push(...renderStmt(stmt));
  }
  return out;
};

export const emitShaderIfLines = (
  stmt: Extract<TslStatement, { readonly kind: "if" }>,
  condCode: string,
  renderStmt: (node: TslStatement) => readonly string[],
): readonly string[] => {
  const inner = emitShaderBlockLines(stmt.thenBody, renderStmt);
  const alt = emitShaderBlockLines(stmt.elseBody, renderStmt);
  if (alt.length === NO_ITEMS) {
    return [`if (${condCode}) {`, ...inner, "}"];
  }
  return [`if (${condCode}) {`, ...inner, "} else {", ...alt, "}"];
};

const isUintAst = (node?: TslAst): boolean =>
  Predicate.isNotUndefined(node) && "type" in node && node.type === "uint";

const resolveLoopIndexType = (
  stmt: Extract<TslStatement, { readonly kind: "loop" }>,
): TslIntScalarTag => {
  if (isUintAst(stmt.start)) {
    return "uint";
  }
  if (Predicate.isUndefined(stmt.start) && isUintAst(stmt.end)) {
    return "uint";
  }
  return "int";
};

const pickBoundCode = (
  node: TslAst | undefined,
  fallback: string,
  render: (item: TslAst) => string,
): string => {
  if (Predicate.isNotUndefined(node)) {
    return render(node);
  }
  return fallback;
};

export const resolveLoopBounds = (
  stmt: Extract<TslStatement, { readonly kind: "loop" }>,
  intSuffix: string,
  render: (node: TslAst) => string,
): Readonly<{ idxType: TslIntScalarTag; startCode: string; endCode: string; suffix: string }> => {
  const idxType = resolveLoopIndexType(stmt);
  let suffix = intSuffix;
  if (idxType === "uint") {
    suffix = "u";
  }
  return {
    idxType,
    startCode: pickBoundCode(stmt.start, `0${suffix}`, render),
    endCode: pickBoundCode(stmt.end, `${stmt.count}${suffix}`, render),
    suffix,
  };
};
