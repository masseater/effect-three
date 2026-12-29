import { Predicate } from "effect";

import { createBufferGeometryHandle } from "#/geometry/index.ts";
import type {
  BufferGeometryInput,
  MutableBufferGeometry,
  MutableObject3D,
  SceneNodeBaseOptions,
} from "#/types.ts";

import { MutableObject3DBase } from "./mutable-object.ts";

/** @hime5 effect-three.scene.mutable-mesh.handle */
export interface MutableMesh extends MutableObject3D {
  geometry: MutableBufferGeometry;
  material: unknown;
}

export const resolveSceneGeometry = (input?: BufferGeometryInput): MutableBufferGeometry => {
  if (Predicate.isUndefined(input)) {
    return createBufferGeometryHandle();
  }
  if ("getHandle" in input) {
    return input.getHandle();
  }
  return createBufferGeometryHandle(input);
};

class MutableMeshImpl extends MutableObject3DBase implements MutableMesh {
  public geometry: MutableBufferGeometry;
  public material: unknown;

  public constructor(
    spec: Readonly<{
      kind: "mesh" | "line-segments";
      geometry?: BufferGeometryInput;
      material: unknown;
      options: SceneNodeBaseOptions;
    }>,
  ) {
    super(spec.kind, spec.options);
    this.geometry = resolveSceneGeometry(spec.geometry);
    this.material = spec.material;
  }
}

export const createMesh = (
  geometry: BufferGeometryInput = {},
  material: unknown = "",
  options: SceneNodeBaseOptions = {},
): MutableMesh => new MutableMeshImpl({ kind: "mesh", geometry, material, options });

export const createLineSegments = (
  geometry: BufferGeometryInput = {},
  material: unknown = "",
  options: SceneNodeBaseOptions = {},
): MutableMesh => new MutableMeshImpl({ kind: "line-segments", geometry, material, options });
