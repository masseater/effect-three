import { HALF, ONE, ZERO } from "@effect-three/core/numbers";
import {
  tslDFdx,
  tslDFdy,
  tslFloat,
  tslIf,
  tslMix,
  tslReflect,
  tslSaturate,
  tslVec3,
} from "@effect-three/tsl/tsl";
import { Option } from "effect";

import type { ShadingFeatures } from "./shading-features.ts";
import {
  INV_PI,
  MIN_ROUGHNESS,
  dfgLookup,
  envMultiScatter,
  envRadiance,
  ggxLobe,
  hemiRadiance,
  multiBounceOcclusion,
  saturatedDot,
  schlick,
  specularOcclusion,
} from "./shading-functions.ts";
import type { RadianceLookup } from "./shading-functions.ts";
import {
  brdfEon,
  eonAlbedo,
  filmFresnel,
  ggxAnisotropicLobe,
  schlickToF0,
  sheenAlbedo,
  sheenLobe,
} from "./shading-layer-functions.ts";
import {
  eachLight,
  finishSurface,
  openSurface,
  rotateToView,
  shadedNormal,
  surfaceColor,
  whenLit,
} from "./shading-surface.ts";
import type { ShadedLight, ShadingBodySpec, SurfaceState } from "./shading-surface.ts";
import { coatNormal, physicalTangent } from "./shading-tangent.ts";
import type { PhysicalTangent } from "./shading-tangent.ts";
import { filmThickness, surfaceValue } from "./surface-maps.ts";
import { local, namedNode, surfaceInput } from "./surface-nodes.ts";
import type { SurfaceNode } from "./surface-nodes.ts";

/** @hime5 effect-three.renderer.shading-physical.dielectric-f0 */
const DIELECTRIC_F0 = 0.04;

/** @hime5 effect-three.renderer.shading-physical.min-sheen-roughness */
const MIN_SHEEN_ROUGHNESS = 0.0001;

/** @hime5 effect-three.renderer.shading-physical.base */
interface PhysicalBase {
  readonly specBase: SurfaceNode;
  readonly specF90: SurfaceNode;
  readonly specBlend: SurfaceNode;
  readonly diffuseColor: SurfaceNode;
  readonly dotNv: SurfaceNode;
  readonly dfg: SurfaceNode;
  readonly scatterBoost: SurfaceNode;
}

/** @hime5 effect-three.renderer.shading-physical.scatter */
interface PhysicalScatter {
  readonly dielectric: SurfaceNode;
  readonly metal: SurfaceNode;
  readonly film: SurfaceNode;
  readonly filmAmount: SurfaceNode;
}

/** @hime5 effect-three.renderer.shading-physical.sheen */
interface PhysicalSheen {
  readonly tint: SurfaceNode;
  readonly rough: SurfaceNode;
  readonly peak: SurfaceNode;
  readonly albedoV: SurfaceNode;
  readonly light: SurfaceNode;
}

/** @hime5 effect-three.renderer.shading-physical.coat */
interface PhysicalCoat {
  readonly normal: SurfaceNode;
  readonly dotNv: SurfaceNode;
  readonly light: SurfaceNode;
}

