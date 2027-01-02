export { countBundleInstances } from "./bundle-instances.ts";
export { isUncut } from "./uncut-point.ts";
export { extractGeometryData } from "./extracted-geometry.ts";
export type { ExtractedGeometry } from "./extracted-geometry.ts";
export { isMirrored } from "./mirrored.ts";
export { resolveMutableMaterial } from "./scene-collect.ts";
export {
  clampPixelRegion,
  frameCopyRegion,
  collectSceneDrawItems,
  countDrawItemInstances,
  resolveAlbedoTexture,
} from "./scene-utils.ts";
export { sceneViews } from "./scene-views.ts";
export type { SceneView } from "./scene-views.ts";
export { isScreen, makeScreenRenderer } from "./screen-frame.ts";
