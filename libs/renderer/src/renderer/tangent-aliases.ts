import { ONE, ZERO } from "@effect-three/numbers";
import { tslAttribute, tslCross, tslFloat, tslVec4 } from "@effect-three/tsl/tsl";
import { Option } from "effect";

import type { MaterialDescriptor } from "#/types.ts";

import { local, namedNode, surfaceInput, vertexInput } from "./surface-nodes.ts";
import type { SurfaceNode } from "./surface-nodes.ts";
import { attributeFrame, faceNormal, uvTangentFrame } from "./surface-normal.ts";
import type { RawFrame } from "./surface-normal.ts";

/** @hime5 effect-three.renderer.tangent-aliases.tangent-aliases */
type TangentAliases = Readonly<Record<string, () => SurfaceNode>>;

const turnBy = (matrix: SurfaceNode, direction: SurfaceNode): SurfaceNode =>
  matrix.mul(tslVec4(direction, ZERO)).xyz;

export const vertexTangents = (
  viewNormal: () => SurfaceNode,
  sideSign: () => SurfaceNode,
): TangentAliases => {
  const attribute = tslAttribute("tangent", "vec4");
  const along = (): SurfaceNode => {
    const placed = turnBy(namedNode("mat4", "modelMat"), attribute.xyz);
    return turnBy(vertexInput("view"), placed).normalize();
  };
  return {
    tsl_tangentView: () => along().mul(sideSign()),
    tsl_bitangentView: () =>
      tslCross(viewNormal(), along()).mul(attribute.ww).normalize().mul(sideSign()),
  };
};

const scaledAxes = ({
  tangent,
  bitangent,
  scale,
}: RawFrame): Readonly<{ along: SurfaceNode; across: SurfaceNode }> => ({
  along: turnBy(surfaceInput("view"), local(tangent.mul(scale))),
  across: turnBy(surfaceInput("view"), local(bitangent.mul(scale))),
});

const derived = (): ReturnType<typeof scaledAxes> => scaledAxes(uvTangentFrame(faceNormal()));

export const surfaceTangents = (material: MaterialDescriptor): TangentAliases => {
  const sign = namedNode("float", "faceSign");
  const facing = (): ReturnType<typeof scaledAxes> => {
    const frame = attributeFrame(material, sign, Option.none()).pipe(
      Option.match({
        onNone: () => uvTangentFrame(faceNormal()),
        onSome: (found) => ({ ...found, scale: tslFloat(ONE) }),
      }),
    );
    return scaledAxes(frame);
  };
  return {
    tsl_tangentView: () => facing().along,
    tsl_bitangentView: () => facing().across,
    tsl_tangentViewFrame: () => derived().along.mul(sign),
    tsl_bitangentViewFrame: () => derived().across.mul(sign),
  };
};
