export {
  copyCpuTextureRegion,
  flattenTslUniformValue,
  makeTrackedTextureOps,
  packRgbaBytesToFormatBytes,
  packRgbaFloatToFormatBytes,
  rawTextureViewFromBytes,
  sampleHeadless2D,
  sampleHeadlessCube,
  sampleHeadlessVolume,
  sampleHeadlessTexLoad,
} from "./backend-shared.ts";
export type { HeadlessSampleableTex } from "./backend-shared.ts";
export { clampRangeByteLength } from "./byte-ranges.ts";
export type { OutputPlan } from "./drawn-outputs.ts";
export { PLAIN_OUTPUT } from "./drawn-outputs.ts";
export type { EnvironmentStore, EnvironmentUse } from "./environment-store.ts";
export { isPrefiltered, markPrefiltered } from "./environment-store.ts";
export type { EnvironmentMap, EnvironmentTexture } from "./material-environment.ts";
export {
  environmentFeatures,
  environmentSource,
  environmentTexture,
  isEnvironmentLit,
  isEnvironmentMap,
  isMirrorKind,
} from "./material-environment.ts";
export type { RendererRuntimeState } from "./renderer-runtime-state.ts";
export {
  activeSamples,
  createRendererRuntimeState,
  defaultBackendInfoForKind,
  runPassWithInspector,
} from "./renderer-runtime-state.ts";
export {
  countPrimitives,
  isDirectLightKind,
  lightLayoutFor,
  packSceneLights,
  resolveDrawIndexRangeCount,
  shouldRunShadowPass,
} from "./scene-lights.ts";
export type { LightLayout, PackedLights } from "./scene-lights.ts";
export { spotNodes } from "./spot-projection.ts";
export type { LiveSpots } from "./spot-projection.ts";
export type { SurfaceOpening } from "./surface-opening.ts";
export { EVERY_PART, resumeSurface } from "./surface-opening.ts";
