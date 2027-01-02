import type { ObjectCopySource } from "#/types.ts";

import type { MutableCameraBaseHandle } from "./mutable-camera-base.ts";
import { MutablePerspectiveCameraImpl } from "./mutable-perspective-camera.ts";
import type { MutablePerspectiveCamera } from "./mutable-perspective-camera.ts";

/** @hime5 effect-three.cameras.array-camera.sub-camera */
type SubCamera = Readonly<
  Pick<
    MutableCameraBaseHandle,
    | "depthMode"
    | "getWorldPosition"
    | "matrixWorld"
    | "matrixWorldInverse"
    | "projectionMatrix"
    | "reversedDepth"
    | "toCameraState"
    | "viewport"
  >
> &
  Readonly<{ layers: Readonly<{ mask: number }> }>;

/** @hime5 effect-three.cameras.array.handle */
interface ArrayCamera extends MutablePerspectiveCamera {
  readonly isArrayCamera: true;
  cameras: readonly SubCamera[];
  perCameraFrustumCulled: boolean;
  readonly clone: (recursive?: boolean) => ArrayCamera;
}

class ArrayCameraImpl extends MutablePerspectiveCameraImpl implements ArrayCamera {
  public readonly isArrayCamera = true;
  public cameras: readonly SubCamera[];
  public perCameraFrustumCulled = false;

  public constructor(cameras: readonly SubCamera[]) {
    super();
    this.cameras = cameras;
  }

  public override copy(source: ObjectCopySource, recursive = true): this {
    return super.copy(source, recursive);
  }

  public override clone(recursive = true): ArrayCamera {
    return new ArrayCameraImpl([]).copy(this, recursive);
  }
}

export const createArrayCamera = (cameras: readonly SubCamera[] = []): ArrayCamera =>
  new ArrayCameraImpl([...cameras]);
