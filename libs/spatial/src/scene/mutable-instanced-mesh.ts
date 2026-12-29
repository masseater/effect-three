import { ONE, SIXTEEN, ZERO } from "@effect-three/core/numbers";
import { mat4Identity } from "@effect-three/math/math";

import { createInstancedBufferAttribute } from "#/geometry/index.ts";
import type {
  BufferGeometryInput,
  Mat4Like,
  MutableBufferAttribute,
  MutableBufferGeometry,
  MutableMat4,
  MutableObject3D,
  SceneNodeBaseOptions,
} from "#/types.ts";

import { resolveSceneGeometry } from "./mutable-mesh.ts";
import { MutableObject3DBase } from "./mutable-object.ts";

/** @hime5 effect-three.scene.mutable-instanced-mesh.options */
export interface InstancedMeshOptions extends SceneNodeBaseOptions {
  readonly maxCount: number;
}

/** @hime5 effect-three.scene.mutable-instanced-mesh.config */
export type InstancedMeshConfig = number | InstancedMeshOptions;

/** @hime5 effect-three.scene.mutable-instanced-mesh.mat4-target */
export interface Mat4ElementsTarget {
  readonly elements: Float32Array;
}

/** @hime5 effect-three.scene.mutable-instanced-mesh.handle */
export interface MutableInstancedMesh extends MutableObject3D {
  geometry: MutableBufferGeometry;
  material: unknown;
  readonly maxCount: number;
  count: number;
  readonly instanceMatrix: MutableBufferAttribute;
  readonly setMatrixAt: (index: number, mat: Mat4Like) => MutableInstancedMesh;
  readonly getMatrixAt: (index: number, target: Mat4ElementsTarget) => MutableMat4 | Float32Array;
}

const initIdentityMatrices = (maxCount: number): Float32Array => {
  const buf = new Float32Array(maxCount * SIXTEEN);
  const ident = mat4Identity();
  for (let idx = ZERO; idx < maxCount; idx += ONE) {
    buf.set(ident, idx * SIXTEEN);
  }
  return buf;
};

const readMat4Slice = (mat: Mat4Like): readonly number[] | Float32Array => {
  if ("elements" in mat) {
    return mat.elements;
  }
  return mat;
};

const resolveInstancedConfig = (config: InstancedMeshConfig): InstancedMeshOptions => {
  if (typeof config === "number") {
    return { maxCount: config };
  }
  return config;
};

class MutableInstancedMeshImpl extends MutableObject3DBase implements MutableInstancedMesh {
  public geometry: MutableBufferGeometry;
  public material: unknown;
  public readonly maxCount: number;
  public count: number;
  public readonly instanceMatrix: MutableBufferAttribute;

  public constructor(
    geometry: BufferGeometryInput,
    material: unknown,
    options: InstancedMeshOptions,
  ) {
    super("instanced-mesh", options);
    const maxCount = Math.max(ZERO, Math.floor(options.maxCount));
    this.geometry = resolveSceneGeometry(geometry);
    this.material = material;
    this.maxCount = maxCount;
    this.count = maxCount;
    this.instanceMatrix = createInstancedBufferAttribute(initIdentityMatrices(maxCount), SIXTEEN, {
      usage: "dynamic-draw",
      dynamic: true,
    });
  }

  public setMatrixAt(index: number, mat: Mat4Like): MutableInstancedMesh {
    if (index < ZERO || index >= this.maxCount) {
      return this;
    }
    const source = readMat4Slice(mat);
    const offset = index * SIXTEEN;
    for (let slot = ZERO; slot < SIXTEEN; slot += ONE) {
      this.instanceMatrix.array[offset + slot] = source[slot] ?? ZERO;
    }
    return this;
  }

  public getMatrixAt(index: number, target: Mat4ElementsTarget): Float32Array {
    const offset = index * SIXTEEN;
    for (let slot = ZERO; slot < SIXTEEN; slot += ONE) {
      target.elements[slot] = this.instanceMatrix.array[offset + slot] ?? ZERO;
    }
    return target.elements;
  }

  public override dispose(): void {
    this.count = ZERO;
    this.instanceMatrix.clearUpdateRanges();
    super.dispose();
  }
}

export const createInstancedMeshHandle = (
  geometry: BufferGeometryInput,
  material: unknown,
  config: InstancedMeshConfig,
): MutableInstancedMesh =>
  new MutableInstancedMeshImpl(geometry, material, resolveInstancedConfig(config));
