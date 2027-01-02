import { NOTHING, TWO_PI } from "@effect-three/numbers";
import {
  tslFloat,
  tslInterleavedGradientNoise,
  tslScreenCoordinate,
  tslVogelDiskSample,
} from "@effect-three/tsl/tsl";
import { Array as EffArray } from "effect";

/** @hime5 effect-three.lights.shadow-taps.count */
const TAPS = 5;

export const averageShadowTaps = (
  compareAt: (offset: ReturnType<typeof tslVogelDiskSample>) => ReturnType<typeof tslFloat>,
): ReturnType<typeof tslFloat> => {
  const phi = tslInterleavedGradientNoise(tslScreenCoordinate().xy).mul(TWO_PI);
  const taps = EffArray.makeBy(TAPS, (tap) => compareAt(tslVogelDiskSample(tap, TAPS, phi)));
  const sum = EffArray.reduce(taps, tslFloat(NOTHING), (acc, tap) => tslFloat(acc.add(tap)));
  return tslFloat(sum.div(TAPS));
};
