import { NOTHING } from "@effect-three/numbers";
import { tslCross, tslExpr, tslVarying, tslVec3, tslVec4 } from "@effect-three/tsl/tsl";
import { Option } from "effect";

import type { MaterialDescriptor } from "#/types.ts";

import { inlineColorHook, local, namedNode } from "./surface-nodes.ts";
import type { SurfaceNode } from "./surface-nodes.ts";

/** @hime5 effect-three.renderer.tangent-frame.axes */
export interface TangentAxes {
  readonly tangent: SurfaceNode;
  readonly bitangent: SurfaceNode;
}

const placedTangent = (attribute: SurfaceNode): SurfaceNode =>
  namedNode("mat4", "modelMat").mul(tslVec4(attribute.xyz, NOTHING)).xyz;

const tangentVarying = (attribute: SurfaceNode): SurfaceNode => {
  const along = tslVec3(placedTangent(attribute));
  return tslExpr(tslVarying(along, "v_tangent"));
};

const bitangentVarying = (attribute: SurfaceNode): SurfaceNode => {
  const along = placedTangent(attribute).normalize();
  const normal = namedNode("vec3", "worldNormal");
  const across = tslCross(normal, along).mul(attribute.ww);
  return tslExpr(tslVarying(tslVec3(across), "v_bitangent"));
};

const tangentAttribute = (material: MaterialDescriptor): Option.Option<SurfaceNode> =>
  material.hooks.tangentNode.pipe(Option.map(inlineColorHook));

export const tangentVaryings = (material: MaterialDescriptor): readonly SurfaceNode[] =>
  Option.match(tangentAttribute(material), {
    onNone: () => [],
    onSome: (attribute) => [attribute, tangentVarying(attribute), bitangentVarying(attribute)],
  });

export const attributeFrame = (
  material: MaterialDescriptor,
  sign: SurfaceNode,
  bent: Option.Option<SurfaceNode>,
): Option.Option<TangentAxes> =>
  Option.map(tangentAttribute(material), (attribute) => {
    const smooth = tangentVarying(attribute).normalize();
    if (material.flatShading) {
      const facing = Option.getOrElse(bent, () => namedNode("vec3", "faceNormal"));
      const across = tslCross(facing, smooth).mul(attribute.ww).normalize();
      return { tangent: local(smooth), bitangent: local(across) };
    }
    const tangent = local(smooth.mul(sign));
    const across = Option.match(bent, {
      onNone: () => bitangentVarying(attribute),
      onSome: (facing) => tslCross(facing, tangent).mul(attribute.ww),
    });
    return { tangent, bitangent: local(across.normalize().mul(sign)) };
  });
