import { NOTHING, WHOLE } from "@effect-three/numbers";
import { Array as EffArray, Predicate } from "effect";

import { attributeNode, exprOf, uniformNode } from "#/tsl/ast.ts";
import type { TslInput } from "#/tsl/coerce.ts";
import { ensureFluent, tslVec3 } from "#/tsl/constructors.ts";
import type { TslExpr } from "#/tsl/fluent/index.ts";
import { tslExpr } from "#/tsl/fluent/index.ts";
import { registerAstResource } from "#/tsl/resource-registry.ts";
import { attachExprDeps } from "#/tsl/scope-state.ts";

import { resolveTextureName } from "./texture-names.ts";

export const tslUv = (channel = NOTHING): TslExpr<"vec2"> => {
  if (channel === NOTHING) {
    return tslExpr(exprOf("vec2", { op: "builtin", type: "vec2", name: "uv" }));
  }
  return tslExpr(attributeNode("vec2", `uv${String(channel)}`));
};

export const isTslTexWrapper = Predicate.compose(
  Predicate.isObject,
  (tex): tex is Readonly<{ textureName: string; value: unknown }> & typeof tex =>
    "textureName" in tex && Predicate.isString(tex["textureName"]) && "value" in tex,
);

/** @hime5 effect-three.tsl.texture-uv.identity-matrix */
const IDENTITY_MATRIX = [WHOLE, NOTHING, NOTHING, NOTHING, WHOLE, NOTHING, NOTHING, NOTHING, WHOLE];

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
    placed = tslTextureMatrix(tex).mul(tslVec3(base, WHOLE)).xy.ast;
  }
  return tslExpr(attachExprDeps(exprOf("vec2", placed), [uv]));
};
