import { ONE, ZERO } from "@effect-three/core/numbers";
import { Option, Predicate, String as EffString } from "effect";

import type { TslTypeTag } from "#/types.ts";

import type { TslAst, TslBuiltinName } from "./ast.ts";
import { nextGlobalName } from "./scope-state.ts";
import { builtinTargetName } from "./shared-texture.ts";

/** @hime5 effect-three.tsl.resources.tex-kind */
export type TslTextureResourceKind = "texture" | "cube";

/** @hime5 effect-three.tsl.resources.meta */
export type TslResourceMeta =
  | Readonly<{
      kind: "uniform";
      name: string;
      type: TslTypeTag;
      readValue: () => unknown;
    }>
  | Readonly<{
      kind: "uniform-array";
      name: string;
      type: TslTypeTag;
      readLength: () => number;
      readValue: () => unknown;
    }>
  | Readonly<{
      kind: TslTextureResourceKind;
      name: string;
      getTexture: () => unknown;
    }>
  | Readonly<{
      kind: "storage";
      name: string;
      format: string;
      getTexture: () => unknown;
    }>
  | Readonly<{
      kind: "varying";
      name: string;
      type: TslTypeTag;
      source: TslAst;
    }>
  | Readonly<{
      kind: "light";
      name: string;
      light: unknown;
    }>;

/** @hime5 effect-three.tsl.resources.max-name-cache */
const MAX_RESOURCE_NAME_ENTRIES = 4096;

/** @hime5 effect-three.tsl.resources.ast-registry */
const AST_RESOURCE_MAP = new WeakMap<object, TslResourceMeta>();

/** @hime5 effect-three.tsl.resources.name-registry */
const NAME_RESOURCE_MAP = new Map<string, TslResourceMeta>();

/** @hime5 effect-three.tsl.resources.tex-obj-names */
const TEX_OBJ_NAME_MAP = new WeakMap<object, string>();

/** @hime5 effect-three.tsl.resources.light-obj-keys */
const LIGHT_OBJ_KEY_MAP = new WeakMap<object, string>();

/** @hime5 effect-three.tsl.resources.light-key-owners */
const LIGHT_KEY_OWNER_MAP = new Map<string, WeakRef<object>>();

/** @hime5 effect-three.tsl.resources.light-key-seq */
const LIGHT_KEY_SEQ = { next: ZERO };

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

/** @hime5 effect-three.tsl.resources.ident-valid-char */
const VALID_IDENT_CHAR_RE = /^[A-Za-z0-9_]$/u;

/** @hime5 effect-three.tsl.resources.ident-unsafe-start */
const UNSAFE_START_RE = /^[0-9_]/u;

const cleanIdentChar = (ch: string): string => {
  if (VALID_IDENT_CHAR_RE.test(ch)) {
    return ch;
  }
  return "_";
};

const mapIdentChars = (raw: string): string => {
  let out = "";
  for (const ch of raw) {
    const clean = cleanIdentChar(ch);
    if (clean === "_" && EffString.endsWith("_")(out)) {
      out += "u";
    }
    out += clean;
  }
  return out;
};

export const sanitizeShaderIdent = (raw: string): string => {
  if (EffString.isEmpty(raw)) {
    return "";
  }
  const cleaned = mapIdentChars(raw);
  if (UNSAFE_START_RE.test(cleaned)) {
    return `n${cleaned}`;
  }
  return cleaned;
};

export const putNameResource = (name: string, meta: TslResourceMeta): void => {
  NAME_RESOURCE_MAP.delete(name);
  NAME_RESOURCE_MAP.set(name, meta);
  if (NAME_RESOURCE_MAP.size > MAX_RESOURCE_NAME_ENTRIES) {
    const oldest = NAME_RESOURCE_MAP.keys().next();
    if (oldest.done !== true) {
      NAME_RESOURCE_MAP.delete(oldest.value);
    }
  }
};

export const registerAstResource = (ast: object, meta: TslResourceMeta): void => {
  AST_RESOURCE_MAP.set(ast, meta);
  putNameResource(meta.name, meta);
};

export const copyAstResource = (from: object, to: object): void => {
  const meta = AST_RESOURCE_MAP.get(from);
  if (Predicate.isNotUndefined(meta)) {
    AST_RESOURCE_MAP.set(to, meta);
  }
};

export const lookupTslResource = (astOrName: object | string): Option.Option<TslResourceMeta> => {
  if (Predicate.isString(astOrName)) {
    return Option.fromUndefinedOr(NAME_RESOURCE_MAP.get(astOrName));
  }
  const byAst = AST_RESOURCE_MAP.get(astOrName);
  if (Predicate.isNotUndefined(byAst)) {
    return Option.some(byAst);
  }
  if ("name" in astOrName && Predicate.isString(astOrName.name)) {
    return Option.fromUndefinedOr(NAME_RESOURCE_MAP.get(astOrName.name));
  }
  return Option.none();
};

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
  return nextGlobalName(prefix);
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
  return nextGlobalName(prefix);
};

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

const readLightKeyOwner = (key: string): object | undefined => {
  const ref = LIGHT_KEY_OWNER_MAP.get(key);
  if (Predicate.isNotUndefined(ref)) {
    return ref.deref();
  }
  return Option.getOrUndefined(Option.none());
};

const claimUniqueLightKey = (base: string, light: object): string => {
  const existing = readLightKeyOwner(base);
  if (Predicate.isUndefined(existing) || existing === light) {
    LIGHT_KEY_OWNER_MAP.set(base, new WeakRef(light));
    return base;
  }
  LIGHT_KEY_SEQ.next += ONE;
  const candidate = `${base}_${String(LIGHT_KEY_SEQ.next)}`;
  LIGHT_KEY_OWNER_MAP.set(candidate, new WeakRef(light));
  return candidate;
};

const computeObjectLightKey = (light: Readonly<Record<string, unknown>>): string => {
  const base = rawObjectLightKey(light);
  if (base === "") {
    return nextGlobalName("light");
  }
  return claimUniqueLightKey(base, light);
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

export const registerLightBuiltin = (
  ast: object,
  builtin: TslBuiltinName,
  spec: Readonly<{ key: string; light: unknown }>,
): void => {
  if (spec.key !== "" && Predicate.isObject(spec.light)) {
    registerAstResource(ast, {
      kind: "light",
      name: builtinTargetName(builtin, spec.key),
      light: spec.light,
    });
  }
};
