import { Predicate } from "effect";

import { freshName } from "#/tsl/active-scope.ts";

import { sanitizeShaderIdent } from "./shader-ident.ts";

/** @hime5 effect-three.tsl.resources.light-obj-keys */
const LIGHT_OBJ_KEY_MAP = new WeakMap<object, string>();

const rawObjectLightKey = (light: Readonly<Record<string, unknown>>): string => {
  if ("name" in light && Predicate.isString(light["name"]) && light["name"] !== "") {
    return sanitizeShaderIdent(light["name"]);
  }
  if ("id" in light && Predicate.isString(light["id"]) && light["id"] !== "") {
    return sanitizeShaderIdent(light["id"]);
  }
  if ("id" in light && Predicate.isNumber(light["id"])) {
    return sanitizeShaderIdent(String(light["id"]));
  }
  return "";
};

const computeObjectLightKey = (light: Readonly<Record<string, unknown>>): string => {
  const base = rawObjectLightKey(light);
  if (base === "") {
    return freshName("light");
  }
  return freshName(base);
};

export const resolveLightKey = (light?: unknown): string => {
  if (Predicate.isString(light) && light !== "") {
    return sanitizeShaderIdent(light);
  }
  if (!Predicate.isObject(light)) {
    return "";
  }
  return LIGHT_OBJ_KEY_MAP.getOrInsertComputed(light, () => computeObjectLightKey(light));
};
