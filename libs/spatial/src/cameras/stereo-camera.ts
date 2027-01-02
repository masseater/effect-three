import { DEG_TO_RAD, EIGHT, HALF, NEG_ONE, ONE, TWO, ZERO } from "@effect-three/core/numbers";
import { createMat4 } from "@effect-three/math/math";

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
  public aspect = ONE;
  public eyeSep = DEFAULT_EYE_SEP;
  public readonly cameraL = createPerspectiveCameraHandle({ matrixAutoUpdate: false });
  public readonly cameraR = createPerspectiveCameraHandle({ matrixAutoUpdate: false });

  public constructor() {
    this.cameraL.layers.enable(ONE);
    this.cameraR.layers.enable(TWO);
  }

  #aim(eye: StereoEye, side: number, camera: StereoSource): void {
    const offset = side * this.eyeSep * HALF;
    const shift = (-offset * camera.near) / camera.focus;
    const top = (camera.near * Math.tan(DEG_TO_RAD * camera.fov * HALF)) / camera.zoom;
    const halfWidth = top * camera.aspect * this.aspect;
    eye.projectionMatrix.copy(camera.projectionMatrix);
    eye.projectionMatrix.elements[ZERO] = camera.near / halfWidth;
    eye.projectionMatrix.elements[EIGHT] = shift / halfWidth;
    eye.matrix.copy(camera.matrixWorld).multiply(createMat4().makeTranslation(offset, ZERO, ZERO));
  }

  public update(camera: StereoSource): void {
    this.#aim(this.cameraL, NEG_ONE, camera);
    this.#aim(this.cameraR, ONE, camera);
    this.cameraL.matrixWorldNeedsUpdate = true;
    this.cameraR.matrixWorldNeedsUpdate = true;
  }
}

export const createStereoCamera = (): StereoCamera => new StereoCameraImpl();
