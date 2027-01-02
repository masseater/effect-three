import { mat4Identity } from "@effect-three/math/math";
import {
  MAT4_SIZE,
  NOTHING,
  STEP,
  VEC3_SIZE,
  WHOLE,
  Y_OFFSET,
  Z_OFFSET,
} from "@effect-three/numbers";
import { Option } from "effect";

import { createInstancedBufferAttribute } from "#/geometry/index.ts";
import type {
  BufferGeometryInput,
  FrustumTest,
  Mat4Like,
  MutableBufferAttribute,
  MutableBufferGeometry,
  MutableMat4,
  MutableObject3D,
  MutableSphere,
  ObjectCopySource,
  SceneNodeBaseOptions,
} from "#/types.ts";

import { copyMaterialSlot, resolveSceneGeometry } from "./mutable-mesh.ts";
import { MutableObject3DBase } from "./mutable-object.ts";
import { instancesSphere, placedSphere } from "./object-sphere.ts";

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

/** @hime5 effect-three.scene.mutable-instanced-mesh.tint */
export interface InstanceTint {
  readonly red: number;
  readonly green: number;
  readonly blue: number;
}

/** @hime5 effect-three.scene.mutable-instanced-mesh.handle */
export interface MutableInstancedMesh extends MutableObject3D {
  geometry: MutableBufferGeometry;
  material: unknown;
  readonly maxCount: number;
  count: number;
  readonly instanceMatrix: MutableBufferAttribute;
  instanceColor: MutableBufferAttribute | undefined;
  readonly computeBoundingSphere: () => MutableSphere;
  readonly setMatrixAt: (index: number, mat: Mat4Like) => MutableInstancedMesh;
  readonly getMatrixAt: (index: number, target: Mat4ElementsTarget) => MutableMat4 | Float32Array;
  readonly setColorAt: (index: number, color: InstanceTint) => MutableInstancedMesh;
  readonly getColorAt: (index: number) => InstanceTint;
  readonly clone: (recursive?: boolean) => MutableInstancedMesh;
}

const initIdentityMatrices = (maxCount: number): Float32Array => {
  const buf = new Float32Array(maxCount * MAT4_SIZE);
  const ident = mat4Identity();
  for (let idx = 0; idx < maxCount; idx += STEP) {
    buf.set(ident, idx * MAT4_SIZE);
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
  public instanceColor: MutableBufferAttribute | undefined;

  public constructor(
    geometry: BufferGeometryInput,
    material: unknown,
    options: InstancedMeshOptions,
  ) {
    super("instanced-mesh", options);
    const maxCount = Math.max(NOTHING, Math.floor(options.maxCount));
    this.geometry = resolveSceneGeometry(geometry);
    this.material = material;
    this.maxCount = maxCount;
    this.count = maxCount;
    this.instanceMatrix = createInstancedBufferAttribute(
      initIdentityMatrices(maxCount),
      MAT4_SIZE,
      {
        usage: "dynamic-draw",
        dynamic: true,
      },
    );
  }

  public setMatrixAt(index: number, mat: Mat4Like): MutableInstancedMesh {
    if (index < NOTHING || index >= this.maxCount) {
      return this;
    }
    const source = readMat4Slice(mat);
    const offset = index * MAT4_SIZE;
    for (let slot = 0; slot < MAT4_SIZE; slot += STEP) {
      this.instanceMatrix.array[offset + slot] = source[slot] ?? NOTHING;
    }
    return this;
  }

  public getMatrixAt(index: number, target: Mat4ElementsTarget): Float32Array {
    const offset = index * MAT4_SIZE;
    for (let slot = 0; slot < MAT4_SIZE; slot += STEP) {
      target.elements[slot] = this.instanceMatrix.array[offset + slot] ?? NOTHING;
    }
    return target.elements;
  }

  public setColorAt(index: number, { red, green, blue }: InstanceTint): MutableInstancedMesh {
    if (index < NOTHING || index >= this.maxCount) {
      return this;
    }
    this.instanceColor ??= createInstancedBufferAttribute(
      new Float32Array(this.maxCount * VEC3_SIZE).fill(WHOLE),
      VEC3_SIZE,
      { usage: "dynamic-draw", dynamic: true },
    );
    this.instanceColor.array.set([red, green, blue], index * VEC3_SIZE);
    return this;
  }

  public getColorAt(index: number): InstanceTint {
    const offset = index * VEC3_SIZE;
    const { array: colors = [] } = this.instanceColor ?? {};
    return {
      red: colors[offset] ?? WHOLE,
      green: colors[offset + Y_OFFSET] ?? WHOLE,
      blue: colors[offset + Z_OFFSET] ?? WHOLE,
    };
  }

  public computeBoundingSphere(): MutableSphere {
    const ball = instancesSphere(this.geometry, this.count, (index, place) =>
      this.getMatrixAt(index, place),
    );
    this.boundingSphere = Option.some(ball);
    return ball;
  }

  public override intersectsFrustum(frustum: FrustumTest): boolean {
    const ball = Option.getOrElse(this.boundingSphere, () => this.computeBoundingSphere());
    return frustum.intersectsSphere(placedSphere(ball, this.matrixWorld));
  }

  public override copy(source: ObjectCopySource, recursive = true): this {
    super.copy(source, recursive);
    if (source instanceof MutableInstancedMeshImpl) {
      this.geometry = source.geometry;
      this.material = copyMaterialSlot(source.material);
      this.count = source.count;
      this.boundingSphere = source.boundingSphere;
      this.instanceMatrix.array.set(
        source.instanceMatrix.array.subarray(NOTHING, this.instanceMatrix.array.length),
      );
      this.instanceColor = Option.fromUndefinedOr(source.instanceColor).pipe(
        Option.map((tints) => tints.clone()),
        Option.getOrUndefined,
      );
    }
    return this;
  }

  public override clone(recursive = true): MutableInstancedMesh {
    return new MutableInstancedMeshImpl(this.geometry, this.material, {
      maxCount: this.maxCount,
    }).copy(this, recursive);
  }

  public override dispose(): void {
    this.count = NOTHING;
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
