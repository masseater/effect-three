import { STEP } from "@effect-three/numbers";
import { Array as EffArray, Option, Record as EffRecord } from "effect";

import { bufferGeometry, mergeGroups, remapAttribute } from "#/geometry/index.ts";
import { createGroup, createMesh } from "#/scene/index.ts";
import type {
  BufferAttribute,
  BufferGeometryInput,
  GeometryGroup,
  MutableBufferGeometry,
  MutableMat4,
  MutableObject3D,
  ObjectCopySource,
} from "#/types.ts";

/** @hime5 effect-three.scene-tools.split-meshes.painted-shape */
interface PaintedShape {
  readonly geometry: Pick<MutableBufferGeometry, "getHandle" | "toDescriptor">;
  readonly material: unknown;
}

/** @hime5 effect-three.scene-tools.split-meshes.instance-places */
interface InstancePlaces {
  readonly count: number;
  readonly getMatrixAt: (index: number, target: Pick<MutableMat4, "elements">) => unknown;
}

export const createMultiMaterialObject = (
  geometry: BufferGeometryInput,
  materials: readonly unknown[],
): MutableObject3D =>
  createGroup().add(
    ...EffArray.map((material: unknown) => createMesh(geometry, material))(materials),
  );

export const createMeshesFromInstancedMesh = (
  source: ObjectCopySource & PaintedShape & InstancePlaces,
): MutableObject3D => {
  const group = createGroup();
  for (let index = 0; index < source.count; index += STEP) {
    const mesh = createMesh(source.geometry, source.material);
    source.getMatrixAt(index, mesh.matrix);
    mesh.matrix.decompose(mesh.position, mesh.quaternion, mesh.scale);
    group.add(mesh);
  }
  group.copy(source);
  group.updateMatrixWorld();
  return group;
};

export const createMeshesFromMultiMaterialMesh = (
  source: ObjectCopySource & PaintedShape,
): Option.Option<MutableObject3D> => {
  const { material: materials } = source;
  if (!EffArray.isArray(materials)) {
    return Option.none();
  }
  const { attributes, groups, index } = mergeGroups(source.geometry.toDescriptor());
  const corners = Option.match(index, {
    onNone: (): readonly number[] => [],
    onSome: ({ array }) => [...array],
  });
  const partOf = ({ count, materialIndex, start }: GeometryGroup): MutableObject3D => {
    const vertices = corners.slice(start, start + count);
    const remap = (attribute: BufferAttribute): BufferAttribute =>
      remapAttribute(attribute, vertices);
    return createMesh(bufferGeometry(EffRecord.map(remap)(attributes)), materials[materialIndex]);
  };
  const parts = EffArray.map(partOf)(groups);
  return Option.some(
    createGroup()
      .copy(source)
      .add(...parts),
  );
};
