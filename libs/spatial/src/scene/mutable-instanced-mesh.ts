import { ONE, SIXTEEN, THREE, TWO, ZERO } from "@effect-three/core/numbers";
import { mat4Identity } from "@effect-three/math/math";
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
  public instanceColor: MutableBufferAttribute | undefined;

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

  public setColorAt(index: number, { red, green, blue }: InstanceTint): MutableInstancedMesh {
    if (index < ZERO || index >= this.maxCount) {
      return this;
    }
    this.instanceColor ??= createInstancedBufferAttribute(
      new Float32Array(this.maxCount * THREE).fill(ONE),
      THREE,
      { usage: "dynamic-draw", dynamic: true },
    );
    this.instanceColor.array.set([red, green, blue], index * THREE);
    return this;
  }

  public getColorAt(index: number): InstanceTint {
    const offset = index * THREE;
    const { array: colors = [] } = this.instanceColor ?? {};
    return {
      red: colors[offset] ?? ONE,
      green: colors[offset + ONE] ?? ONE,
      blue: colors[offset + TWO] ?? ONE,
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
        source.instanceMatrix.array.subarray(ZERO, this.instanceMatrix.array.length),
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
