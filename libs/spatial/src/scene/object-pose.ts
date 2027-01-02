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
import {
  COLUMN_W_ROW_X,
  COLUMN_W_ROW_Y,
  COLUMN_W_ROW_Z,
  NOTHING,
  WHOLE,
} from "@effect-three/numbers";
import { Option } from "effect";

import { Identified } from "#/identified.ts";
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
  x: vec3(WHOLE, NOTHING, NOTHING),
  y: vec3(NOTHING, WHOLE, NOTHING),
  zz: vec3(NOTHING, NOTHING, WHOLE),
} as const;

export class ObjectPose extends Identified {
  public readonly position: MutableVec3;
  readonly #turn = createLinkedRotation();
  public readonly rotation: MutableEuler = this.#turn.rotation;
  public readonly quaternion: MutableQuat = this.#turn.quaternion;
  public readonly scale: MutableVec3;
  public readonly up: MutableVec3;
  public pivot: Option.Option<Vec3>;
  public matrix: MutableMat4 = createMat4();
  public matrixWorld: MutableMat4 = createMat4();
  public matrixAutoUpdate: boolean;
  public matrixWorldAutoUpdate: boolean;
  public matrixWorldNeedsUpdate = false;

  public constructor(options: SceneNodeBaseOptions) {
    super();
    this.quaternion.copy(options.quaternion ?? this.quaternion);
    this.position = createVec3().copy(options.position ?? vec3(NOTHING, NOTHING, NOTHING));
    this.scale = createVec3().copy(options.scale ?? vec3(WHOLE, WHOLE, WHOLE));
    this.up = createVec3().copy(options.up ?? AXIS.y);
    this.pivot = Option.fromUndefinedOr(options.pivot);
    this.matrixAutoUpdate = options.matrixAutoUpdate ?? true;
    this.matrixWorldAutoUpdate = options.matrixWorldAutoUpdate ?? true;
  }

  #shiftByPivot(pivot: Vec3): void {
    const turned = vec3ApplyMat3(pivot, mat3FromMat4(this.matrix.toImmutable()));
    const shift = vec3Sub(pivot, turned);
    const cells = this.matrix.elements;
    cells[COLUMN_W_ROW_X] = (cells[COLUMN_W_ROW_X] ?? NOTHING) + shift.x;
    cells[COLUMN_W_ROW_Y] = (cells[COLUMN_W_ROW_Y] ?? NOTHING) + shift.y;
    cells[COLUMN_W_ROW_Z] = (cells[COLUMN_W_ROW_Z] ?? NOTHING) + shift.zz;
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
