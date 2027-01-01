import { ONE, ZERO } from "@effect-three/core/numbers";
import { Array as EffArray, Predicate } from "effect";

import { attributeNode, exprOf, uniformNode } from "./ast.ts";
import type { TslInput } from "./coerce.ts";
import { ensureFluent, tslVec3 } from "./constructors.ts";
import type { TslExpr } from "./fluent-types.ts";
import { tslExpr } from "./fluent.ts";
import { registerAstResource, resolveTextureName } from "./resource-registry.ts";
import { attachExprDeps } from "./scope-state.ts";

export const tslUv = (channel = ZERO): TslExpr<"vec2"> => {
  if (channel === ZERO) {
    return tslExpr(exprOf("vec2", { op: "builtin", type: "vec2", name: "uv" }));
  }
  return tslExpr(attributeNode("vec2", `uv${String(channel)}`));
};

export const isTslTexWrapper = (
  tex: unknown,
): tex is Readonly<{ textureName: string; value: unknown }> =>
  Predicate.isObject(tex) &&
  "textureName" in tex &&
  Predicate.isString(tex["textureName"]) &&
  "value" in tex;

/** @hime5 effect-three.tsl.texture-uv.identity-matrix */
const IDENTITY_MATRIX = [ONE, ZERO, ZERO, ZERO, ONE, ZERO, ZERO, ZERO, ONE];

const textureOwner = (tex: unknown): unknown => {
  if (isTslTexWrapper(tex)) {
    return tex.value;
  }
  return tex;
};

const readUvMatrix = (tex: unknown): unknown => {
  const owner = textureOwner(tex);
  if (Predicate.isObject(owner) && "uvMatrix" in owner) {
    return owner["uvMatrix"];
  }
  return IDENTITY_MATRIX;
};

const canMoveUv = (tex: unknown): boolean => {
  const owner = textureOwner(tex);
  return Predicate.isObject(owner) && "updateMatrix" in owner;
};

const isIdentityMatrix = (matrix: unknown): boolean =>
  EffArray.isArray(matrix) &&
  EffArray.every((value: unknown, index) => value === IDENTITY_MATRIX[index])(matrix);

export const tslTextureMatrix = (tex: unknown): TslExpr<"mat3"> => {
  const name = `${resolveTextureName(tex, "t_tex")}_uvMatrix`;
  const base = tslExpr(uniformNode("mat3", name));
  registerAstResource(base.ast, {
    kind: "uniform",
    name,
    type: "mat3",
    readValue: (): unknown => readUvMatrix(tex),
  });
  return base;
};

const channelUv = (tex: unknown): TslExpr<"vec2"> => {
  const owner = textureOwner(tex);
  if (Predicate.isObject(owner) && "channel" in owner && Predicate.isNumber(owner["channel"])) {
    return tslUv(owner["channel"]);
  }
  return tslUv();
};

export const tslTextureUv = (tex: unknown, uv: TslInput = channelUv(tex)): TslExpr<"vec2"> => {
  const base = ensureFluent(uv, "vec2");
  let placed = base.ast;
  if (canMoveUv(tex) || !isIdentityMatrix(readUvMatrix(tex))) {
    placed = tslTextureMatrix(tex).mul(tslVec3(base, ONE)).xy.ast;
  }
  return tslExpr(attachExprDeps(exprOf("vec2", placed), [uv]));
};
