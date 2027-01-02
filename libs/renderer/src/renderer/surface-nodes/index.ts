export {
  billboardView,
  cutDashes,
  isBillboard,
  isClipNode,
  ownViewPosition,
  placesOwnView,
  spreadPoint,
} from "./billboard.ts";
export type {
  UserTextureBinding,
  UserTextureKind,
  UserUniformBinding,
} from "./material-shader-chunks.ts";
export { packUserUniformsBuffer } from "./material-shader-chunks.ts";
export type { CustomLightNodeSpec } from "./material-tsl-light-bindings.ts";
export { hasShaderIdent, resolveKeyedLightUniform } from "./material-tsl-light-bindings.ts";
export { stageInputLines } from "./stage-inputs.ts";
export {
  anisotropyValue,
  displacementNode,
  filmThickness,
  layerHookSlots,
  lightMapValue,
  occlusionValue,
  sampleMap,
  specularStrength,
  surfaceMapNodes,
  surfaceValue,
} from "./surface-maps.ts";
export {
  emitNodeBlock,
  inlineColorHook,
  inlineHook,
  local,
  namedNode,
  outAlpha,
  rawGeometry,
  shapeNode,
  surfaceInput,
  vertexInput,
} from "./surface-nodes.ts";
export type { NodeInput, SurfaceNode } from "./surface-nodes.ts";
export {
  faceNormal,
  fromView,
  geometryBlock,
  normalBlock,
  syncNormalBlock,
  tangentNormal,
  unpackTexel,
  uvTangentFrame,
} from "./surface-normal.ts";
export type { RawFrame } from "./surface-normal.ts";
export { attributeFrame } from "./tangent-frame.ts";
export { behindSize, modelScale, sampleBehind } from "./transmission-source.ts";
