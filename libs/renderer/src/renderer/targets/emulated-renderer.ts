import { String as EffString } from "effect";

/** @hime5 effect-three.renderer.canvas-targets.emulated-patterns */
const EMULATED_RENDERERS: readonly string[] = [
  "swiftshader",
  "llvmpipe",
  "software",
  "softpipe",
  "lavapipe",
  "basic render driver",
];

export const detectEmulatedRenderer = (description: string): boolean => {
  const lower = EffString.toLowerCase(description);
  for (const token of EMULATED_RENDERERS) {
    if (EffString.includes(token)(lower)) {
      return true;
    }
  }
  return false;
};
