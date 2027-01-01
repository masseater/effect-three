import { HALF, ONE, THREE, TWO, ZERO } from "@effect-three/core/numbers";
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
import { Option } from "effect";

import type { MaterialDescriptor } from "#/types.ts";

import type { CustomLightNodeSpec } from "./material-tsl-light-bindings.ts";
import { environmentReader } from "./shading-environment.ts";
import type { ShadingFeatures } from "./shading-features.ts";
import { lightAttenuation, lightPath, saturatedDot } from "./shading-functions.ts";
import type { LightRecord } from "./shading-functions.ts";
import { lightMapValue, occlusionValue, surfaceValue } from "./surface-maps.ts";
import { inlineHook, namedNode, surfaceInput } from "./surface-nodes.ts";
import type { SurfaceNode } from "./surface-nodes.ts";

export { packDepth } from "./shading-depth.ts";
export { blendSurroundings } from "./shading-environment.ts";

/** @hime5 effect-three.renderer.shading-surface.spec */
export interface ShadingBodySpec {
  readonly material: MaterialDescriptor;
  readonly features: ShadingFeatures;
  readonly maxLights: number;
  readonly customLights: readonly CustomLightNodeSpec[];
  readonly lightShadows: readonly CustomLightNodeSpec[];
}

export const worldPosition = (): SurfaceNode => namedNode("vec3", "vWorldPos");

export const shadedNormal = (): SurfaceNode => namedNode("vec3", "norm");

export const surfaceColor = (): SurfaceNode => namedNode("vec3", "baseColor");

export const rotateToView = (vec: SurfaceNode): SurfaceNode =>
  tslCameraViewMatrix().mul(tslVec4(vec, ZERO)).xyz;

export const viewDirection = (): SurfaceNode => {
  const perspectiveCorner = tslCameraProjectionMatrix().element(THREE).ww;
  return tslSelect(
    perspectiveCorner.equal(ONE),
    tslCameraWorldMatrix().element(TWO).xyz.normalize(),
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

const gatherIrradiance = ({ features, material }: ShadingBodySpec): SurfaceNode => {
  const norm = shadedNormal();
  const irradiance = surfaceInput("ambient").toVar("irradiance");
  tslIf(surfaceInput("hasHemi").greaterThan(HALF), () => {
    const weight = norm.dot(surfaceInput("hemiDir")).mul(HALF).add(HALF);
    irradiance.addAssign(tslMix(surfaceInput("hemiGround"), surfaceInput("hemiSky"), weight));
  });
  const baked = lightMapValue(material);
  if (Option.isSome(baked)) {
    irradiance.addAssign(baked.value);
  }
  if (features.environment) {
    tslIf(surfaceInput("environment").x.greaterThan(ZERO), () => {
      const lookup = { direction: norm, normal: norm, rough: tslFloat(ONE) };
      irradiance.addAssign(environmentReader(material)(lookup).mul(Math.PI));
    });
  }
  return irradiance;
};

export const openSurface = (spec: ShadingBodySpec): SurfaceState => ({
  ...surfaceValues(spec.material),
  directDiffuse: tslVec3(ZERO).toVar("directDiffuse"),
  directSpecular: tslVec3(ZERO).toVar("directSpecular"),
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

const lightField = (field: string, name: string, index: SurfaceNode): SurfaceNode =>
  tslExpr(
    indexNode("vec4", varRefNode("vec4", `uLights.${field}`), {
      type: "int",
      ast: index.ast,
    }),
  ).toVar(name);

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
    bound: (value: SurfaceNode) => SurfaceNode;
  }>,
): void => {
  for (const entry of nodes.entries) {
    const slot = tslExpr(intNode(entry.slot));
    tslIf(index.equal(slot), () => {
      target.mulAssign(nodes.bound(inlineHook(entry.node, "float")));
    });
  }
};

const shadeLight = (spec: ShadingBodySpec, index: SurfaceNode): ShadedLight => {
  const record = readLight(index);
  const path = lightPath(record.posType);
  const dotNl = saturatedDot(shadedNormal(), path.direction).toVar("nDotL");
  const atten = lightAttenuation(record, path);
  scaleBySlot(atten, index, {
    entries: spec.customLights,
    bound: (value) => tslMax(ZERO, value),
  });
  const shadow = tslFloat(ONE).toVar("lightShadow");
  scaleBySlot(shadow, index, { entries: spec.lightShadows, bound: (value) => value });
  const color = record.colorInt.xyz.mul(atten.mul(shadow)).toVar("lightColor");
  return { record, direction: path.direction, dotNl, atten, shadow, color };
};

export const eachLight = (
  spec: ShadingBodySpec,
  contribute: (light: ShadedLight) => void,
): void => {
  const count = tslInt(surfaceInput("lightCount").min(tslInt(spec.maxLights)));
  tslLoop({ end: count, name: "idx" }, ({ index }) => {
    contribute(shadeLight(spec, index));
  });
};

export const whenLit = (light: ShadedLight, body: () => void): void => {
  tslIf(light.color.abs().dot(tslVec3(ONE)).greaterThan(ZERO), body);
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
