import { ONE, ZERO } from "@effect-three/core/numbers";
import { mat4Identity } from "@effect-three/math/math";
import { lookupTslResource } from "@effect-three/tsl/tsl";
import { Option, Predicate, String as EffString } from "effect";

import type { LightInput, TslHookInput } from "#/types.ts";

import type { UserUniformBinding } from "./material-tsl-hooks.ts";
import { computeLightShadowMatrix } from "./shadow-camera.ts";

/** @hime5 effect-three.renderer.material-light-bindings.custom-light-node */
export interface CustomLightNodeSpec {
  readonly slot: number;
  readonly node: TslHookInput;
  readonly isTint?: boolean;
}

/** @hime5 effect-three.renderer.material-light-bindings.ident-char-re */
const IDENT_CHAR_RE = /^[A-Za-z0-9_$]$/u;

const isIdentCharAt = (text: string, idx: number): boolean =>
  Option.exists(EffString.charAt(idx)(text), (ch) => IDENT_CHAR_RE.test(ch));

export const hasShaderIdent = (corpus: string, ident: string): boolean => {
  if (EffString.isEmpty(ident)) {
    return false;
  }
  const parts = EffString.split(ident)(corpus);
  for (let idx = ZERO; idx + ONE < parts.length; idx += ONE) {
    const prev = parts[idx] ?? "";
    const next = parts[idx + ONE] ?? "";
    if (!isIdentCharAt(prev, prev.length - ONE) && !isIdentCharAt(next, ZERO)) {
      return true;
    }
  }
  return false;
};

const readNumProp = (obj: Readonly<Record<string, unknown>>, key: string): number => {
  const val = obj[key];
  if (Predicate.isNumber(val)) {
    return val;
  }
  return ZERO;
};

/** @hime5 effect-three.renderer.material-light-bindings.places */
const LIGHT_PLACES = { lightPosition: "position", lightTargetPosition: "target" } as const;

const readLightPlace = (
  light: unknown,
  name: (typeof LIGHT_PLACES)[keyof typeof LIGHT_PLACES],
): readonly [number, number, number] => {
  if (!Predicate.isObject(light) || !Predicate.isObject(light[name])) {
    return [ZERO, ZERO, ZERO];
  }
  const pos = light[name];
  const xVal = readNumProp(pos, "x");
  const yVal = readNumProp(pos, "y");
  if (Predicate.isNumber(pos["zz"])) {
    return [xVal, yVal, pos["zz"]];
  }
  return [xVal, yVal, readNumProp(pos, "z")];
};

const isLightInput = (light: unknown): light is LightInput =>
  Predicate.isObject(light) && "position" in light && "kind" in light && "intensity" in light;

const readLightShadowMat = (light: unknown): readonly number[] => {
  if (isLightInput(light)) {
    return computeLightShadowMatrix(light);
  }
  return mat4Identity();
};

export const resolveKeyedLightUniform = (
  spec: Readonly<{
    builtinName: "lightPosition" | "lightTargetPosition" | "lightShadowMatrix";
    targetName: string;
    ast: object;
  }>,
): UserUniformBinding => {
  const metaOpt = lookupTslResource(spec.ast);
  const lightObj = Option.match(metaOpt, {
    onNone: (): unknown => Option.getOrUndefined(Option.none()),
    onSome: (meta): unknown => {
      if (meta.kind === "light") {
        return meta.light;
      }
      return Option.getOrUndefined(Option.none());
    },
  });
  if (spec.builtinName === "lightShadowMatrix") {
    return {
      name: spec.targetName,
      type: "mat4",
      readValue: (): unknown => readLightShadowMat(lightObj),
    };
  }
  const place = LIGHT_PLACES[spec.builtinName];
  return {
    name: spec.targetName,
    type: "vec3",
    readValue: (): unknown => readLightPlace(lightObj, place),
  };
};
