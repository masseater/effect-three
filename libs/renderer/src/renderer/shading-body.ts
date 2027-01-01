import { HALF, ONE, ZERO } from "@effect-three/core/numbers";
import {
  tslCameraFar,
  tslCameraNear,
  tslCameraPosition,
  tslCross,
  tslFloat,
  tslFwidth,
  tslMix,
  tslSaturate,
  tslSmoothstep,
  tslSrgbTransferEotf,
  tslVec3,
} from "@effect-three/tsl/tsl";

import { shadeCustom } from "./custom-lighting.ts";
import type { ShadingFeatures, ShadingModel } from "./shading-features.ts";
import { INV_PI, blinnPhong } from "./shading-functions.ts";
import { shadePhysical } from "./shading-physical.ts";
import {
  eachLight,
  finishSurface,
  openSurface,
  rotateToView,
  shadedNormal,
  surfaceColor,
  viewDirection,
  whenLit,
  worldPosition,
} from "./shading-surface.ts";
import type { ShadedLight, ShadingBodySpec, SurfaceState } from "./shading-surface.ts";
import { local, namedNode, surfaceInput } from "./surface-nodes.ts";
import type { SurfaceNode } from "./surface-nodes.ts";

/** @hime5 effect-three.renderer.shading-body.toon */
const TOON = { edge: 0.7, shade: 0.7 } as const;

/** @hime5 effect-three.renderer.shading-body.matcap */
const MATCAP = { scale: 0.495, dark: 0.2, bright: 0.8 } as const;

/** @hime5 effect-three.renderer.shading-body.min-value */
const MIN_VALUE = 1e-4;

const toonIrradiance = (light: ShadedLight): SurfaceNode => {
  const coord = local(shadedNormal().dot(light.direction).mul(HALF).add(HALF));
  const width = local(tslFwidth(coord).mul(HALF));
  const low = tslFloat(TOON.edge).sub(width);
  const ramp = tslSmoothstep(low, width.add(TOON.edge), coord);
  return light.color.mul(tslMix(tslFloat(TOON.shade), tslFloat(ONE), ramp));
};

const addPhongLight = (state: SurfaceState, light: ShadedLight): void => {
  const incoming = local(light.color.mul(light.dotNl));
  const specular = surfaceInput("specular");
  const reflected = blinnPhong({
    lightDir: light.direction,
    viewDir: state.viewDir,
    normal: shadedNormal(),
    specular: specular.xyz,
    shininess: specular.ww.max(MIN_VALUE),
  });
  state.directDiffuse.addAssign(incoming.mul(surfaceColor()).mul(INV_PI));
  state.directSpecular.addAssign(incoming.mul(reflected));
};

const addSimpleLight = (
  features: ShadingFeatures,
  state: SurfaceState,
  light: ShadedLight,
): void => {
  if (features.model === "phong") {
    whenLit(light, () => {
      addPhongLight(state, light);
    });
    return;
  }
  let incoming = light.color.mul(light.dotNl);
  if (features.model === "toon") {
    incoming = toonIrradiance(light);
  }
  state.directDiffuse.addAssign(incoming.mul(surfaceColor()).mul(INV_PI));
};

const shadeSimple = (spec: ShadingBodySpec): void => {
  const state = openSurface(spec);
  eachLight(spec, (light) => {
    addSimpleLight(spec.features, state, light);
  });
  const indirect = state.irradiance.mul(surfaceColor()).mul(state.aoFactor.mul(INV_PI));
  const direct = state.emissive.add(state.directDiffuse).add(state.directSpecular);
  finishSurface(direct.add(indirect));
};

const shadeShadowMask = (spec: ShadingBodySpec): void => {
  const mask = tslFloat(ONE).toVar("shadowMask");
  eachLight(spec, (light) => {
    mask.mulAssign(light.shadow);
  });
  namedNode("float", "outAlpha").mulAssign(mask.oneMinus());
  finishSurface(surfaceColor());
};

const shadeMatcap = (): void => {
  const viewDir = local(rotateToView(viewDirection()));
  const across = local(tslVec3(viewDir.zz, ZERO, viewDir.x.negate()).normalize());
  const height = tslCross(viewDir, across).dot(rotateToView(shadedNormal()));
  const ramp = height.mul(MATCAP.scale).add(HALF);
  const shade = tslMix(tslFloat(MATCAP.dark), tslFloat(MATCAP.bright), ramp);
  finishSurface(surfaceColor().mul(shade));
};

const shadeDepth = (): void => {
  const distance = tslCameraPosition().sub(worldPosition()).length();
  const near = tslCameraNear();
  const span = tslCameraFar().sub(near).max(MIN_VALUE);
  const depth = tslSaturate(distance.sub(near).div(span)).oneMinus();
  const gray = local(tslVec3(depth));
  finishSurface(tslSrgbTransferEotf(gray));
};

const shadeNormal = (): void => {
  const packed = rotateToView(shadedNormal()).mul(HALF).add(HALF);
  finishSurface(tslSrgbTransferEotf(local(packed)));
};

const shadeUnlit = (): void => {
  finishSurface(surfaceColor());
};

/** @hime5 effect-three.renderer.shading-body.by-model */
const SHADE_BY_MODEL: Readonly<Record<ShadingModel, (spec: ShadingBodySpec) => void>> = {
  unlit: shadeUnlit,
  matcap: shadeMatcap,
  normal: shadeNormal,
  depth: shadeDepth,
  shadow: shadeShadowMask,
  physical: shadePhysical,
  lambert: shadeSimple,
  phong: shadeSimple,
  toon: shadeSimple,
  custom: shadeCustom,
};

export const shadeSurface = (spec: ShadingBodySpec): void => {
  SHADE_BY_MODEL[spec.features.model](spec);
};
