import { WHOLE } from "@effect-three/numbers";
import { pipe, Record as EffRecord } from "effect";

import { isExprInput } from "#/tsl/coerce.ts";
import type { TslTypeTag } from "#/tsl/contract.ts";
import type { TslBlendMode, TslExpr, TslMrtHandle } from "#/tsl/fluent/index.ts";

type OutputNodes = TslMrtHandle["attachments"];

type OutputSettings = Pick<TslMrtHandle, "attachments" | "blendModes" | "clearColors">;

export const tslBlendMode = (options: Readonly<Partial<TslBlendMode>> = {}): TslBlendMode => {
  const {
    blending = "normal",
    blendSrc = "src-alpha",
    blendDst = "one-minus-src-alpha",
    blendEquation = "add",
  } = options;
  return {
    blending,
    blendSrc,
    blendDst,
    blendEquation,
    blendSrcAlpha: options.blendSrcAlpha ?? blendSrc,
    blendDstAlpha: options.blendDstAlpha ?? blendDst,
    blendEquationAlpha: options.blendEquationAlpha ?? blendEquation,
    premultipliedAlpha: options.premultipliedAlpha === true,
  };
};

const outputsFrom = (start: OutputSettings): TslMrtHandle => {
  const blendModes = { ...start.blendModes };
  const clearColors = { ...start.clearColors };
  const { attachments } = start;
  const handle: TslMrtHandle = {
    kind: "mrt",
    attachments,
    blendModes,
    clearColors,
    setBlendMode: (name, mode): TslMrtHandle => {
      blendModes[name] = mode;
      return handle;
    },
    setClearColor: (name, { red, green, blue }, alpha = WHOLE): TslMrtHandle => {
      clearColors[name] = [red, green, blue, alpha];
      return handle;
    },
    has: (name): boolean => EffRecord.has(attachments, name),
    get: (name): TslExpr<TslTypeTag> | undefined => attachments[name],
    merge: (other): TslMrtHandle =>
      outputsFrom({
        attachments: { ...attachments, ...other.attachments },
        blendModes: { ...blendModes, ...other.blendModes },
        clearColors: { ...clearColors, ...other.clearColors },
      }),
  };
  return handle;
};

export const tslMrt = (attachments: OutputNodes): TslMrtHandle =>
  outputsFrom({
    attachments: pipe(attachments, EffRecord.filter(isExprInput)),
    blendModes: {},
    clearColors: {},
  });
