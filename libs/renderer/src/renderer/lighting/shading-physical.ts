import { NOTHING, WHOLE } from "@effect-three/numbers";
import { tslIf, tslMix, tslReflect, tslVec3 } from "@effect-three/tsl/tsl";

import { local, surfaceInput } from "#/renderer/surface-nodes/index.ts";
import type { SurfaceNode } from "#/renderer/surface-nodes/index.ts";

import { DIELECTRIC_F0, openPhysical } from "./physical-surface.ts";
import type { PhysicalSurface } from "./physical-surface.ts";
import { addAreaLight } from "./shading-area.ts";
import { environmentReader } from "./shading-environment.ts";
import {
  INV_PI,
  dfgLookup,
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
  ggxAnisotropicLobe,
  sheenAlbedo,
  sheenLobe,
} from "./shading-layer-functions.ts";
import {
  eachArea,
  eachLight,
  eachSky,
  finishSurface,
  overBackdrop,
  shadedNormal,
  surfaceColor,
  whenLit,
} from "./shading-surface.ts";
import type { ShadedLight, ShadingBodySpec } from "./shading-surface.ts";
import { seeThrough } from "./shading-transmission.ts";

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
  const fresnel = schlick(tslVec3(DIELECTRIC_F0), WHOLE, dotVh);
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

const gatherRadiance = (surface: PhysicalSurface, spec: ShadingBodySpec): PhysicalRadiance => {
  const ambient = surfaceInput("ambient").mul(INV_PI);
  const radiance = { base: local(ambient), coat: local(ambient) };
  eachSky((light) => {
    addRadiance(surface, radiance, (lookup) => hemiRadiance(lookup, light));
  });
  tslIf(surfaceInput("environment").x.greaterThan(NOTHING), () => {
    addRadiance(surface, radiance, environmentReader(spec.material));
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

const indirectLight = (surface: PhysicalSurface, spec: ShadingBodySpec): IndirectLight => {
  const radiance = gatherRadiance(surface, spec);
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
  const fresnel = schlick(tslVec3(DIELECTRIC_F0), WHOLE, coat.dotNv);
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

const diffuseThrough = (
  surface: PhysicalSurface,
  spec: ShadingBodySpec,
): ((diffuse: SurfaceNode) => SurfaceNode) => {
  if (!surface.features.transmission) {
    return (diffuse) => overBackdrop(spec, diffuse);
  }
  const { base, state } = surface;
  const reflected = base.specBlend.mul(base.dfg.x).add(base.specF90.mul(base.dfg.y));
  const seen = seeThrough(spec, { rough: state.rough, diffuse: base.diffuseColor, reflected });
  return (diffuse) => tslMix(diffuse, seen.color, seen.amount);
};

export const shadePhysical = (spec: ShadingBodySpec): void => {
  const surface = openPhysical(spec);
  const { state } = surface;
  const settle = diffuseThrough(surface, spec);
  eachLight(spec, (light) => {
    whenLit(light, () => {
      addDirectLight(surface, light);
    });
  });
  if (spec.hasAreaLights) {
    eachArea((light) => {
      addAreaLight(surface, light);
    });
  }
  const indirect = indirectLight(surface, spec);
  const diffuse = settle(state.directDiffuse.add(indirect.diffuse));
  const color = finishSurface(diffuse.add(state.directSpecular).add(indirect.specular));
  layerOver(surface, color, indirect.coat);
};
