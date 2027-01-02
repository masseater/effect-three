import { ZERO } from "@effect-three/core/numbers";
import { tslCross, tslExpr, tslVarying, tslVec3, tslVec4 } from "@effect-three/tsl/tsl";
import { Option, Predicate } from "effect";

import type { MaterialDescriptor } from "#/types.ts";

import { inlineColorHook, local, namedNode } from "./surface-nodes.ts";
import type { SurfaceNode } from "./surface-nodes.ts";

/** @hime5 effect-three.renderer.tangent-frame.axes */
export interface TangentAxes {
  readonly tangent: SurfaceNode;
  readonly bitangent: SurfaceNode;
}

const placedTangent = (attribute: SurfaceNode): SurfaceNode =>
  namedNode("mat4", "modelMat").mul(tslVec4(attribute.xyz, ZERO)).xyz;

const tangentVarying = (attribute: SurfaceNode): SurfaceNode => {
  const along = tslVec3(placedTangent(attribute));
  return tslExpr(tslVarying(along, "v_tangent"));
};

const bitangentVarying = (attribute: SurfaceNode): SurfaceNode => {
  const along = placedTangent(attribute).normalize();
  const across = tslCross(namedNode("vec3", "worldNormal"), along).mul(attribute.ww);
  return tslExpr(tslVarying(tslVec3(across), "v_bitangent"));
};

const readsTangent = ({
  kind,
  normalMap,
  normalMapType,
  clearcoatNormalMap,
  anisotropy,
  hooks,
}: MaterialDescriptor): boolean =>
  (Predicate.isNotUndefined(normalMap) && normalMapType === "tangent-space") ||
  (kind === "physical" &&
    (Predicate.isNotUndefined(clearcoatNormalMap) ||
      anisotropy > ZERO ||
      Option.isSome(hooks.anisotropyNode)));

const tangentAttribute = (material: MaterialDescriptor): Option.Option<SurfaceNode> =>
  material.hooks.tangentNode.pipe(
    Option.filter(() => readsTangent(material)),
    Option.map(inlineColorHook),
  );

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
