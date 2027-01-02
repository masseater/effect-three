import { NOTHING, WHOLE } from "@effect-three/numbers";
import {
  tslPositionWorld,
  tslSaturate,
  tslSrgbTransferEotf,
  tslVec3,
  tslVec4,
} from "@effect-three/tsl/tsl";
import { Option } from "effect";

import type { Vec3 } from "#/types.ts";

import type { MaterialDescriptor } from "./descriptors.ts";
import { basicMaterial, withNodeHooks } from "./descriptors.ts";

/** @hime5 effect-three.materials.distance.defaults */
const REACH = { near: 1, far: 1000 } as const;

/** @hime5 effect-three.materials.distance.options */
interface DistanceOptions extends Partial<MaterialDescriptor> {
  readonly referencePosition?: Vec3;
  readonly nearDistance?: number;
  readonly farDistance?: number;
}

export const distanceMaterial = ({
  referencePosition = { x: 0, y: 0, zz: 0 },
  nearDistance = REACH.near,
  farDistance = REACH.far,
  ...options
}: DistanceOptions = {}): MaterialDescriptor => {
  const { x, y, zz } = referencePosition;
  const span = tslPositionWorld()
    .sub(tslVec3(x, y, zz))
    .length();
  const share = tslSaturate(span.sub(nearDistance).div(farDistance - nearDistance));
  const stored = tslSrgbTransferEotf(tslVec3(share, NOTHING, NOTHING));
  return withNodeHooks(basicMaterial({ toneMapped: false, fog: false, ...options }), {
    outputNode: Option.some(tslVec4(stored, WHOLE)),
  });
};
