import { NOTHING, TWICE, WHOLE } from "@effect-three/numbers";
import {
  tslBitangentView,
  tslCameraViewMatrix,
  tslCross,
  tslDFdx,
  tslDFdy,
  tslExpr,
  tslFloat,
  tslInverseSqrt,
  tslNormalView,
  tslNormalWorld,
  tslSelect,
  tslTexture,
  tslTextureUv,
  tslTransformNormalByInverseViewMatrix,
  tslUnpackNormal,
  tslUv,
  tslVec2,
  tslVec3,
  tslVec4,
} from "@effect-three/tsl/tsl";
import { Option, Predicate } from "effect";

import { isPairTexture } from "#/renderer/material-hooks/index.ts";
import type { MaterialDescriptor } from "#/types.ts";

import { hasShaderIdent } from "./material-tsl-light-bindings.ts";
import { rotateByModel, sampleMap } from "./surface-maps.ts";
import { inlineHook, local, namedNode, surfaceInput } from "./surface-nodes.ts";
import type { SurfaceNode } from "./surface-nodes.ts";
import { attributeFrame } from "./tangent-frame.ts";

/** @hime5 effect-three.renderer.surface-normal.min-determinant */
const MIN_DETERMINANT = 1e-30;

const surfacePosition = (): SurfaceNode => namedNode("vec3", "vWorldPos");

export const faceNormal = (): SurfaceNode => namedNode("vec3", "faceNormal");

export const normalNode = (): SurfaceNode => namedNode("vec3", "norm");

const faceSign = (side: MaterialDescriptor["side"]): SurfaceNode => {
  if (side === "double") {
    return tslSelect(surfaceInput("frontFacing"), tslFloat(WHOLE), -WHOLE);
  }
  if (side === "back") {
    return tslFloat(-WHOLE);
  }
  return tslFloat(WHOLE);
};

export const geometryBlock = (material: MaterialDescriptor): void => {
  const position = namedNode("vec3", "vWorldPos");
  if (material.flatShading) {
    const facet = tslCross(tslDFdx(position), tslDFdy(position)).normalize();
    const flatNormal = facet.toVar("geomNormal");
    tslFloat(WHOLE).toVar("faceSign");
    flatNormal.toVar("faceNormal");
    return;
  }
  const sign = faceSign(material.side).toVar("faceSign");
  const smooth = namedNode("vec3", "vNormal").normalize().toVar("geomNormal");
  smooth.mul(sign).toVar("faceNormal");
};

/** @hime5 effect-three.renderer.surface-normal.raw-frame */
export interface RawFrame {
  readonly tangent: SurfaceNode;
  readonly bitangent: SurfaceNode;
  readonly scale: SurfaceNode;
}

const frameScale = (tangent: SurfaceNode, bitangent: SurfaceNode): SurfaceNode => {
  const size = local(tangent.dot(tangent).max(bitangent.dot(bitangent)));
  const inverse = namedNode("float", "faceSign").mul(tslInverseSqrt(size.max(MIN_DETERMINANT)));
  return local(tslSelect(size.equal(NOTHING), NOTHING, inverse));
};

const perpendiculars = (facing: SurfaceNode): Readonly<{ dx: SurfaceNode; dy: SurfaceNode }> => {
  const along = tslDFdx(surfacePosition());
  const across = tslDFdy(surfacePosition());
  return { dx: local(tslCross(facing, along)), dy: local(tslCross(across, facing)) };
};

export const uvTangentFrame = (facing: SurfaceNode, leaning = facing): RawFrame => {
  const { dx: perpDx, dy: perpDy } = perpendiculars(facing);
  const uvDx = local(tslDFdx(namedNode("vec2", "vUv")));
  const uvDy = local(tslDFdy(namedNode("vec2", "vUv")));
  const tangent = local(perpDy.mul(uvDx.x).add(perpDx.mul(uvDy.x)));
  const bitangent = local(perpDy.mul(uvDx.y).add(perpDx.mul(uvDy.y)));
  const leant = perpendiculars(leaning).dy.mul(uvDx.x).add(perpDx.mul(uvDy.x));
  return { tangent: local(leant), bitangent, scale: frameScale(tangent, bitangent) };
};

const towardSurface = (frame: RawFrame, facing: SurfaceNode, texel: SurfaceNode): SurfaceNode => {
  const across = frame.tangent.mul(texel.x).add(frame.bitangent.mul(texel.y));
  return across.mul(frame.scale).add(facing.mul(texel.zz)).normalize();
};

