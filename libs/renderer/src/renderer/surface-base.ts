import { ONE, ZERO } from "@effect-three/core/numbers";
import {
  textureSampleNode,
  tslCameraViewMatrix,
  tslCross,
  tslDFdx,
  tslDFdy,
  tslDiscard,
  tslExpr,
  tslFloat,
  tslIf,
  tslMix,
  tslNormalView,
  tslNormalWorld,
  tslSelect,
  tslTransformNormalByInverseViewMatrix,
  tslVec2,
  tslVec3,
  tslVec4,
} from "@effect-three/tsl/tsl";
import { Option } from "effect";

import type { MaterialDescriptor } from "#/types.ts";

import { hasShaderIdent } from "./material-tsl-light-bindings.ts";
import { isOpaqueSurface } from "./shading-features.ts";
import {
  inlineColorHook,
  inlineHook,
  namedNode,
  outAlpha,
  shapeNode,
  surfaceInput,
} from "./surface-nodes.ts";
import type { SurfaceNode } from "./surface-nodes.ts";

const baseColor = (): SurfaceNode => namedNode("vec3", "baseColor");

const normalNode = (): SurfaceNode => namedNode("vec3", "norm");

const faceSign = (side: MaterialDescriptor["side"]): SurfaceNode => {
  if (side === "double") {
    return tslSelect(surfaceInput("frontFacing"), tslFloat(ONE), -ONE);
  }
  if (side === "back") {
    return tslFloat(-ONE);
  }
  return tslFloat(ONE);
};

export const geometryBlock = (material: MaterialDescriptor): void => {
  const position = namedNode("vec3", "vWorldPos");
  if (material.flatShading) {
    const facet = tslCross(tslDFdx(position), tslDFdy(position)).normalize();
    const flatNormal = facet.toVar("geomNormal");
    tslFloat(ONE).toVar("faceSign");
    flatNormal.toVar("faceNormal");
    return;
  }
  const sign = faceSign(material.side).toVar("faceSign");
  const smooth = namedNode("vec3", "vNormal").normalize().toVar("geomNormal");
  smooth.mul(sign).toVar("faceNormal");
};

export const normalBlock = ({ hooks }: MaterialDescriptor): void => {
  const norm = namedNode("vec3", "faceNormal").toVar("norm");
  if (Option.isSome(hooks.normalNode)) {
    const viewNormal = inlineHook(hooks.normalNode.value, "vec3");
    norm.assign(tslTransformNormalByInverseViewMatrix(viewNormal, tslCameraViewMatrix()));
  }
};

export const syncNormalBlock = (material: MaterialDescriptor, corpus: string): void => {
  if (Option.isNone(material.hooks.normalNode)) {
    return;
  }
  if (hasShaderIdent(corpus, "tsl_normalWorld")) {
    tslNormalWorld().assign(normalNode());
  }
  if (hasShaderIdent(corpus, "tsl_normalView")) {
    tslNormalView().assign(tslCameraViewMatrix().transformDirection(normalNode()));
  }
};

const openAlbedo = (): SurfaceNode => {
  const mapUv = tslVec2(namedNode("vec2", "vUv"));
  const sampled = tslExpr(textureSampleNode("uAlbedoMap", mapUv)).toVar("texSample");
  const mapped = surfaceInput("hasAlbedoMap");
  const texAlpha = tslMix(tslFloat(ONE), sampled.ww, mapped).toVar("texAlpha");
  surfaceInput("opacity").mul(texAlpha).toVar("outAlpha");
  const texRgb = tslMix(tslVec3(ONE), sampled.xyz, mapped);
  surfaceInput("baseColor").mul(texRgb).toVar("baseColor");
  return texAlpha;
};

const applyColor = (color: SurfaceNode): SurfaceNode => {
  if (color.type !== "vec4") {
    baseColor().assign(shapeNode(color, "vec3"));
    outAlpha().assign(surfaceInput("opacity"));
    return tslFloat(ONE);
  }
  const nodeColor = color.toVar("nodeColor");
  baseColor().assign(nodeColor.xyz);
  outAlpha().assign(nodeColor.ww.mul(surfaceInput("opacity")));
  return nodeColor.ww;
};

const overrideColor = (material: MaterialDescriptor, texAlpha: SurfaceNode): SurfaceNode =>
  Option.match(material.hooks.colorNode, {
    onNone: () => texAlpha,
    onSome: (hook) => applyColor(inlineColorHook(hook)),
  });

const settleAlpha = (material: MaterialDescriptor): void => {
  const limit = surfaceInput("alphaTest");
  tslIf(limit.greaterThan(ZERO).and(outAlpha().lessThanEqual(limit)), tslDiscard);
  if (isOpaqueSurface(material)) {
    outAlpha().assign(ONE);
  }
};

export const baseBlock = (material: MaterialDescriptor): void => {
  const { maskNode, opacityNode } = material.hooks;
  const texAlpha = openAlbedo();
  if (Option.isSome(maskNode)) {
    tslIf(inlineHook(maskNode.value, "bool").not(), tslDiscard);
  }
  const alpha = overrideColor(material, texAlpha);
  if (Option.isSome(opacityNode)) {
    outAlpha().assign(alpha.mul(inlineHook(opacityNode.value, "float")));
  }
  settleAlpha(material);
  tslVec4(baseColor(), outAlpha()).toVar("tsl_diffuseColor");
};
