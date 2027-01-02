import { ONE, THIRTEEN, TWELVE, FOURTEEN, ZERO } from "@effect-three/core/numbers";
import {
  createLinkedRotation,
  createMat4,
  createQuat,
  createVec3,
  mat3FromMat4,
  vec3,
  vec3ApplyMat3,
  vec3ApplyMat4,
  vec3ApplyQuat,
  vec3Sub,
} from "@effect-three/math/math";
import { Option } from "effect";

import type {
  Mat4Like,
  MutableEuler,
  MutableMat4,
  MutableQuat,
  MutableVec3,
  Quat,
  SceneNodeBaseOptions,
  Vec3,
} from "#/types.ts";

/** @hime5 effect-three.scene.object-pose.axis */
const AXIS = {
  x: vec3(ONE, ZERO, ZERO),
  y: vec3(ZERO, ONE, ZERO),
  zz: vec3(ZERO, ZERO, ONE),
} as const;

export class ObjectPose {
  public readonly position: MutableVec3;
  public readonly rotation: MutableEuler;
  public readonly quaternion: MutableQuat;
  public readonly scale: MutableVec3;
  public readonly up: MutableVec3;
  public pivot: Option.Option<Vec3>;
  public matrix: MutableMat4 = createMat4();
  public matrixWorld: MutableMat4 = createMat4();
  public matrixAutoUpdate: boolean;
  public matrixWorldAutoUpdate: boolean;
  public matrixWorldNeedsUpdate = false;

  public constructor(options: SceneNodeBaseOptions) {
    const linked = createLinkedRotation();
    this.rotation = linked.rotation;
    this.quaternion = linked.quaternion;
    this.quaternion.copy(options.quaternion ?? this.quaternion);
    this.position = createVec3().copy(options.position ?? vec3(ZERO, ZERO, ZERO));
    this.scale = createVec3().copy(options.scale ?? vec3(ONE, ONE, ONE));
    this.up = createVec3().copy(options.up ?? AXIS.y);
    this.pivot = Option.fromUndefinedOr(options.pivot);
    this.matrixAutoUpdate = options.matrixAutoUpdate ?? true;
    this.matrixWorldAutoUpdate = options.matrixWorldAutoUpdate ?? true;
  }

  #shiftByPivot(pivot: Vec3): void {
    const turned = vec3ApplyMat3(pivot, mat3FromMat4(this.matrix.toImmutable()));
    const shift = vec3Sub(pivot, turned);
    const cells = this.matrix.elements;
    cells[TWELVE] = (cells[TWELVE] ?? ZERO) + shift.x;
    cells[THIRTEEN] = (cells[THIRTEEN] ?? ZERO) + shift.y;
    cells[FOURTEEN] = (cells[FOURTEEN] ?? ZERO) + shift.zz;
  }

  public updateMatrix(): void {
    this.matrix.compose(this.position, this.quaternion, this.scale);
    if (Option.isSome(this.pivot)) {
      this.#shiftByPivot(this.pivot.value);
    }
    this.matrixWorldNeedsUpdate = true;
  }

  public applyMatrix4(mat: Mat4Like): void {
    if (this.matrixAutoUpdate) {
      this.updateMatrix();
    }
    this.matrix.premultiply(mat);
    this.matrix.decompose(this.position, this.quaternion, this.scale);
    if (Option.isSome(this.pivot)) {
      const pivot = this.pivot.value;
      const moved = vec3ApplyMat4(pivot, this.matrix.toImmutable());
      this.position.copy(vec3Sub(moved, pivot));
    }
  }

  public applyQuaternion(turn: Quat): this {
    this.quaternion.premultiply(turn);
    return this;
  }

  public rotateOnAxis(axis: Vec3, angle: number): this {
    this.quaternion.multiply(createQuat().setFromAxisAngle(axis, angle));
    return this;
  }

  public rotateOnWorldAxis(axis: Vec3, angle: number): this {
    this.quaternion.premultiply(createQuat().setFromAxisAngle(axis, angle));
    return this;
  }

  public rotateX(angle: number): this {
    return this.rotateOnAxis(AXIS.x, angle);
  }

  public rotateY(angle: number): this {
    return this.rotateOnAxis(AXIS.y, angle);
  }

  public rotateZ(angle: number): this {
    return this.rotateOnAxis(AXIS.zz, angle);
  }

  public translateOnAxis(axis: Vec3, distance: number): this {
    this.position.addScaledVector(vec3ApplyQuat(axis, this.quaternion), distance);
    return this;
  }

  public translateX(distance: number): this {
    return this.translateOnAxis(AXIS.x, distance);
  }

  public translateY(distance: number): this {
    return this.translateOnAxis(AXIS.y, distance);
  }

  public translateZ(distance: number): this {
    return this.translateOnAxis(AXIS.zz, distance);
  }
}
