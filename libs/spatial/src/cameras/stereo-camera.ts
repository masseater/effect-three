import { createMat4 } from "@effect-three/math/math";
import {
  COLUMN_Z_ROW_X,
  DEG_TO_RAD,
  FLIPPED,
  MIDPOINT,
  NOTHING,
  VEC2_SIZE,
  WHOLE,
  X_OFFSET,
} from "@effect-three/numbers";

import type { MutablePerspectiveCamera } from "./mutable-perspective-camera.ts";
import { createPerspectiveCameraHandle } from "./mutable-perspective-camera.ts";

/** @hime5 effect-three.cameras.stereo.default-eye-sep */
const DEFAULT_EYE_SEP = 0.064;

type StereoSource = Readonly<
  Pick<
    MutablePerspectiveCamera,
    "aspect" | "far" | "focus" | "fov" | "matrixWorld" | "near" | "projectionMatrix" | "zoom"
  >
>;

type StereoEye = Readonly<Pick<MutablePerspectiveCamera, "matrix" | "projectionMatrix">>;

/** @hime5 effect-three.cameras.stereo.handle */
interface StereoCamera {
  aspect: number;
  eyeSep: number;
  readonly cameraL: MutablePerspectiveCamera;
  readonly cameraR: MutablePerspectiveCamera;
  readonly update: (camera: StereoSource) => void;
}

class StereoCameraImpl implements StereoCamera {
  public aspect = WHOLE;
  public eyeSep = DEFAULT_EYE_SEP;
  public readonly cameraL = createPerspectiveCameraHandle({ matrixAutoUpdate: false });
  public readonly cameraR = createPerspectiveCameraHandle({ matrixAutoUpdate: false });

  public constructor() {
    this.cameraL.layers.enable(WHOLE);
    this.cameraR.layers.enable(VEC2_SIZE);
  }

  #aim(eye: StereoEye, side: number, camera: StereoSource): void {
    const offset = side * this.eyeSep * MIDPOINT;
    const shift = (-offset * camera.near) / camera.focus;
    const top = (camera.near * Math.tan(DEG_TO_RAD * camera.fov * MIDPOINT)) / camera.zoom;
    const halfWidth = top * camera.aspect * this.aspect;
    eye.projectionMatrix.copy(camera.projectionMatrix);
    eye.projectionMatrix.elements[X_OFFSET] = camera.near / halfWidth;
    eye.projectionMatrix.elements[COLUMN_Z_ROW_X] = shift / halfWidth;
    eye.matrix
      .copy(camera.matrixWorld)
      .multiply(createMat4().makeTranslation(offset, NOTHING, NOTHING));
  }

  public update(camera: StereoSource): void {
    this.#aim(this.cameraL, FLIPPED, camera);
    this.#aim(this.cameraR, WHOLE, camera);
    this.cameraL.matrixWorldNeedsUpdate = true;
    this.cameraR.matrixWorldNeedsUpdate = true;
  }
}

export const createStereoCamera = (): StereoCamera => new StereoCameraImpl();
