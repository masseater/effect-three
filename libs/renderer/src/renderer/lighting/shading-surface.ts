import { MIDPOINT, NOTHING, WHOLE, W_OFFSET, Z_OFFSET } from "@effect-three/numbers";
import {
  indexNode,
  intNode,
  tslCameraPosition,
  tslCameraProjectionMatrix,
  tslCameraViewMatrix,
  tslCameraWorldMatrix,
  tslExpr,
  tslFloat,
  tslIf,
  tslInt,
  tslLoop,
  tslMax,
  tslMix,
  tslSelect,
  tslVec3,
  tslVec4,
  varRefNode,
} from "@effect-three/tsl/tsl";
import { Array as EffArray, Option, pipe } from "effect";

import type { CustomLightNodeSpec, SurfaceNode } from "#/renderer/surface-nodes/index.ts";
import {
  inlineHook,
  lightMapValue,
  namedNode,
  occlusionValue,
  surfaceInput,
  surfaceValue,
} from "#/renderer/surface-nodes/index.ts";
import type { MaterialDescriptor } from "#/types.ts";

import { environmentReader } from "./shading-environment.ts";
import type { ShadingFeatures } from "./shading-features.ts";
import { lightAttenuation, lightPath, saturatedDot } from "./shading-functions.ts";
import type { LightRecord } from "./shading-functions.ts";

export { blendSurroundings } from "./surroundings.ts";
export { packDepth } from "./shading-depth.ts";

/** @hime5 effect-three.renderer.shading-surface.spec */
export interface ShadingBodySpec {
  readonly material: MaterialDescriptor;
  readonly features: ShadingFeatures;
  readonly hasAreaLights: boolean;
  readonly customLights: readonly CustomLightNodeSpec[];
  readonly lightShadows: readonly CustomLightNodeSpec[];
}

export const worldPosition = (): SurfaceNode => namedNode("vec3", "vWorldPos");

export const shadedNormal = (): SurfaceNode => namedNode("vec3", "norm");

export const surfaceColor = (): SurfaceNode => namedNode("vec3", "baseColor");

export const rotateToView = (vec: SurfaceNode): SurfaceNode =>
  tslCameraViewMatrix().mul(tslVec4(vec, NOTHING)).xyz;

export const viewDirection = (): SurfaceNode => {
  const perspectiveCorner = tslCameraProjectionMatrix().element(W_OFFSET).ww;
  return tslSelect(
    perspectiveCorner.equal(WHOLE),
    tslCameraWorldMatrix().element(Z_OFFSET).xyz.normalize(),
    tslCameraPosition().sub(worldPosition()).normalize(),
  ).toVar("viewDir");
};

/** @hime5 effect-three.renderer.shading-surface.state */
export interface SurfaceState {
  readonly viewDir: SurfaceNode;
  readonly rough: SurfaceNode;
  readonly metal: SurfaceNode;
  readonly coatVal: SurfaceNode;
  readonly coatRough: SurfaceNode;
  readonly aoFactor: SurfaceNode;
  readonly emissive: SurfaceNode;
  readonly directDiffuse: SurfaceNode;
  readonly directSpecular: SurfaceNode;
  readonly irradiance: SurfaceNode;
}

type SurfaceValues = Omit<SurfaceState, "directDiffuse" | "directSpecular" | "irradiance">;

const surfaceValues = (material: MaterialDescriptor): SurfaceValues => ({
  viewDir: viewDirection(),
  rough: surfaceValue(material, "roughness").toVar("rough"),
  metal: surfaceValue(material, "metalness").toVar("metal"),
  coatVal: surfaceValue(material, "clearcoat").toVar("coatVal"),
  coatRough: surfaceValue(material, "clearcoatRoughness").toVar("coatRough"),
  aoFactor: occlusionValue(material).toVar("aoFactor"),
  emissive: surfaceValue(material, "emissive").toVar("emissiveCol"),
});

const lightField = (field: string, name: string, index: SurfaceNode): SurfaceNode =>
  tslExpr(
    indexNode("vec4", varRefNode("vec4", `uLights.${field}`), {
      type: "int",
      ast: index.ast,
    }),
  ).toVar(name);

/** @hime5 effect-three.renderer.shading-surface.sky */
interface SkyLight {
  readonly up: SurfaceNode;
  readonly sky: SurfaceNode;
  readonly ground: SurfaceNode;
}

/** @hime5 effect-three.renderer.shading-surface.area */
export interface AreaLight {
  readonly color: SurfaceNode;
  readonly corners: readonly [SurfaceNode, SurfaceNode, SurfaceNode, SurfaceNode];
}

const eachInGroup = (
  start: SurfaceNode,
  count: SurfaceNode,
  visit: (index: SurfaceNode) => void,
): SurfaceNode => {
  tslLoop({ start, end: tslInt(start.add(count)), name: "idx" }, ({ index }) => {
    visit(index);
  });
  return start;
};

export const eachSky = (visit: (light: SkyLight) => void): SurfaceNode => {
  const start = tslInt(surfaceInput("directCount").add(surfaceInput("areaCount")));
  eachInGroup(start, surfaceInput("skyCount"), (index) => {
    visit({
      up: lightField("lightPosType", "skyUp", index).xyz,
      sky: lightField("lightColorInt", "skyColor", index).xyz,
      ground: lightField("lightDirDecay", "groundColor", index).xyz,
    });
  });
  return start;
};

