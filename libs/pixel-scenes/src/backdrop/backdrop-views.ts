import { createOrthographicCameraHandle } from "@effect-three/spatial/cameras";
import { OrthographicCamera } from "three/webgpu";
import type { Camera } from "three/webgpu";

import { viewCenter } from "#/classic-painter.ts";
import { PORT_VIEW, VIEW } from "#/layered/index.ts";

export { PORT_VIEW } from "#/layered/index.ts";

/** @hime5 effect-three.pixel-match.backdrop-flat-view */
const FLAT_VIEW = { reach: 1.5, near: 0.1, far: 50 } as const;

/** @hime5 effect-three.pixel-match.backdrop-no-turn */
export const NO_TURN = { x: 0, y: 0, zz: 0 } as const;

export const upstreamCamera = (isFlatView: boolean): Camera => {
  if (!isFlatView) {
    return viewCenter(VIEW);
  }
  const { reach, near, far } = FLAT_VIEW;
  const camera = new OrthographicCamera(-reach, reach, reach, -reach, near, far);
  camera.position.set(VIEW.eye.x, VIEW.eye.y, VIEW.eye.zz);
  camera.lookAt(NO_TURN.x, NO_TURN.y, NO_TURN.zz);
  return camera;
};

export const portCamera = (
  isFlatView: boolean,
): ReturnType<typeof createOrthographicCameraHandle> | typeof PORT_VIEW => {
  if (!isFlatView) {
    return PORT_VIEW;
  }
  const { reach, near, far } = FLAT_VIEW;
  const camera = createOrthographicCameraHandle({
    left: -reach,
    right: reach,
    top: reach,
    bottom: -reach,
    near,
    far,
  });
  camera.position.set(VIEW.eye.x, VIEW.eye.y, VIEW.eye.zz);
  camera.lookAt(NO_TURN);
  return camera;
};
