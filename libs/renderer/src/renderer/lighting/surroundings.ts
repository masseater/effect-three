import { NOTHING, WHOLE } from "@effect-three/numbers";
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

import { environmentSource } from "#/renderer/frame-state/index.ts";
import {
  inlineHook,
  local,
  specularStrength,
  surfaceInput,
} from "#/renderer/surface-nodes/index.ts";
import type { SurfaceNode } from "#/renderer/surface-nodes/index.ts";
import type { MaterialDescriptor } from "#/types.ts";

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
  const towards = tslVec4(bend(view).normalize(), NOTHING);
  const turned = local(surfaceInput("envRotation").mul(towards).xyz);
  const flip = tslVec3(surfaceInput("environment").zz, WHOLE, WHOLE);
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
