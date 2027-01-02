import { FLIPPED, WHOLE } from "@effect-three/numbers";
import { Option } from "effect";

import type { ObjectCopySource } from "#/types.ts";

import type { CameraViewOffset } from "./cameras.ts";
import { orthoProjection } from "./cameras.ts";
import type { CameraBaseOptions, MutableCameraBaseHandle } from "./mutable-camera-base.ts";
import { MutableCameraBase } from "./mutable-camera-base.ts";

/** @hime5 effect-three.cameras.mutable-ortho.options */
export interface OrthographicCameraHandleOptions extends CameraBaseOptions {
  readonly left?: number;
  readonly right?: number;
  readonly top?: number;
  readonly bottom?: number;
}

/** @hime5 effect-three.cameras.mutable-ortho.handle */
export interface MutableOrthographicCamera extends MutableCameraBaseHandle {
  readonly isOrthographicCamera: true;
  left: number;
  right: number;
  top: number;
  bottom: number;
  readonly setViewOffset: (offset: CameraViewOffset) => MutableOrthographicCamera;
  readonly clearViewOffset: () => MutableOrthographicCamera;
  readonly updateProjectionMatrix: () => MutableOrthographicCamera;
  readonly clone: (recursive?: boolean) => MutableOrthographicCamera;
}

class MutableOrthographicCameraImpl extends MutableCameraBase implements MutableOrthographicCamera {
  public readonly isOrthographicCamera = true;
  public left: number;
  public right: number;
  public top: number;
  public bottom: number;

  public constructor(options: OrthographicCameraHandleOptions = {}) {
    super(options);
    this.left = options.left ?? FLIPPED;
    this.right = options.right ?? WHOLE;
    this.top = options.top ?? WHOLE;
    this.bottom = options.bottom ?? FLIPPED;
    this.updateMatrixWorld(true);
    this.updateProjectionMatrix();
  }

  public setViewOffset(offset: CameraViewOffset): this {
    this.view = Option.some(offset);
    return this.updateProjectionMatrix();
  }

  public clearViewOffset(): this {
    this.view = Option.none();
    return this.updateProjectionMatrix();
  }

  public updateProjectionMatrix(): this {
    const base = {
      left: this.left,
      right: this.right,
      top: this.top,
      bottom: this.bottom,
      near: this.near,
      far: this.far,
      zoom: this.zoom,
      reversedDepth: this.reversedDepth,
    };
    let mat = orthoProjection(base, this.depthMode);
    if (Option.isSome(this.view)) {
      mat = orthoProjection({ ...base, viewOffset: this.view.value }, this.depthMode);
    }
    this.writeProjection(mat);
    return this;
  }

  public override copy(source: ObjectCopySource, recursive = true): this {
    super.copy(source, recursive);
    if (source instanceof MutableOrthographicCameraImpl) {
      this.left = source.left;
      this.right = source.right;
      this.top = source.top;
      this.bottom = source.bottom;
    }
    return this;
  }

  public override clone(recursive = true): MutableOrthographicCamera {
    return new MutableOrthographicCameraImpl().copy(this, recursive);
  }
}

export const createOrthographicCameraHandle = (
  options: OrthographicCameraHandleOptions = {},
): MutableOrthographicCamera => new MutableOrthographicCameraImpl(options);
