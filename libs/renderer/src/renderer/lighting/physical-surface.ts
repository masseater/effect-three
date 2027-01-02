import { NOTHING, WHOLE } from "@effect-three/numbers";
import { tslDFdx, tslDFdy, tslFloat, tslMix, tslSaturate, tslVec3 } from "@effect-three/tsl/tsl";
import { Option } from "effect";

import {
  filmThickness,
  local,
  namedNode,
  surfaceInput,
  surfaceValue,
} from "#/renderer/surface-nodes/index.ts";
import type { SurfaceNode } from "#/renderer/surface-nodes/index.ts";

import type { ShadingFeatures } from "./shading-features.ts";
import { MIN_ROUGHNESS, dfgLookup, envMultiScatter, saturatedDot } from "./shading-functions.ts";
import { filmFresnel, schlickToF0, sheenAlbedo } from "./shading-layer-functions.ts";
import { openSurface, rotateToView, shadedNormal, surfaceColor } from "./shading-surface.ts";
import type { ShadingBodySpec, SurfaceState } from "./shading-surface.ts";
import { coatNormal, physicalTangent } from "./shading-tangent.ts";
import type { PhysicalTangent } from "./shading-tangent.ts";

/** @hime5 effect-three.renderer.physical-surface.dielectric-f0 */
export const DIELECTRIC_F0 = 0.04;

/** @hime5 effect-three.renderer.physical-surface.min-sheen-roughness */
const MIN_SHEEN_ROUGHNESS = 0.0001;

/** @hime5 effect-three.renderer.physical-surface.base */
interface PhysicalBase {
  readonly specBase: SurfaceNode;
  readonly specF90: SurfaceNode;
  readonly specBlend: SurfaceNode;
  readonly diffuseColor: SurfaceNode;
  readonly dotNv: SurfaceNode;
  readonly dfg: SurfaceNode;
  readonly scatterBoost: SurfaceNode;
}

/** @hime5 effect-three.renderer.physical-surface.scatter */
interface PhysicalScatter {
  readonly dielectric: SurfaceNode;
  readonly metal: SurfaceNode;
  readonly film: SurfaceNode;
  readonly filmAmount: SurfaceNode;
}

/** @hime5 effect-three.renderer.physical-surface.sheen */
interface PhysicalSheen {
  readonly tint: SurfaceNode;
  readonly rough: SurfaceNode;
  readonly peak: SurfaceNode;
  readonly albedoV: SurfaceNode;
  readonly light: SurfaceNode;
}

/** @hime5 effect-three.renderer.physical-surface.coat */
interface PhysicalCoat {
  readonly normal: SurfaceNode;
  readonly dotNv: SurfaceNode;
  readonly light: SurfaceNode;
}

/** @hime5 effect-three.renderer.physical-surface.surface */
export interface PhysicalSurface {
  readonly features: ShadingFeatures;
  readonly state: SurfaceState;
  readonly base: PhysicalBase;
  readonly scatter: PhysicalScatter;
  readonly tangent: PhysicalTangent;
  readonly sheen: PhysicalSheen;
  readonly coat: PhysicalCoat;
  readonly retro: SurfaceNode;
  readonly diffuseRough: SurfaceNode;
}

const widestChannel = (color: SurfaceNode): SurfaceNode => color.x.max(color.y).max(color.zz);

const widenRoughness = (features: ShadingFeatures, state: SurfaceState): SurfaceState => {
  const viewNormal = local(rotateToView(namedNode("vec3", "geomNormal")));
  const delta = local(tslDFdx(viewNormal).abs().max(tslDFdy(viewNormal).abs()));
  const spread = local(widestChannel(delta));
  const widen = (rough: SurfaceNode): SurfaceNode =>
    rough.assign(rough.max(MIN_ROUGHNESS).add(spread).min(WHOLE));
  widen(state.rough);
  if (features.clearcoat) {
    widen(state.coatRough);
  }
  return state;
};

const dielectric = (
  { features, material }: ShadingBodySpec,
  metal: SurfaceNode,
): Pick<PhysicalBase, "specBase" | "specF90"> => {
  if (!features.layered) {
    return { specBase: local(tslVec3(DIELECTRIC_F0)), specF90: local(tslFloat(WHOLE)) };
  }
  const ior = local(surfaceValue(material, "ior"));
  const color = surfaceValue(material, "specularColor");
  const intensity = local(surfaceValue(material, "specularIntensity"));
  const ratio = local(ior.sub(WHOLE).div(ior.add(WHOLE)));
  return {
    specBase: local(color.mul(ratio.mul(ratio)).min(WHOLE).mul(intensity)),
    specF90: local(tslMix(intensity, tslFloat(WHOLE), metal)),
  };
};

