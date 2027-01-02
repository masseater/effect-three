import { ONE } from "@effect-three/core/numbers";
import { Array as EffArray, Predicate } from "effect";

import { createBufferGeometryHandle } from "#/geometry/index.ts";
import type {
  BufferGeometryInput,
  FrustumTest,
  MutableBufferGeometry,
  MutableObject3D,
  ObjectCopySource,
  SceneNodeBaseOptions,
  SceneNodeKind,
} from "#/types.ts";

import { MutableObject3DBase } from "./mutable-object.ts";
import { geometrySphere, placedSphere } from "./object-sphere.ts";

/** @hime5 effect-three.scene.mutable-mesh.handle */
export interface MutableMesh extends MutableObject3D {
  geometry: MutableBufferGeometry;
  material: unknown;
  count: number;
  readonly clone: (recursive?: boolean) => MutableMesh;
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

export const copyMaterialSlot = (material: unknown): unknown => {
  if (EffArray.isArray(material)) {
    return [...material];
  }
  return material;
};

export class MutableMeshImpl extends MutableObject3DBase implements MutableMesh {
  public geometry: MutableBufferGeometry;
  public material: unknown;
  public count = ONE;

  public constructor(
    spec: Readonly<{
      kind: SceneNodeKind;
      geometry?: BufferGeometryInput;
      material: unknown;
      options: SceneNodeBaseOptions;
    }>,
  ) {
    super(spec.kind, spec.options);
    this.geometry = resolveSceneGeometry(spec.geometry);
    this.material = spec.material;
  }

  public override intersectsFrustum(frustum: FrustumTest): boolean {
    return frustum.intersectsSphere(placedSphere(geometrySphere(this.geometry), this.matrixWorld));
  }

  public override copy(source: ObjectCopySource, recursive = true): this {
    super.copy(source, recursive);
    if (source instanceof MutableMeshImpl) {
      this.material = copyMaterialSlot(source.material);
      this.geometry = source.geometry;
      this.count = source.count;
    }
    return this;
  }

  public override clone(recursive = true): MutableMesh {
    return new MutableMeshImpl({
      kind: this.kind,
      geometry: this.geometry,
      material: this.material,
      options: {},
    }).copy(this, recursive);
  }
}

export const createMesh = (
  geometry: BufferGeometryInput = {},
  material: unknown = "",
  options: SceneNodeBaseOptions = {},
): MutableMesh => new MutableMeshImpl({ kind: "mesh", geometry, material, options });
