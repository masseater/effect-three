import { ONE, ZERO } from "@effect-three/numbers";
import {
  textureSampleNode,
  tslAlphaHashThreshold,
  tslDiscard,
  tslExpr,
  tslFloat,
  tslIf,
  tslMix,
  tslPositionLocal,
  tslVec2,
  tslVec3,
  tslVec4,
} from "@effect-three/tsl/tsl";
import { Option } from "effect";

import type { MaterialDescriptor } from "#/types.ts";

import { cutDashes } from "./billboard.ts";
import { isOpaqueSurface } from "./shading-features.ts";
import { sampleMap, surfaceValue } from "./surface-maps.ts";
import {
  inlineColorHook,
  inlineHook,
  local,
  namedNode,
  outAlpha,
  shapeNode,
  surfaceInput,
} from "./surface-nodes.ts";
import type { SurfaceNode } from "./surface-nodes.ts";
import { isSingleChannelTexture } from "./texel-reads.ts";

const baseColor = (): SurfaceNode => namedNode("vec3", "baseColor");

const paintWith = (color: SurfaceNode): void => {
  if (color.type !== "vec4") {
    shapeNode(color, "vec3").toVar("baseColor");
    tslFloat(ONE).toVar("outAlpha");
    return;
  }
  const texel = local(color);
  texel.xyz.toVar("baseColor");
  texel.ww.toVar("outAlpha");
};

const paintBoundMap = (): void => {
  const mapUv = tslVec2(namedNode("vec2", "vUv"));
  const sampled = tslExpr(textureSampleNode("uAlbedoMap", mapUv)).toVar("texSample");
  const mapped = surfaceInput("hasAlbedoMap");
  const texRgb = tslMix(tslVec3(ONE), sampled.xyz, mapped);
  surfaceInput("baseColor").mul(texRgb).toVar("baseColor");
  tslMix(tslFloat(ONE), sampled.ww, mapped).toVar("outAlpha");
};

const mappedColor = (material: MaterialDescriptor, texel: SurfaceNode): SurfaceNode => {
  const color = surfaceInput("baseColor");
  if (isSingleChannelTexture(material.map)) {
    return tslVec4(color.mul(texel.x), ONE);
  }
  return tslVec4(color, ONE).mul(texel);
};

const paintSurface = (material: MaterialDescriptor): void => {
  const { colorNode } = material.hooks;
  if (Option.isSome(colorNode)) {
    paintWith(inlineColorHook(colorNode.value));
    return;
  }
  const texel = sampleMap(material, "map");
  if (Option.isSome(texel)) {
    paintWith(mappedColor(material, texel.value));
    return;
  }
  paintBoundMap();
};

const tintByVertex = ({ hooks }: MaterialDescriptor): void => {
  if (Option.isSome(hooks.vertexColorNode)) {
    const tint = local(inlineHook(hooks.vertexColorNode.value, "vec4"));
    baseColor().mulAssign(tint.xyz);
    outAlpha().mulAssign(tint.ww);
  }
};

const settleAlpha = (material: MaterialDescriptor): void => {
  const limit = local(surfaceValue(material, "alphaTest"));
  tslIf(limit.greaterThan(ZERO).and(outAlpha().lessThanEqual(limit)), tslDiscard);
  if (material.alphaHash) {
    const least = tslAlphaHashThreshold(tslPositionLocal());
    tslIf(outAlpha().lessThan(least), tslDiscard);
  }
  if (isOpaqueSurface(material)) {
    outAlpha().assign(ONE);
  }
};

export const baseBlock = (material: MaterialDescriptor): void => {
  const { maskNode } = material.hooks;
  if (Option.isSome(maskNode)) {
    tslIf(inlineHook(maskNode.value, "bool").not(), tslDiscard);
  }
  cutDashes(material);
  paintSurface(material);
  tintByVertex(material);
  outAlpha().mulAssign(surfaceValue(material, "opacity"));
  settleAlpha(material);
  tslVec4(baseColor(), outAlpha()).toVar("tsl_diffuseColor");
};
