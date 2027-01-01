import { HALF, ONE, TWO, ZERO } from "@effect-three/core/numbers";
import { spotLight } from "@effect-three/shading/lights";
import {
  tslAcos,
  tslAtan,
  tslFloat,
  tslLength,
  tslLightPosition,
  tslLightProjectionUv,
  tslLightTargetPosition,
  tslMax,
  tslPositionWorld,
  tslSaturate,
  tslSelect,
  tslTexture,
  tslTextureSize,
  tslUniform,
  tslVec2,
  tslVec3,
} from "@effect-three/tsl/tsl";
import { Option } from "effect";

import type { LightDescriptor, TslHookInput } from "#/types.ts";

/** @hime5 effect-three.renderer.spot-projection.widest-edge */
const WIDEST_EDGE = 0.99999;

/** @hime5 effect-three.renderer.spot-projection.live */
interface LiveSpot {
  readonly light: LightDescriptor;
  readonly edge: ReturnType<typeof tslUniform<number>>;
}

/** @hime5 effect-three.renderer.spot-projection.live-by-slot */
const LIVE = new Map<number, LiveSpot>();

const liveSpot = (light: LightDescriptor, slot: number): LiveSpot => {
  const id = `spot-slot-${String(slot)}`;
  const live = LIVE.getOrInsertComputed(slot, () => ({
    light: { ...spotLight({ id }) },
    edge: tslUniform<number>(ZERO, "float", `uSpotEdge${String(slot)}`),
  }));
  Object.assign(live.light, light, { id });
  const rim = Math.cos(light.angle * (ONE - light.penumbra));
  live.edge.value = Math.acos(Math.min(rim, WIDEST_EDGE));
  return live;
};

type FloatNode = ReturnType<typeof tslFloat>;
type Vec3Node = ReturnType<typeof tslVec3>;

const profileStrength = (light: LightDescriptor, profile: object, coord: Vec3Node): FloatNode => {
  const inset = tslVec2(HALF, HALF)
    .div(tslVec2(tslTextureSize(profile)))
    .toVar();
  const around = coord.xy.sub(HALF).toVar();
  const twist = tslAtan(around.y, around.x)
    .add(Math.PI)
    .div(Math.PI * TWO);
  const toLight = tslLightPosition(light).sub(tslPositionWorld()).normalize();
  const axis = tslLightPosition(light).sub(tslLightTargetPosition(light)).normalize();
  const tilt = tslAcos(toLight.dot(axis)).div(Math.PI);
  const reach = inset.x.mul(TWO).oneMinus();
  const place = tslVec2(tilt.mul(reach).add(inset.x), twist.add(inset.y));
  return tslFloat(tslTexture(profile, place, ZERO).x);
};

const frameStrength = (
  edge: LiveSpot["edge"],
  light: LightDescriptor,
  coord: Vec3Node,
): FloatNode => {
  const beyond = coord.xy.sub(HALF).abs().sub(HALF).toVar();
  const outside = tslLength(tslMax(beyond, ZERO));
  const distance = outside.add(beyond.x.max(beyond.y).min(ZERO));
  const toLight = tslLightPosition(light).sub(tslPositionWorld());
  const axis = tslLightPosition(light).sub(tslLightTargetPosition(light));
  const strength = tslSaturate(distance.mul(-TWO).div(edge));
  return tslFloat(tslSelect(toLight.dot(axis).greaterThan(ZERO), strength, ZERO));
};

const coneStrength = (
  projection: Option.Option.Value<LightDescriptor["projection"]>,
  { light, edge }: LiveSpot,
  coord: Vec3Node,
): Option.Option<FloatNode> => {
  if (projection.shape === "frame") {
    return Option.some(frameStrength(edge, light, coord));
  }
  return projection.profile.pipe(Option.map((profile) => profileStrength(light, profile, coord)));
};

/** @hime5 effect-three.renderer.spot-projection.nodes */
interface SpotNodes {
  readonly strength: Option.Option<TslHookInput>;
  readonly tint: Option.Option<TslHookInput>;
}

export const spotNodes = (light: LightDescriptor, slot: number): SpotNodes => {
  if (Option.isNone(light.projection)) {
    return { strength: Option.none(), tint: Option.none() };
  }
  const projection = light.projection.value;
  const live = liveSpot(light, slot);
  const coord = tslLightProjectionUv(live.light).toVar();
  const centered = coord.mul(TWO).sub(ONE).abs();
  const widest = centered.x.max(centered.y).max(centered.zz);
  return {
    strength: coneStrength(projection, live, coord),
    tint: projection.tint.pipe(
      Option.map((tint) => tslSelect(widest.lessThan(ONE), tint(coord), tslVec3(ONE))),
    ),
  };
};
