import { MIDPOINT, NOTHING, WHOLE } from "@effect-three/numbers";
import {
  tslCross,
  tslExpr,
  tslFloat,
  tslFwidth,
  tslMix,
  tslSmoothstep,
  tslSrgbTransferEotf,
  tslTexture,
  tslTextureUv,
  tslVec2,
  tslVec3,
} from "@effect-three/tsl/tsl";
import { Option, Predicate } from "effect";

import {
  lightMapValue,
  local,
  namedNode,
  occlusionValue,
  outAlpha,
  sampleMap,
  specularStrength,
  surfaceInput,
  surfaceValue,
} from "#/renderer/surface-nodes/index.ts";
import type { SurfaceNode } from "#/renderer/surface-nodes/index.ts";

import { shadeCustom } from "./custom-lighting.ts";
import { isOpaqueSurface } from "./shading-features.ts";
import type { ShadingModel } from "./shading-features.ts";
import { INV_PI, blinnPhong } from "./shading-functions.ts";
import { shadePhysical } from "./shading-physical.ts";
import {
  blendSurroundings,
  eachLight,
  finishSurface,
  openSurface,
  overBackdrop,
  packDepth,
  rotateToView,
  shadedNormal,
  surfaceColor,
  viewDirection,
  whenLit,
} from "./shading-surface.ts";
import type { ShadedLight, ShadingBodySpec, SurfaceState } from "./shading-surface.ts";

/** @hime5 effect-three.renderer.shading-body.toon */
const TOON = { edge: 0.7, shade: 0.7 } as const;

/** @hime5 effect-three.renderer.shading-body.matcap */
const MATCAP = { scale: 0.495, dark: 0.2, bright: 0.8 } as const;

/** @hime5 effect-three.renderer.shading-body.min-value */
const MIN_VALUE = 1e-4;

const gradientStep = (
  texture: NonNullable<ShadingBodySpec["material"]["gradientMap"]>,
  coord: SurfaceNode,
): SurfaceNode => {
  const place = tslTextureUv(texture, tslVec2(coord, NOTHING));
  return tslExpr(tslTexture(texture, place, NOTHING)).x;
};

const toonIrradiance = (
  { gradientMap }: ShadingBodySpec["material"],
  light: ShadedLight,
): SurfaceNode => {
  const coord = local(shadedNormal().dot(light.direction).mul(MIDPOINT).add(MIDPOINT));
  if (Predicate.isNotUndefined(gradientMap)) {
    return light.color.mul(gradientStep(gradientMap, coord));
  }
  const width = local(tslFwidth(coord).mul(MIDPOINT));
  const low = tslFloat(TOON.edge).sub(width);
  const ramp = tslSmoothstep(low, width.add(TOON.edge), coord);
  return light.color.mul(tslMix(tslFloat(TOON.shade), tslFloat(WHOLE), ramp));
};

/** @hime5 effect-three.renderer.shading-body.gloss */
interface PhongGloss {
  readonly specular: SurfaceNode;
  readonly shininess: SurfaceNode;
  readonly strength: SurfaceNode;
}

const phongGloss = (material: ShadingBodySpec["material"]): Option.Option<PhongGloss> => {
  if (material.kind !== "phong") {
    return Option.none();
  }
  return Option.some({
    specular: local(surfaceValue(material, "specular")),
    shininess: local(surfaceValue(material, "shininess").max(MIN_VALUE)),
    strength: local(specularStrength(material)),
  });
};

const addPhongLight = (state: SurfaceState, light: ShadedLight, gloss: PhongGloss): void => {
  const incoming = local(light.color.mul(light.dotNl));
  const reflected = blinnPhong({
    lightDir: light.direction,
    viewDir: state.viewDir,
    normal: shadedNormal(),
    specular: gloss.specular,
    shininess: gloss.shininess,
  });
  state.directDiffuse.addAssign(incoming.mul(surfaceColor()).mul(INV_PI));
  state.directSpecular.addAssign(incoming.mul(reflected).mul(gloss.strength));
};

