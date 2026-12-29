import { NEG_ONE, ONE } from "@effect-three/core/numbers";
import { Option } from "effect";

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
}

class MutableOrthographicCameraImpl extends MutableCameraBase implements MutableOrthographicCamera {
  public readonly isOrthographicCamera = true;
  public left: number;
  public right: number;
  public top: number;
  public bottom: number;

  public constructor(options: OrthographicCameraHandleOptions = {}) {
    super("orthographic", options);
    this.left = options.left ?? NEG_ONE;
    this.right = options.right ?? ONE;
    this.top = options.top ?? ONE;
    this.bottom = options.bottom ?? NEG_ONE;
    this.updateMatrixWorld(true);
    this.updateProjectionMatrix();
  }

  public setViewOffset(offset: CameraViewOffset): MutableOrthographicCamera {
    this.view = Option.some(offset);
    return this.updateProjectionMatrix();
  }

  public clearViewOffset(): MutableOrthographicCamera {
    this.view = Option.none();
    return this.updateProjectionMatrix();
  }

  public updateProjectionMatrix(): MutableOrthographicCamera {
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
}

export const createOrthographicCameraHandle = (
  options: OrthographicCameraHandleOptions = {},
): MutableOrthographicCamera => new MutableOrthographicCameraImpl(options);
