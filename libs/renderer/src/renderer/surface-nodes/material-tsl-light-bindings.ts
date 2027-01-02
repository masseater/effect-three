import { mat4Identity } from "@effect-three/math/math";
import { LAST_OFFSET, NOTHING, STEP, Y_OFFSET } from "@effect-three/numbers";
import { lookupTslResource } from "@effect-three/tsl/tsl";
import { Option, Predicate, String as EffString } from "effect";

import type { TslHookInput } from "#/renderer/contract.ts";
import { computeLightShadowMatrix } from "#/renderer/shadow/index.ts";
import type { LightInput } from "#/types.ts";

import type { UserUniformBinding } from "./material-shader-chunks.ts";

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
  for (let idx = 0; idx + STEP < parts.length; idx += STEP) {
    const prev = parts[idx] ?? "";
    const next = parts[idx + Y_OFFSET] ?? "";
    if (!isIdentCharAt(prev, prev.length - LAST_OFFSET) && !isIdentCharAt(next, NOTHING)) {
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
  return NOTHING;
};

/** @hime5 effect-three.renderer.material-light-bindings.places */
const LIGHT_PLACES = { lightPosition: "position", lightTargetPosition: "target" } as const;

const readLightPlace = (
  light: unknown,
  name: (typeof LIGHT_PLACES)[keyof typeof LIGHT_PLACES],
): readonly [number, number, number] => {
  if (!Predicate.isObject(light) || !Predicate.isObject(light[name])) {
    return [NOTHING, NOTHING, NOTHING];
  }
  const pos = light[name];
  const xVal = readNumProp(pos, "x");
  const yVal = readNumProp(pos, "y");
  if (Predicate.isNumber(pos["zz"])) {
    return [xVal, yVal, pos["zz"]];
  }
  return [xVal, yVal, readNumProp(pos, "z")];
};

const isLightInput = Predicate.compose(
  Predicate.isObject,
  (light): light is LightInput & typeof light =>
    "position" in light && "kind" in light && "intensity" in light,
);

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
