import { ONE, ZERO } from "@effect-three/core/numbers";
import {
  cubeTextureNode,
  tslExpr,
  tslMix,
  tslReflect,
  tslRefract,
  tslVec3,
  tslVec4,
} from "@effect-three/tsl/tsl";
import { Option } from "effect";

import type { MaterialDescriptor } from "#/types.ts";

import { environmentSource } from "./material-environment.ts";
import { envRadiance } from "./shading-functions.ts";
import type { RadianceLookup } from "./shading-functions.ts";
import { specularStrength } from "./surface-maps.ts";
import { inlineHook, local, surfaceInput } from "./surface-nodes.ts";
import type { SurfaceNode } from "./surface-nodes.ts";

export const environmentReader = (
  material: MaterialDescriptor,
): ((lookup: RadianceLookup) => SurfaceNode) => {
  const { node } = environmentSource(material);
  if (Option.isNone(node)) {
    return envRadiance;
  }
  const intensity = surfaceInput("environment").x;
  return () => local(inlineHook(node.value, "vec3").mul(intensity));
};

/** @hime5 effect-three.renderer.shading-environment.view */
interface SurroundingsView {
  readonly incoming: SurfaceNode;
  readonly normal: SurfaceNode;
  readonly refracts: boolean;
}

const bend = ({ incoming, normal, refracts }: SurroundingsView): SurfaceNode => {
  if (refracts) {
    return tslRefract(incoming, normal, surfaceInput("refractionRatio"));
  }
  return tslReflect(incoming, normal);
};

const sampleSurroundings = (view: SurroundingsView): SurfaceNode => {
  const towards = tslVec4(bend(view).normalize(), ZERO);
  const turned = local(surfaceInput("envRotation").mul(towards).xyz);
  const flip = tslVec3(surfaceInput("environment").zz, ONE, ONE);
  const place = tslVec3(turned.mul(flip));
  return local(tslExpr(cubeTextureNode("uEnvMap", place)).xyz);
};

/** @hime5 effect-three.renderer.shading-environment.combine */
const COMBINE: Readonly<
  Record<
    MaterialDescriptor["combine"],
    (color: SurfaceNode, seen: SurfaceNode, amount: SurfaceNode) => SurfaceNode
  >
> = {
  multiply: (color, seen, amount) => tslMix(color, color.mul(seen), amount),
  mix: (color, seen, amount) => tslMix(color, seen, amount),
  add: (color, seen, amount) => color.add(seen.mul(amount)),
};

export const blendSurroundings = (
  material: MaterialDescriptor,
  color: SurfaceNode,
  view: SurroundingsView,
): SurfaceNode => {
  const seen = Option.match(environmentSource(material).node, {
    onNone: () => sampleSurroundings(view),
    onSome: (node) => inlineHook(node, "vec3"),
  });
  const amount = local(specularStrength(material).mul(surfaceInput("environment").ww));
  return COMBINE[material.combine](local(color), seen, amount);
};
