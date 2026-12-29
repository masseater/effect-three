import { ONE } from "@effect-three/core/numbers";
import { Option } from "effect";

import type { CameraViewOffset } from "./cameras.ts";
import { perspectiveProjection } from "./cameras.ts";
import type { CameraBaseOptions, MutableCameraBaseHandle } from "./mutable-camera-base.ts";
import { MutableCameraBase } from "./mutable-camera-base.ts";

/** @hime5 effect-three.cameras.mutable-perspective.default-fov */
const DEFAULT_FOV = 50;

/** @hime5 effect-three.cameras.mutable-perspective.options */
export interface PerspectiveCameraHandleOptions extends CameraBaseOptions {
  readonly fov?: number;
  readonly aspect?: number;
}

/** @hime5 effect-three.cameras.mutable-perspective.handle */
export interface MutablePerspectiveCamera extends MutableCameraBaseHandle {
  readonly isPerspectiveCamera: true;
  fov: number;
  aspect: number;
  readonly setViewOffset: (offset: CameraViewOffset) => MutablePerspectiveCamera;
  readonly clearViewOffset: () => MutablePerspectiveCamera;
  readonly updateProjectionMatrix: () => MutablePerspectiveCamera;
}

class MutablePerspectiveCameraImpl extends MutableCameraBase implements MutablePerspectiveCamera {
  public readonly isPerspectiveCamera = true;
  public fov: number;
  public aspect: number;

  public constructor(options: PerspectiveCameraHandleOptions = {}) {
    super("perspective", options);
    this.fov = options.fov ?? DEFAULT_FOV;
    this.aspect = options.aspect ?? ONE;
    this.updateMatrixWorld(true);
    this.updateProjectionMatrix();
  }

  public setViewOffset(offset: CameraViewOffset): MutablePerspectiveCamera {
    this.aspect = offset.fullWidth / offset.fullHeight;
    this.view = Option.some(offset);
    return this.updateProjectionMatrix();
  }

  public clearViewOffset(): MutablePerspectiveCamera {
    this.view = Option.none();
    return this.updateProjectionMatrix();
  }

  public updateProjectionMatrix(): MutablePerspectiveCamera {
    const base = {
      fovDegrees: this.fov,
      aspect: this.aspect,
      near: this.near,
      far: this.far,
      zoom: this.zoom,
      depthMode: this.depthMode,
      reversedDepth: this.reversedDepth,
    };
    let mat = perspectiveProjection(base);
    if (Option.isSome(this.view)) {
      mat = perspectiveProjection({ ...base, viewOffset: this.view.value });
    }
    this.writeProjection(mat);
    return this;
  }
}

export const createPerspectiveCameraHandle = (
  options: PerspectiveCameraHandleOptions = {},
): MutablePerspectiveCamera => new MutablePerspectiveCameraImpl(options);