const physicalBase = (spec: ShadingBodySpec, state: SurfaceState): PhysicalBase => {
  const { metal, rough, viewDir } = state;
  const { specBase, specF90 } = dielectric(spec, metal);
  const specBlend = local(tslMix(specBase, surfaceColor(), metal));
  const dotNv = local(saturatedDot(shadedNormal(), viewDir));
  const dfg = dfgLookup(rough, dotNv);
  const gain = dfg.x.add(dfg.y).reciprocal().sub(WHOLE);
  return {
    specBase,
    specF90,
    specBlend,
    diffuseColor: local(surfaceColor().mul(metal.oneMinus())),
    dotNv,
    dfg,
    scatterBoost: local(specBlend.mul(gain).add(WHOLE)),
  };
};

const filmScatter = (
  { material }: ShadingBodySpec,
  base: PhysicalBase,
  metal: SurfaceNode,
): PhysicalScatter => {
  const { specBase, specF90, dotNv, dfg } = base;
  const amount = local(surfaceValue(material, "iridescence"));
  const layer = {
    eta2: local(surfaceValue(material, "iridescenceIor")),
    cosTheta: dotNv,
    thickness: local(filmThickness(material)),
  };
  const filmDielectric = filmFresnel({ ...layer, baseF0: specBase });
  const filmMetal = filmFresnel({ ...layer, baseF0: surfaceColor() });
  const scatter = (f0: SurfaceNode, fresnel: SurfaceNode): SurfaceNode => {
    const filmed = local(tslMix(f0, schlickToF0(fresnel, dotNv), amount));
    return envMultiScatter(filmed, specF90, dfg);
  };
  return {
    dielectric: scatter(specBase, filmDielectric),
    metal: scatter(surfaceColor(), filmMetal),
    film: local(tslMix(filmDielectric, filmMetal, metal)),
    filmAmount: amount,
  };
};

const physicalScatter = (
  spec: ShadingBodySpec,
  base: PhysicalBase,
  metal: SurfaceNode,
): PhysicalScatter => {
  if (spec.features.iridescence) {
    return filmScatter(spec, base, metal);
  }
  return {
    dielectric: envMultiScatter(base.specBase, base.specF90, base.dfg),
    metal: envMultiScatter(surfaceColor(), base.specF90, base.dfg),
    film: base.specBlend,
    filmAmount: metal,
  };
};

const sheenRoughness = (material: ShadingBodySpec["material"]): SurfaceNode => {
  const rough = surfaceValue(material, "sheenRoughness");
  if (Option.isSome(material.hooks.sheenRoughnessNode)) {
    return local(rough);
  }
  return local(rough.clamp(MIN_SHEEN_ROUGHNESS, WHOLE));
};

const physicalSheen = (
  { features, material }: ShadingBodySpec,
  dotNv: SurfaceNode,
): PhysicalSheen => {
  if (!features.sheen) {
    return { tint: dotNv, rough: dotNv, peak: dotNv, albedoV: dotNv, light: dotNv };
  }
  const tint = local(surfaceValue(material, "sheen"));
  const rough = sheenRoughness(material);
  return {
    tint,
    rough,
    peak: local(widestChannel(tint)),
    albedoV: sheenAlbedo(dotNv, rough),
    light: local(tslVec3(NOTHING)),
  };
};

const physicalCoat = (spec: ShadingBodySpec, state: SurfaceState): PhysicalCoat => {
  if (!spec.features.clearcoat) {
    return { normal: shadedNormal(), dotNv: state.rough, light: state.rough };
  }
  const normal = coatNormal(spec.material);
  return {
    normal,
    dotNv: local(saturatedDot(normal, state.viewDir)),
    light: local(tslVec3(NOTHING)),
  };
};

/** @hime5 effect-three.renderer.lighting.gated-amount */
type GatedAmount = "retroreflectivity" | "diffuseRoughness";

const enabledValue = (
  isEnabled: boolean,
  material: ShadingBodySpec["material"],
  name: GatedAmount,
): SurfaceNode => {
  if (!isEnabled) {
    return surfaceInput(name);
  }
  return local(tslSaturate(surfaceValue(material, name)));
};

export const openPhysical = (spec: ShadingBodySpec): PhysicalSurface => {
  const { features } = spec;
  const state = openSurface(spec);
  widenRoughness(features, state);
  const base = physicalBase(spec, state);
  return {
    features,
    state,
    base,
    scatter: physicalScatter(spec, base, state.metal),
    tangent: physicalTangent(spec, state),
    sheen: physicalSheen(spec, base.dotNv),
    coat: physicalCoat(spec, state),
    retro: enabledValue(features.retroreflection, spec.material, "retroreflectivity"),
    diffuseRough: enabledValue(features.diffuseRoughness, spec.material, "diffuseRoughness"),
  };
};
