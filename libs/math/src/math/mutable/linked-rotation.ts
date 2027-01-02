import type { MutableEuler } from "./mutable-euler.ts";
import { createEuler } from "./mutable-euler.ts";
import type { MutableQuat } from "./mutable-quat.ts";
import { createQuat } from "./mutable-quat.ts";

/** @hime5 effect-three.math.linked-rotation.linked-rotation */
interface LinkedRotation {
  readonly rotation: MutableEuler;
  readonly quaternion: MutableQuat;
}

export const createLinkedRotation = (): LinkedRotation => {
  const rotation = createEuler();
  const quaternion = createQuat();
  let following = false;
  const follow = (update: () => void): void => {
    if (following) {
      return;
    }
    following = true;
    update();
    following = false;
  };
  rotation.onChange(() => {
    follow(() => {
      quaternion.setFromEuler(rotation);
    });
  });
  quaternion.onChange(() => {
    follow(() => {
      rotation.setFromQuaternion(quaternion);
    });
  });
  return { rotation, quaternion };
};
