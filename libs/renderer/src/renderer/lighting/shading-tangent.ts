import { NOTHING, WHOLE } from "@effect-three/numbers";
import { tslCross, tslFloat, tslMix, tslSaturate, tslSelect, tslVec2 } from "@effect-three/tsl/tsl";
import { Option, Predicate } from "effect";

import {
  anisotropyValue,
  attributeFrame,
  faceNormal,
  fromView,
  inlineHook,
  local,
  namedNode,
  sampleMap,
  surfaceInput,
  tangentNormal,
  unpackTexel,
  uvTangentFrame,
} from "#/renderer/surface-nodes/index.ts";
import type { RawFrame, SurfaceNode } from "#/renderer/surface-nodes/index.ts";
import type { MaterialDescriptor } from "#/types.ts";

import { shadedNormal } from "./shading-surface.ts";
import type { ShadingBodySpec, SurfaceState } from "./shading-surface.ts";

/** @hime5 effect-three.renderer.shading-physical.tangent */
export interface PhysicalTangent {
  readonly alphaTangent: SurfaceNode;
  readonly tangent: SurfaceNode;
  readonly bitangent: SurfaceNode;
  readonly radianceNormal: SurfaceNode;
}

export const coatNormal = (material: MaterialDescriptor): SurfaceNode => {
  const { clearcoatNormalNode } = material.hooks;
  if (Option.isSome(clearcoatNormalNode)) {
    return local(fromView(inlineHook(clearcoatNormalNode.value, "vec3")));
  }
  return Option.match(sampleMap(material, "clearcoatNormalMap"), {
    onNone: faceNormal,
    onSome: (texel) =>
      tangentNormal(material, unpackTexel(texel), surfaceInput("clearcoatNormalScale")),
  });
};

const stretchFrame = (material: MaterialDescriptor): RawFrame => {
  const bent = shadedNormal();
  const axes = attributeFrame(material, namedNode("float", "faceSign"), Option.some(bent));
  if (Option.isSome(axes)) {
    return { ...axes.value, scale: tslFloat(WHOLE) };
  }
  const isMapped =
    Option.isNone(material.hooks.normalNode) && Predicate.isNotUndefined(material.normalMap);
  if (isMapped && material.normalMapType === "tangent-space") {
    return uvTangentFrame(faceNormal(), bent);
  }
  return uvTangentFrame(bent);
};

const turnFrame = (
  frame: RawFrame,
  dir: SurfaceNode,
): Readonly<{ tangent: SurfaceNode; bitangent: SurfaceNode }> => {
  const along = frame.tangent.mul(dir.x).add(frame.bitangent.mul(dir.y));
  const across = frame.bitangent.mul(dir.x).sub(frame.tangent.mul(dir.y));
  return { tangent: local(along.mul(frame.scale)), bitangent: local(across.mul(frame.scale)) };
};

const bentNormal = (
  bitangent: SurfaceNode,
  { rough, viewDir }: SurfaceState,
  amount: SurfaceNode,
): SurfaceNode => {
  const bent = tslCross(tslCross(bitangent, viewDir), bitangent).normalize();
  const keep = local(amount.mul(rough.oneMinus()).oneMinus());
  const weight = keep.mul(keep).mul(keep).mul(keep);
  return local(tslMix(bent, shadedNormal(), weight).normalize());
};

const stretchedTangent = ({ material }: ShadingBodySpec, state: SurfaceState): PhysicalTangent => {
  const { rough } = state;
  const strength = local(anisotropyValue(material));
  const reach = local(strength.length());
  const dir = local(tslSelect(reach.equal(NOTHING), tslVec2(WHOLE, NOTHING), strength.div(reach)));
  const amount = local(tslSaturate(reach));
  const turned = turnFrame(stretchFrame(material), dir);
  return {
    ...turned,
    alphaTangent: local(tslMix(rough.mul(rough), tslFloat(WHOLE), amount.mul(amount))),
    radianceNormal: bentNormal(turned.bitangent, state, amount),
  };
};

export const physicalTangent = (spec: ShadingBodySpec, state: SurfaceState): PhysicalTangent => {
  const norm = shadedNormal();
  if (spec.features.anisotropy) {
    return stretchedTangent(spec, state);
  }
  return { alphaTangent: state.rough, tangent: norm, bitangent: norm, radianceNormal: norm };
};
