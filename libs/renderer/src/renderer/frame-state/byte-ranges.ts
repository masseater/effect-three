import { NOTHING } from "@effect-three/numbers";
import { Number as EffNumber } from "effect";

export const clampRangeByteLength = (
  totalBytes: number,
  byteOff: number,
  requestedBytes: number,
): number =>
  EffNumber.clamp(requestedBytes, {
    minimum: 0,
    maximum: Math.max(NOTHING, totalBytes - byteOff),
  });
