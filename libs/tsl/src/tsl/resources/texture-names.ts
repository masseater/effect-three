import { Predicate } from "effect";

import { freshName } from "#/tsl/active-scope.ts";

import { sanitizeShaderIdent } from "./shader-ident.ts";

export { freshName } from "#/tsl/active-scope.ts";

/** @hime5 effect-three.tsl.resources.tex-obj-names */
const TEX_OBJ_NAME_MAP = new WeakMap<object, string>();

/** @hime5 effect-three.tsl.resources.generic-tex-ids */
const GENERIC_TEX_IDS: ReadonlySet<string> = new Set([
  "2d-texture",
  "3d-texture",
  "array-texture",
  "canvas-texture",
  "cube-texture",
  "data-array-texture",
  "data-texture",
  "depth-texture",
  "storage-texture",
  "video-texture",
]);

const readNonGenericTexId = (tex: Readonly<Record<string, unknown>>, prefix: string): string => {
  if (
    "id" in tex &&
    Predicate.isString(tex["id"]) &&
    tex["id"] !== "" &&
    !GENERIC_TEX_IDS.has(tex["id"])
  ) {
    const clean = sanitizeShaderIdent(tex["id"]);
    if (clean !== "") {
      return `${prefix}_${clean}`;
    }
  }
  return "";
};

const computeObjectTexName = (tex: Readonly<Record<string, unknown>>, prefix: string): string => {
  if ("name" in tex && Predicate.isString(tex["name"]) && tex["name"] !== "") {
    const cleanName = sanitizeShaderIdent(tex["name"]);
    if (cleanName !== "") {
      return cleanName;
    }
  }
  const byId = readNonGenericTexId(tex, prefix);
  if (byId !== "") {
    return byId;
  }
  return freshName(prefix);
};

const resolveObjectTexName = (tex: Readonly<Record<string, unknown>>, prefix: string): string => {
  if ("textureName" in tex && Predicate.isString(tex["textureName"]) && tex["textureName"] !== "") {
    return tex["textureName"];
  }
  return TEX_OBJ_NAME_MAP.getOrInsertComputed(tex, () => computeObjectTexName(tex, prefix));
};

export const resolveTextureName = (tex: unknown, prefix: string): string => {
  if (Predicate.isString(tex) && tex !== "") {
    return tex;
  }
  if (Predicate.isObject(tex)) {
    return resolveObjectTexName(tex, prefix);
  }
  return freshName(prefix);
};
