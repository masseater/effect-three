import {
  tslExpr,
  tslTexture,
  tslTextureSize,
  tslVarying,
  tslVec2,
  tslVec3,
} from "@effect-three/tsl/tsl";

import type { MaterialDescriptor } from "#/types.ts";

import { vertexInput } from "./surface-nodes.ts";
import type { NodeInput, SurfaceNode } from "./surface-nodes.ts";

type SidedMaterial = Pick<MaterialDescriptor, "side">;

const behindName = ({ side }: SidedMaterial): string => {
  if (side === "back") {
    return "tsl_viewport_back_texture";
  }
  return "tsl_viewport_front_texture";
};

export const sampleBehind = (
  material: SidedMaterial,
  place: SurfaceNode,
  level: NodeInput,
): SurfaceNode => tslExpr(tslTexture(behindName(material), place, level));

export const behindSize = (material: SidedMaterial, level: SurfaceNode): SurfaceNode => {
  const size = tslTextureSize(behindName(material), level);
  return tslExpr(tslVec2(size));
};

/** @hime5 effect-three.renderer.transmission-source.columns */
const COLUMNS = { first: 0, second: 1, third: 2 } as const;

const columnLength = (name: keyof typeof COLUMNS): SurfaceNode =>
  vertexInput("model").element(COLUMNS[name]).xyz.length();

export const modelScale = (): SurfaceNode => {
  const lengths = tslVec3(columnLength("first"), columnLength("second"), columnLength("third"));
  return tslExpr(tslVarying(lengths, "v_modelScale"));
};
