import {
  mat4LookAt,
  mat4MakeRotationFromQuat,
  mat4MakeRotationX,
  mat4MakeRotationY,
  mat4MakeRotationZ,
  mat4MakeScale,
  mat4MakeTranslation,
  vec3,
} from "@effect-three/math/math";
import { NOTHING, WHOLE } from "@effect-three/numbers";

import type { Mat4Like, Quat, Vec3 } from "#/math-types.ts";

import { BoundedGeometry } from "./bounded-geometry.ts";

export abstract class MovableGeometry extends BoundedGeometry {
  public abstract applyMatrix4(mat: Mat4Like): this;

  public applyQuaternion(quaternion: Quat): this {
    return this.applyMatrix4(mat4MakeRotationFromQuat(quaternion));
  }

  public rotateX(rad: number): this {
    return this.applyMatrix4(mat4MakeRotationX(rad));
  }

  public rotateY(rad: number): this {
    return this.applyMatrix4(mat4MakeRotationY(rad));
  }

  public rotateZ(rad: number): this {
    return this.applyMatrix4(mat4MakeRotationZ(rad));
  }

  public translate(x: number, y: number, zz: number): this {
    return this.applyMatrix4(mat4MakeTranslation({ x, y, zz }));
  }

  public scale(x: number, y: number, zz: number): this {
    return this.applyMatrix4(mat4MakeScale({ x, y, zz }));
  }

  public lookAt(target: Vec3): this {
    return this.applyMatrix4(mat4LookAt(target, vec3(), vec3(NOTHING, WHOLE, NOTHING)));
  }
}
