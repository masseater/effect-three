import {
  tslAcesFilmicToneMapping,
  tslAgxToneMapping,
  tslCineonToneMapping,
  tslLinearToneMapping,
  tslNeutralToneMapping,
  tslReinhardToneMapping,
  tslSaturate,
  tslSrgbTransferOetf,
  tslVec3,
} from "@effect-three/tsl/tsl";

import type { BuiltInTone, ToneMappingKind } from "#/types.ts";

import { toneCurve } from "./custom-tone.ts";

type ToneNode = typeof tslLinearToneMapping;

type ToneInput = Parameters<ToneNode>[0];

/** @hime5 effect-three.renderer.tone-node.by-kind */
const TONE_NODES: Readonly<Record<BuiltInTone, ToneNode>> = {
  none: (color) => tslVec3(color),
  linear: tslLinearToneMapping,
  reinhard: tslReinhardToneMapping,
  cineon: tslCineonToneMapping,
  "aces-filmic": tslAcesFilmicToneMapping,
  agx: tslAgxToneMapping,
  neutral: tslNeutralToneMapping,
};

export const toneMappedNode = (
  kind: ToneMappingKind,
  color: ToneInput,
  exposure: ToneInput,
): ReturnType<typeof tslSaturate> =>
  tslSrgbTransferOetf(tslSaturate(toneCurve(kind, TONE_NODES)(color, exposure)).toVar("toneColor"));