export const tangentNormal = (
  material: MaterialDescriptor,
  texel: SurfaceNode,
  scale: SurfaceNode,
): SurfaceNode => {
  const facing = faceNormal();
  let strength = scale;
  if (material.flatShading) {
    strength = scale.mul(faceSign(material.side));
  }
  const bent = tslVec3(texel.xy.mul(strength), texel.zz);
  const axes = attributeFrame(material, namedNode("float", "faceSign"), Option.none());
  const frame = Option.match(axes, {
    onNone: () => uvTangentFrame(facing),
    onSome: (found) => ({ ...found, scale: tslFloat(WHOLE) }),
  });
  return local(towardSurface(frame, facing, local(bent)));
};

export const unpackTexel = (texel: SurfaceNode): SurfaceNode =>
  local(texel.xyz.mul(TWICE).sub(WHOLE));

const readNormalMap = (material: MaterialDescriptor, texel: SurfaceNode): SurfaceNode => {
  const unpacked = unpackTexel(texel);
  if (material.normalMapType === "object-space") {
    const facing = local(unpacked.mul(faceSign(material.side)));
    return local(rotateByModel(facing).normalize());
  }
  if (isPairTexture(material.normalMap)) {
    return tangentNormal(
      material,
      local(tslUnpackNormal(unpacked.xy)),
      surfaceInput("normalScale"),
    );
  }
  return tangentNormal(material, unpacked, surfaceInput("normalScale"));
};

const bumpSlope = (texture: NonNullable<MaterialDescriptor["bumpMap"]>): SurfaceNode => {
  const height = (coord: SurfaceNode): SurfaceNode => {
    const place = tslTextureUv(texture, coord);
    return local(tslExpr(tslTexture(texture, place)).x);
  };
  const coord = local(tslUv());
  const here = height(coord);
  const along = height(coord.add(tslDFdx(coord))).sub(here);
  const across = height(coord.add(tslDFdy(coord))).sub(here);
  return local(tslVec2(along, across).mul(surfaceInput("bumpScale")));
};

const readBumpMap = (texture: NonNullable<MaterialDescriptor["bumpMap"]>): SurfaceNode => {
  const facing = faceNormal();
  const slope = bumpSlope(texture);
  const sigmaX = local(tslDFdx(surfacePosition()).normalize());
  const sigmaY = local(tslDFdy(surfacePosition()).normalize());
  const perpY = local(tslCross(sigmaY, facing));
  const perpX = local(tslCross(facing, sigmaX));
  const turn = tslSelect(surfaceInput("frontFacing"), tslFloat(WHOLE), -WHOLE);
  const area = local(sigmaX.dot(perpY).mul(turn));
  const climb = perpY.mul(slope.x).add(perpX.mul(slope.y)).mul(area.sign());
  return local(area.abs().mul(facing).sub(climb).normalize());
};

const mappedNormal = (material: MaterialDescriptor): Option.Option<SurfaceNode> => {
  if (material.kind === "basic") {
    return Option.none();
  }
  const texel = sampleMap(material, "normalMap");
  if (Option.isSome(texel)) {
    return Option.some(readNormalMap(material, texel.value));
  }
  return Option.fromUndefinedOr(material.bumpMap).pipe(
    Option.filter(() => !material.wireframe),
    Option.map(readBumpMap),
  );
};

export const fromView = (viewNormal: SurfaceNode): SurfaceNode =>
  tslTransformNormalByInverseViewMatrix(viewNormal, tslCameraViewMatrix());

export const normalBlock = (material: MaterialDescriptor): void => {
  const norm = faceNormal().toVar("norm");
  const { normalNode: hook } = material.hooks;
  if (Option.isSome(hook)) {
    norm.assign(fromView(inlineHook(hook.value, "vec3")));
    return;
  }
  const mapped = mappedNormal(material);
  if (Option.isSome(mapped)) {
    norm.assign(mapped.value);
  }
};

const bendsNormal = ({ hooks, normalMap, bumpMap }: MaterialDescriptor): boolean =>
  Option.isSome(hooks.normalNode) ||
  Predicate.isNotUndefined(normalMap) ||
  Predicate.isNotUndefined(bumpMap);

const syncBitangent = (material: MaterialDescriptor): void => {
  const axes = attributeFrame(material, namedNode("float", "faceSign"), Option.some(normalNode()));
  if (Option.isSome(axes)) {
    const across = surfaceInput("view").mul(tslVec4(axes.value.bitangent, NOTHING));
    tslBitangentView().assign(across.xyz);
  }
};

export const syncNormalBlock = (material: MaterialDescriptor, corpus: string): void => {
  if (hasShaderIdent(corpus, "tsl_bitangentView")) {
    syncBitangent(material);
  }
  if (!bendsNormal(material)) {
    return;
  }
  if (hasShaderIdent(corpus, "tsl_normalWorld")) {
    tslNormalWorld().assign(normalNode());
  }
  if (hasShaderIdent(corpus, "tsl_normalView")) {
    tslNormalView().assign(tslCameraViewMatrix().transformDirection(normalNode()));
  }
};
