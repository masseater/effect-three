import { NOTHING, WHOLE } from "@effect-three/numbers";

import type { PassKind, PostPassDescriptor } from "#/types.ts";

/** @hime5 effect-three.postprocessing.passes.default-bloom-radius */
const DEFAULT_BLOOM_RADIUS = 0;

/** @hime5 effect-three.postprocessing.passes.default-bloom-threshold */
const DEFAULT_BLOOM_THRESHOLD = 0;

/** @hime5 effect-three.postprocessing.passes.default-vignette-radius */
const DEFAULT_VIGNETTE_RADIUS = 0.75;

/** @hime5 effect-three.postprocessing.passes.default-film-strength */
const DEFAULT_FILM_STRENGTH = 0.5;

const makePass = (
  kind: PassKind,
  options: Readonly<Partial<PostPassDescriptor>> = {},
): PostPassDescriptor => ({
  id: options.id ?? `${kind}-pass`,
  kind,
  enabled: options.enabled ?? true,
  strength: options.strength ?? WHOLE,
  threshold: options.threshold ?? NOTHING,
  radius: options.radius ?? WHOLE,
  parameters: options.parameters ?? {},
});

export const scenePass = (
  options: Readonly<Partial<PostPassDescriptor>> = {},
): PostPassDescriptor => makePass("scene", options);

export const bloomPass = (
  options: Readonly<Partial<PostPassDescriptor>> = {},
): PostPassDescriptor =>
  makePass("bloom", {
    threshold: DEFAULT_BLOOM_THRESHOLD,
    radius: DEFAULT_BLOOM_RADIUS,
    ...options,
  });

export const fxaaPass = (options: Readonly<Partial<PostPassDescriptor>> = {}): PostPassDescriptor =>
  makePass("fxaa", options);

export const smaaPass = (options: Readonly<Partial<PostPassDescriptor>> = {}): PostPassDescriptor =>
  makePass("smaa", options);

export const taaPass = (options: Readonly<Partial<PostPassDescriptor>> = {}): PostPassDescriptor =>
  makePass("taa", options);

export const traaPass = (options: Readonly<Partial<PostPassDescriptor>> = {}): PostPassDescriptor =>
  makePass("traa", options);

export const ssaoPass = (options: Readonly<Partial<PostPassDescriptor>> = {}): PostPassDescriptor =>
  makePass("ssao", options);

export const gtaoPass = (options: Readonly<Partial<PostPassDescriptor>> = {}): PostPassDescriptor =>
  makePass("gtao", options);

export const ssrPass = (options: Readonly<Partial<PostPassDescriptor>> = {}): PostPassDescriptor =>
  makePass("ssr", options);

export const dofPass = (options: Readonly<Partial<PostPassDescriptor>> = {}): PostPassDescriptor =>
  makePass("dof", options);

export const motionBlurPass = (
  options: Readonly<Partial<PostPassDescriptor>> = {},
): PostPassDescriptor => makePass("motion-blur", options);

export const outlinePass = (
  options: Readonly<Partial<PostPassDescriptor>> = {},
): PostPassDescriptor => makePass("outline", options);

export const lut3dPass = (
  options: Readonly<Partial<PostPassDescriptor>> = {},
): PostPassDescriptor => makePass("lut3d", options);

export const filmPass = (options: Readonly<Partial<PostPassDescriptor>> = {}): PostPassDescriptor =>
  makePass("film", { strength: DEFAULT_FILM_STRENGTH, ...options });

export const vignettePass = (
  options: Readonly<Partial<PostPassDescriptor>> = {},
): PostPassDescriptor => makePass("vignette", { radius: DEFAULT_VIGNETTE_RADIUS, ...options });

export const colorGradingPass = (
  options: Readonly<Partial<PostPassDescriptor>> = {},
): PostPassDescriptor => makePass("color-grading", options);

export const customShaderPass = (
  options: Readonly<Partial<PostPassDescriptor>> = {},
): PostPassDescriptor => makePass("shader", options);