/** @hime5 effect-three.renderer.shading-physical.surface */
interface PhysicalSurface {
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

const widenRoughness = (features: ShadingFeatures, state: SurfaceState): void => {
  const viewNormal = local(rotateToView(namedNode("vec3", "geomNormal")));
  const delta = local(tslDFdx(viewNormal).abs().max(tslDFdy(viewNormal).abs()));
  const spread = local(widestChannel(delta));
  const widen = (rough: SurfaceNode): SurfaceNode =>
    rough.assign(rough.max(MIN_ROUGHNESS).add(spread).min(ONE));
  widen(state.rough);
  if (features.clearcoat) {
    widen(state.coatRough);
  }
};

const dielectric = (
  { features, material }: ShadingBodySpec,
  metal: SurfaceNode,
): Pick<PhysicalBase, "specBase" | "specF90"> => {
  if (!features.layered) {
    return { specBase: local(tslVec3(DIELECTRIC_F0)), specF90: local(tslFloat(ONE)) };
  }
  const ior = local(surfaceValue(material, "ior"));
  const color = surfaceValue(material, "specularColor");
  const intensity = local(surfaceValue(material, "specularIntensity"));
  const ratio = local(ior.sub(ONE).div(ior.add(ONE)));
  return {
    specBase: local(color.mul(ratio.mul(ratio)).min(ONE).mul(intensity)),
    specF90: local(tslMix(intensity, tslFloat(ONE), metal)),
  };
};

const physicalBase = (spec: ShadingBodySpec, state: SurfaceState): PhysicalBase => {
  const { metal, rough, viewDir } = state;
  const { specBase, specF90 } = dielectric(spec, metal);
  const specBlend = local(tslMix(specBase, surfaceColor(), metal));
  const dotNv = local(saturatedDot(shadedNormal(), viewDir));
  const dfg = dfgLookup(rough, dotNv);
  const gain = dfg.x.add(dfg.y).reciprocal().sub(ONE);
  return {
    specBase,
    specF90,
    specBlend,
    diffuseColor: local(surfaceColor().mul(metal.oneMinus())),
    dotNv,
    dfg,
    scatterBoost: local(specBlend.mul(gain).add(ONE)),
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
  return local(rough.clamp(MIN_SHEEN_ROUGHNESS, ONE));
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
    light: local(tslVec3(ZERO)),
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
    light: local(tslVec3(ZERO)),
  };
};

const enabledValue = (
  isEnabled: boolean,
  material: ShadingBodySpec["material"],
  name: "retroreflectivity" | "diffuseRoughness",
): SurfaceNode => {
  if (!isEnabled) {
    return surfaceInput(name);
  }
  return local(tslSaturate(surfaceValue(material, name)));
};

const openPhysical = (spec: ShadingBodySpec): PhysicalSurface => {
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

/** @hime5 effect-three.renderer.shading-physical.view-lobe */
interface ViewLobe {
  readonly specular: SurfaceNode;
  readonly fresnel: SurfaceNode;
}

const lobeStrength = (
  surface: PhysicalSurface,
  light: ShadedLight,
  dirs: Readonly<{ view: SurfaceNode; half: SurfaceNode }>,
): SurfaceNode => {
  const norm = shadedNormal();
  const { tangent, state, features } = surface;
  if (features.anisotropy) {
    const project = (vec: SurfaceNode): SurfaceNode =>
      local(tslVec3(tangent.tangent.dot(vec), tangent.bitangent.dot(vec), norm.dot(vec)));
    return ggxAnisotropicLobe(state.rough, tangent.alphaTangent, {
      light: project(light.direction),
      view: project(dirs.view),
      half: project(dirs.half),
    });
  }
  return ggxLobe(state.rough, {
    dotNl: light.dotNl,
    dotNv: saturatedDot(norm, dirs.view),
    dotNh: saturatedDot(norm, dirs.half),
  });
};

const viewLobe = (surface: PhysicalSurface, light: ShadedLight, view: SurfaceNode): ViewLobe => {
  const { base, scatter, features } = surface;
  const half = local(light.direction.add(view).normalize());
  const dotVh = local(saturatedDot(view, half));
  let tinted = schlick(base.specBlend, base.specF90, dotVh);
  if (features.iridescence) {
    tinted = tslMix(tinted, scatter.film, scatter.filmAmount);
  }
  return {
    specular: local(tinted.mul(lobeStrength(surface, light, { view, half }))),
    fresnel: local(schlick(base.specBase, base.specF90, dotVh)),
  };
};

const blendedLobe = (surface: PhysicalSurface, light: ShadedLight): ViewLobe => {
  const { viewDir } = surface.state;
  const mirrored = viewLobe(surface, light, viewDir);
  if (!surface.features.retroreflection) {
    return mirrored;
  }
  const retroDir = local(tslReflect(viewDir.negate(), shadedNormal()));
  const returned = viewLobe(surface, light, retroDir);
  return {
    specular: tslMix(mirrored.specular, returned.specular, surface.retro),
    fresnel: tslMix(mirrored.fresnel, returned.fresnel, surface.retro),
  };
};

const addSheenLight = (
  surface: PhysicalSurface,
  light: ShadedLight,
  incoming: SurfaceNode,
): void => {
  const { sheen, base, state } = surface;
  const half = light.direction.add(state.viewDir).normalize();
  const dots = {
    dotNl: light.dotNl,
    dotNv: base.dotNv,
    dotNh: saturatedDot(shadedNormal(), half),
  };
  sheen.light.addAssign(incoming.mul(sheen.tint).mul(sheenLobe(sheen.rough, dots)));
  const albedo = sheen.albedoV.max(sheenAlbedo(light.dotNl, sheen.rough));
  incoming.mulAssign(sheen.peak.mul(albedo).oneMinus());
};

const addCoatLight = (surface: PhysicalSurface, light: ShadedLight): void => {
  const { coat, state } = surface;
  const half = local(light.direction.add(state.viewDir).normalize());
  const dotNl = local(saturatedDot(coat.normal, light.direction));
  const dotVh = local(saturatedDot(state.viewDir, half));
  const lobe = ggxLobe(state.coatRough, {
    dotNl,
    dotNv: coat.dotNv,
    dotNh: saturatedDot(coat.normal, half),
  });
  const fresnel = schlick(tslVec3(DIELECTRIC_F0), ONE, dotVh);
  coat.light.addAssign(light.color.mul(dotNl).mul(fresnel).mul(lobe));
};

const directDiffuseBrdf = (surface: PhysicalSurface, light: ShadedLight): SurfaceNode => {
  const { base, state, features } = surface;
  if (!features.diffuseRoughness) {
    return base.diffuseColor.mul(INV_PI);
  }
  const rough = surface.diffuseRough;
  const dots = {
    dotNl: light.dotNl,
    dotNv: base.dotNv,
    dotLv: light.direction.dot(state.viewDir),
  };
  return brdfEon(surfaceColor(), rough, dots).mul(state.metal.oneMinus());
};

const addDirectLight = (surface: PhysicalSurface, light: ShadedLight): void => {
  const { features, state, base } = surface;
  const incoming = light.color.mul(light.dotNl).toVar("lightIrradiance");
  if (features.sheen) {
    addSheenLight(surface, light, incoming);
  }
  if (features.clearcoat) {
    addCoatLight(surface, light);
  }
  const lobe = blendedLobe(surface, light);
  const diffuse = directDiffuseBrdf(surface, light).mul(lobe.fresnel.oneMinus());
  state.directDiffuse.addAssign(incoming.mul(diffuse));
  state.directSpecular.addAssign(incoming.mul(lobe.specular).mul(base.scatterBoost));
};

/** @hime5 effect-three.renderer.shading-physical.radiance */
interface PhysicalRadiance {
  readonly base: SurfaceNode;
  readonly coat: SurfaceNode;
}

const addRadiance = (
  surface: PhysicalSurface,
  radiance: PhysicalRadiance,
  read: (lookup: RadianceLookup) => SurfaceNode,
): void => {
  const { features, state, coat } = surface;
  const mirror = (facing: SurfaceNode, rough: SurfaceNode): SurfaceNode =>
    read({ direction: tslReflect(state.viewDir.negate(), facing), normal: facing, rough });
  const normal = surface.tangent.radianceNormal;
  let along = mirror(normal, state.rough);
  if (features.retroreflection) {
    const returned = read({ direction: state.viewDir, normal, rough: state.rough });
    along = tslMix(along, returned, surface.retro);
  }
  radiance.base.addAssign(along);
  if (features.clearcoat) {
    radiance.coat.addAssign(mirror(coat.normal, state.coatRough));
  }
};

const gatherRadiance = (surface: PhysicalSurface): PhysicalRadiance => {
  const ambient = surfaceInput("ambient").mul(INV_PI);
  const radiance = { base: local(ambient), coat: local(ambient) };
  tslIf(surfaceInput("hasHemi").greaterThan(HALF), () => {
    addRadiance(surface, radiance, hemiRadiance);
  });
  tslIf(surfaceInput("environment").x.greaterThan(ZERO), () => {
    addRadiance(surface, radiance, envRadiance);
  });
  return radiance;
};

const indirectDiffuseBrdf = (surface: PhysicalSurface): SurfaceNode => {
  const { features, state, base } = surface;
  if (!features.diffuseRoughness) {
    return base.diffuseColor.mul(INV_PI);
  }
  const rough = surface.diffuseRough;
  const scale = state.metal.oneMinus().mul(INV_PI);
  return eonAlbedo(surfaceColor(), rough, base.dotNv).mul(scale);
};

/** @hime5 effect-three.renderer.shading-physical.indirect */
interface IndirectLight {
  readonly diffuse: SurfaceNode;
  readonly specular: SurfaceNode;
  readonly coat: SurfaceNode;
}

const indirectSheen = ({ state, sheen }: PhysicalSurface): SurfaceNode => {
  const glow = state.irradiance.mul(state.aoFactor).mul(sheen.tint);
  sheen.light.addAssign(glow.mul(sheen.albedoV.mul(INV_PI)));
  return local(sheen.peak.mul(sheen.albedoV).oneMinus());
};

const indirectDiffuse = (surface: PhysicalSurface): SurfaceNode => {
  const { state, base, scatter } = surface;
  const bounced = state.irradiance.mul(multiBounceOcclusion(state.aoFactor, base.diffuseColor));
  const passed = indirectDiffuseBrdf(surface).mul(scatter.dielectric.oneMinus());
  return bounced.mul(passed).toVar("indirectDiffuse");
};

const occludedSpecular = ({ state, base }: PhysicalSurface): SurfaceNode => {
  const occlusion = local(specularOcclusion(base.dotNv, state.aoFactor, state.rough));
  return multiBounceOcclusion(occlusion, base.specBlend);
};

const indirectLight = (surface: PhysicalSurface): IndirectLight => {
  const radiance = gatherRadiance(surface);
  const diffuse = indirectDiffuse(surface);
  const reflected = tslMix(surface.scatter.dielectric, surface.scatter.metal, surface.state.metal);
  const specular = radiance.base.mul(reflected).toVar("indirectSpecular");
  if (surface.features.sheen) {
    const kept = indirectSheen(surface);
    diffuse.mulAssign(kept);
    specular.mulAssign(kept);
  }
  specular.mulAssign(occludedSpecular(surface));
  return { diffuse, specular, coat: radiance.coat };
};

const applyCoat = (surface: PhysicalSurface, color: SurfaceNode, radiance: SurfaceNode): void => {
  const { coat, state } = surface;
  const dfg = dfgLookup(state.coatRough, coat.dotNv);
  const occlusion = specularOcclusion(coat.dotNv, state.aoFactor, state.coatRough);
  const reflected = dfg.x.mul(DIELECTRIC_F0).add(dfg.y).mul(occlusion);
  coat.light.addAssign(radiance.mul(reflected));
  const fresnel = schlick(tslVec3(DIELECTRIC_F0), ONE, coat.dotNv);
  const kept = fresnel.mul(state.coatVal).oneMinus();
  color.assign(color.mul(kept).add(coat.light.mul(state.coatVal)));
};

const layerOver = (surface: PhysicalSurface, color: SurfaceNode, coat: SurfaceNode): void => {
  const { features, state, sheen } = surface;
  if (features.clearcoat) {
    applyCoat(surface, color, coat);
  }
  if (features.sheen) {
    color.addAssign(sheen.light);
  }
  color.addAssign(state.emissive);
};

export const shadePhysical = (spec: ShadingBodySpec): void => {
  const surface = openPhysical(spec);
  const { state } = surface;
  eachLight(spec, (light) => {
    whenLit(light, () => {
      addDirectLight(surface, light);
    });
  });
  const indirect = indirectLight(surface);
  const direct = state.directDiffuse.add(state.directSpecular);
  const color = finishSurface(direct.add(indirect.diffuse).add(indirect.specular));
  layerOver(surface, color, indirect.coat);
};
