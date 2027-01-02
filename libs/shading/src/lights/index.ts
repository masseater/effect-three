export { areaLightTable } from "./area-table.ts";
export {
  ambientLight,
  directionalLight,
  fog,
  fogExp2,
  hemisphereLight,
  iesSpotLight,
  lightProbe,
  pmremConfig,
  pointLight,
  projectorLight,
  rectAreaLight,
  shadowConfig,
  spotLight,
} from "./descriptors.ts";
export {
  areaLightSides,
  computeCsmSplits,
  distanceAttenuation,
  evaluateAreaLobe,
  evaluateFogFactor,
  evaluateLightContribution,
  evaluateLightProbeSh3,
  evaluateRectAreaLtc,
  spotAttenuation,
} from "./evaluation.ts";
export { createDirectionalShadowCaster } from "./handles.ts";
export {
  createAmbientLight,
  createDirectionalLight,
  createHemisphereLight,
  createLightProbe,
  createPointLight,
  createProjectorLight,
  createRectAreaLight,
  createSpotLight,
} from "./light-object.ts";
export { createCustomPointLight } from "./point-handle.ts";
export { createShadowMap, syncShadowMap } from "./shadow-map.ts";
export { tslShadow } from "./shadow-node.ts";
