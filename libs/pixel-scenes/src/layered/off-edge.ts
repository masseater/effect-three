import { WHOLE } from "@effect-three/numbers";
import { tslVec3 } from "@effect-three/tsl/tsl";
import { vec3 } from "three/tsl";

import { PORT, UPSTREAM } from "#/node-case.ts";

/** @hime5 effect-three.pixel-match.off-edge-skew */
const SKEW = { x: 0.93, y: 0.87 } as const;

/** @hime5 effect-three.pixel-match.off-edge-directions */
export const OFF_EDGE = {
  upstream: UPSTREAM.signed.mul(vec3(SKEW.x, SKEW.y, WHOLE)),
  port: PORT.signed.mul(tslVec3(SKEW.x, SKEW.y, WHOLE)),
} as const;