export const eachArea = (visit: (light: AreaLight) => void): SurfaceNode =>
  eachInGroup(surfaceInput("directCount"), surfaceInput("areaCount"), (index) => {
    const center = lightField("lightPosType", "areaCenter", index).xyz;
    const across = lightField("lightDirDecay", "areaAcross", index).xyz;
    const along = lightField("lightSpotParams", "areaAlong", index).xyz;
    visit({
      color: lightField("lightColorInt", "areaColor", index).xyz,
      corners: [
        center.add(across).sub(along),
        center.sub(across).sub(along),
        center.sub(across).add(along),
        center.add(across).add(along),
      ],
    });
  });

const gatherIrradiance = ({ features, material }: ShadingBodySpec): SurfaceNode => {
  const norm = shadedNormal();
  const irradiance = surfaceInput("ambient").toVar("irradiance");
  eachSky(({ up, ground, sky }) => {
    irradiance.addAssign(tslMix(ground, sky, norm.dot(up).mul(MIDPOINT).add(MIDPOINT)));
  });
  const baked = lightMapValue(material);
  if (Option.isSome(baked)) {
    irradiance.addAssign(baked.value);
  }
  if (features.environment) {
    tslIf(surfaceInput("environment").x.greaterThan(NOTHING), () => {
      const lookup = { direction: norm, normal: norm, rough: tslFloat(WHOLE) };
      irradiance.addAssign(environmentReader(material)(lookup).mul(Math.PI));
    });
  }
  return irradiance;
};

export const openSurface = (spec: ShadingBodySpec): SurfaceState => ({
  ...surfaceValues(spec.material),
  directDiffuse: tslVec3(NOTHING).toVar("directDiffuse"),
  directSpecular: tslVec3(NOTHING).toVar("directSpecular"),
  irradiance: gatherIrradiance(spec),
});

/** @hime5 effect-three.renderer.shading-surface.light */
export interface ShadedLight {
  readonly record: LightRecord;
  readonly direction: SurfaceNode;
  readonly dotNl: SurfaceNode;
  readonly atten: SurfaceNode;
  readonly shadow: SurfaceNode;
  readonly color: SurfaceNode;
}

const readLight = (index: SurfaceNode): LightRecord => ({
  posType: lightField("lightPosType", "posType", index),
  colorInt: lightField("lightColorInt", "colorInt", index),
  dirDecay: lightField("lightDirDecay", "dirDecay", index),
  spotParams: lightField("lightSpotParams", "spotParams", index),
});

const scaleBySlot = (
  target: SurfaceNode,
  index: SurfaceNode,
  nodes: Readonly<{
    entries: readonly CustomLightNodeSpec[];
    read: (hook: CustomLightNodeSpec["node"]) => SurfaceNode;
  }>,
): void => {
  for (const entry of nodes.entries) {
    const slot = tslExpr(intNode(entry.slot));
    tslIf(index.equal(slot), () => {
      target.mulAssign(nodes.read(entry.node));
    });
  }
};

const lightStrength = (
  { customLights }: ShadingBodySpec,
  record: ReturnType<typeof readLight>,
  { index, path }: Readonly<{ index: SurfaceNode; path: ReturnType<typeof lightPath> }>,
): ReturnType<typeof lightAttenuation> => {
  const atten = lightAttenuation(record, path);
  const tints = pipe(
    customLights,
    EffArray.filter(({ isTint }) => isTint === true),
  );
  const strengths = pipe(
    customLights,
    EffArray.filter(({ isTint }) => isTint !== true),
  );
  scaleBySlot(atten, index, {
    entries: strengths,
    read: (hook) => tslMax(NOTHING, inlineHook(hook, "float")),
  });
  scaleBySlot(record.colorInt, index, {
    entries: tints,
    read: (hook) => tslVec4(inlineHook(hook, "vec3"), WHOLE),
  });
  return atten;
};

const shadeLight = (spec: ShadingBodySpec, index: SurfaceNode): ShadedLight => {
  const record = readLight(index);
  const path = lightPath(record.posType);
  const dotNl = saturatedDot(shadedNormal(), path.direction).toVar("nDotL");
  const atten = lightStrength(spec, record, { index, path });
  const shadow = tslFloat(WHOLE).toVar("lightShadow");
  scaleBySlot(shadow, index, {
    entries: spec.lightShadows,
    read: (hook) => inlineHook(hook, "float"),
  });
  const color = record.colorInt.xyz.mul(atten.mul(shadow)).toVar("lightColor");
  return { record, direction: path.direction, dotNl, atten, shadow, color };
};

export const eachLight = (
  spec: ShadingBodySpec,
  contribute: (light: ShadedLight) => void,
): ShadingBodySpec => {
  tslLoop({ end: surfaceInput("directCount"), name: "idx" }, ({ index }) => {
    contribute(shadeLight(spec, index));
  });
  return spec;
};

export const whenLit = (light: ShadedLight, body: () => void): void => {
  tslIf(light.color.abs().dot(tslVec3(WHOLE)).greaterThan(NOTHING), body);
};

export const overBackdrop = (
  { material: { hooks } }: ShadingBodySpec,
  diffuse: SurfaceNode,
): SurfaceNode => {
  if (Option.isNone(hooks.backdropNode)) {
    return diffuse;
  }
  const backdrop = inlineHook(hooks.backdropNode.value, "vec3");
  return Option.match(hooks.backdropAlphaNode, {
    onNone: () => backdrop,
    onSome: (alpha) => tslMix(diffuse, backdrop, inlineHook(alpha, "float")),
  });
};

export const finishSurface = (color: SurfaceNode): SurfaceNode => color.toVar("litColor");
