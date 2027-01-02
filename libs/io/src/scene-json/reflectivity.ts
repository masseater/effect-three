import { clamp } from "@effect-three/math/math";
import { NOTHING, WHOLE } from "@effect-three/numbers";

/** @hime5 effect-three.io.scene-json.reflectivity.scale */
const REFLECTIVITY_SCALE = 2.5;

/** @hime5 effect-three.io.scene-json.reflectivity.share */
const IOR_SHARE = 0.4;

export const reflectivityOfIor = (ior: number): number =>
  clamp((REFLECTIVITY_SCALE * (ior - WHOLE)) / (ior + WHOLE), NOTHING, WHOLE);

export const iorOfReflectivity = (reflectivity: number): number =>
  (WHOLE + IOR_SHARE * reflectivity) / (WHOLE - IOR_SHARE * reflectivity);