const addDiffuseLight = (
  { material, features }: ShadingBodySpec,
  state: SurfaceState,
  light: ShadedLight,
): void => {
  let incoming = light.color.mul(light.dotNl);
  if (features.model === "toon") {
    incoming = toonIrradiance(material, light);
  }
  state.directDiffuse.addAssign(incoming.mul(surfaceColor()).mul(INV_PI));
};

const withSurroundings = (
  { material, features }: ShadingBodySpec,
  color: SurfaceNode,
  viewDir: () => SurfaceNode,
): SurfaceNode => {
  const { reflects, refracts } = features;
  if (!reflects) {
    return color;
  }
  const incoming = local(viewDir().negate());
  return blendSurroundings(material, color, { incoming, normal: shadedNormal(), refracts });
};

const shadeSimple = (spec: ShadingBodySpec): void => {
  const state = openSurface(spec);
  const gloss = phongGloss(spec.material);
  eachLight(spec, (light) => {
    if (Option.isNone(gloss)) {
      addDiffuseLight(spec, state, light);
      return;
    }
    whenLit(light, () => {
      addPhongLight(state, light, gloss.value);
    });
  });
  const indirect = state.irradiance.mul(surfaceColor()).mul(state.aoFactor.mul(INV_PI));
  const diffuse = overBackdrop(spec, state.directDiffuse.add(indirect));
  const lit = withSurroundings(spec, diffuse.add(state.directSpecular), () => state.viewDir);
  finishSurface(lit.add(state.emissive));
};

const finishPlain = (spec: ShadingBodySpec, color: SurfaceNode): void => {
  finishSurface(overBackdrop(spec, color));
};

const shadeShadowMask = (spec: ShadingBodySpec): void => {
  const mask = tslFloat(WHOLE).toVar("shadowMask");
  eachLight(spec, (light) => {
    mask.mulAssign(light.shadow);
  });
  namedNode("float", "outAlpha").mulAssign(mask.oneMinus());
  finishPlain(spec, surfaceColor());
};

const shadeMatcap = (spec: ShadingBodySpec): void => {
  const viewDir = local(rotateToView(viewDirection()));
  const facing = local(rotateToView(shadedNormal()));
  const across = local(tslVec3(viewDir.zz, NOTHING, viewDir.x.negate()).normalize());
  const height = tslCross(viewDir, across).dot(facing);
  const ramp = local(tslVec2(across.dot(facing), height).mul(MATCAP.scale).add(MIDPOINT));
  const shade = Option.match(sampleMap(spec.material, "matcap", ramp), {
    onNone: () => tslMix(tslFloat(MATCAP.dark), tslFloat(MATCAP.bright), ramp.y),
    onSome: (texel) => texel.xyz,
  });
  finishPlain(spec, surfaceColor().mul(shade));
};

const shadeDepth = (spec: ShadingBodySpec): void => {
  const { depthPacking } = spec.material;
  const packed = packDepth(depthPacking, surfaceInput("fragCoord").zz);
  const alpha = outAlpha();
  if (depthPacking !== "basic") {
    alpha.assign(packed.ww);
  } else if (!isOpaqueSurface(spec.material)) {
    alpha.assign(surfaceValue(spec.material, "opacity"));
  }
  finishPlain(spec, tslSrgbTransferEotf(packed.xyz));
};

const shadeNormal = (spec: ShadingBodySpec): void => {
  const packed = rotateToView(shadedNormal()).mul(MIDPOINT).add(MIDPOINT);
  finishPlain(spec, tslSrgbTransferEotf(local(packed)));
};

const finishMirrored = (spec: ShadingBodySpec, color: SurfaceNode): void => {
  finishSurface(withSurroundings(spec, overBackdrop(spec, color), viewDirection));
};

const shadeUnlit = (spec: ShadingBodySpec): void => {
  const { material } = spec;
  const occluded = surfaceColor().mul(occlusionValue(material));
  const baked = lightMapValue(material);
  if (Option.isSome(baked)) {
    finishMirrored(spec, occluded.mul(baked.value.mul(INV_PI)));
    return;
  }
  finishMirrored(spec, occluded);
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

export const shadeSurface = (spec: ShadingBodySpec): ShadingBodySpec => {
  SHADE_BY_MODEL[spec.features.model](spec);
  return spec;
};
