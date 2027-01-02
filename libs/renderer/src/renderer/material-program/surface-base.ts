import { NOTHING, WHOLE } from "@effect-three/numbers";
import {
  textureSampleNode,
  tslAlphaHashThreshold,
  tslDiscard,
  tslExpr,
  tslFloat,
  tslFwidth,
  tslIf,
  tslMix,
  tslPositionLocal,
  tslSmoothstep,
  tslVec2,
  tslVec3,
  tslVec4,
} from "@effect-three/tsl/tsl";
import { Array as EffArray, Option } from "effect";

import { isSingleChannelTexture } from "#/renderer/material-hooks/index.ts";
import { isOpaqueMaterial as isOpaqueSurface } from "#/renderer/material-transparency.ts";
import {
  cutDashes,
  inlineColorHook,
  inlineHook,
  local,
  namedNode,
  outAlpha,
  sampleMap,
  shapeNode,
  surfaceInput,
  surfaceValue,
} from "#/renderer/surface-nodes/index.ts";
import type { SurfaceNode } from "#/renderer/surface-nodes/index.ts";
import type { MaterialDescriptor } from "#/types.ts";

const baseColor = (): SurfaceNode => namedNode("vec3", "baseColor");

const paintWith = (color: SurfaceNode): void => {
  if (color.type !== "vec4") {
    shapeNode(color, "vec3").toVar("baseColor");
    tslFloat(WHOLE).toVar("outAlpha");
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
  const texRgb = tslMix(tslVec3(WHOLE), sampled.xyz, mapped);
  surfaceInput("baseColor").mul(texRgb).toVar("baseColor");
  tslMix(tslFloat(WHOLE), sampled.ww, mapped).toVar("outAlpha");
};

const mappedColor = (material: MaterialDescriptor, texel: SurfaceNode): SurfaceNode => {
  const color = surfaceInput("baseColor");
  if (isSingleChannelTexture(material.map)) {
    return tslVec4(color.mul(texel.x), WHOLE);
  }
  return tslVec4(color, WHOLE).mul(texel);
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

const cutByAlpha = (material: MaterialDescriptor): void => {
  const limit = local(surfaceValue(material, "alphaTest"));
  if (!material.alphaToCoverage) {
    tslIf(limit.greaterThan(NOTHING).and(outAlpha().lessThanEqual(limit)), tslDiscard);
    return;
  }
  const faded = limit.add(tslFwidth(outAlpha()));
  const softened = local(tslSmoothstep(limit, faded, outAlpha()));
  tslIf(limit.greaterThan(NOTHING), () => {
    outAlpha().assign(softened);
    tslIf(outAlpha().lessThanEqual(NOTHING), tslDiscard);
  });
};

const settleAlpha = (material: MaterialDescriptor): void => {
  cutByAlpha(material);
  if (material.alphaHash) {
    const least = tslAlphaHashThreshold(tslPositionLocal());
    tslIf(outAlpha().lessThan(least), tslDiscard);
  }
  if (Option.isSome(material.hooks.clipAlphaNode)) {
    outAlpha().mulAssign(inlineHook(material.hooks.clipAlphaNode.value, "float"));
    tslIf(outAlpha().lessThanEqual(NOTHING), tslDiscard);
  }
  if (isOpaqueSurface(material)) {
    outAlpha().assign(WHOLE);
  }
};

const keepMasked = ({ hooks }: MaterialDescriptor): void => {
  for (const kept of EffArray.getSomes([hooks.clipNode, hooks.maskNode])) {
    tslIf(inlineHook(kept, "bool").not(), tslDiscard);
  }
};

const nameCoverage = ({ hooks }: MaterialDescriptor): void => {
  if (Option.isSome(hooks.coverageNode)) {
    inlineHook(hooks.coverageNode.value, "float").toVar("tsl_coverage");
    return;
  }
  tslFloat(NOTHING).toVar("tsl_coverage");
};

export const baseBlock = (material: MaterialDescriptor): void => {
  nameCoverage(material);
  keepMasked(material);
  cutDashes(material);
  paintSurface(material);
  tintByVertex(material);
  outAlpha().mulAssign(surfaceValue(material, "opacity"));
  settleAlpha(material);
  tslVec4(baseColor(), outAlpha()).toVar("tsl_diffuseColor");
};
