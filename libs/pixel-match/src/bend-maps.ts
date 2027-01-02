import { HALF, ONE, TWO } from "@effect-three/numbers";
import {
  tslBumpMap,
  tslNormalMap,
  tslObjectNormalMap,
  tslTexture,
  tslUv,
  tslVec2,
} from "@effect-three/tsl/tsl";
import { bumpMap, float, normalMap, texture, uv, vec2 } from "three/tsl";
import { NormalGAPacking, NormalRGPacking, ObjectSpaceNormalMap } from "three/webgpu";
import type { Node, NormalPacking } from "three/webgpu";

import { MAPS } from "./bend-formula.ts";
import type { BendFormula } from "./bend-formula.ts";
import { asVec3 } from "./node-case.ts";

const upstreamBent = (): ReturnType<typeof normalMap> =>
  normalMap(texture(MAPS.upstream), vec2(HALF, ONE));

const upstreamPacked = (unpackNormalMode: NormalPacking): Node<"vec3"> =>
  asVec3(Object.assign(upstreamBent(), { unpackNormalMode }));

const upstreamObjectMap = (): Node<"vec3"> => {
  const node = normalMap(texture(MAPS.upstream));
  return asVec3(Object.assign(node, { normalMapType: ObjectSpaceNormalMap }));
};

/** @hime5 effect-three.pixel-match.bend-maps-read */
export const BENDS: readonly BendFormula[] = [
  {
    name: "normal map node",
    upstream: upstreamBent,
    port: () => tslNormalMap(tslTexture(MAPS.port), { scale: tslVec2(HALF, ONE) }),
  },
  {
    name: "two channel normal map node",
    upstream: () => upstreamPacked(NormalRGPacking),
    port: () => tslNormalMap(tslTexture(MAPS.port), { scale: tslVec2(HALF, ONE), packing: "rg" }),
  },
  {
    name: "green and alpha normal map node",
    upstream: () => upstreamPacked(NormalGAPacking),
    port: () => tslNormalMap(tslTexture(MAPS.port), { scale: tslVec2(HALF, ONE), packing: "ga" }),
  },
  {
    name: "object normal map node",
    upstream: upstreamObjectMap,
    port: () => tslObjectNormalMap(tslTexture(MAPS.port)),
  },
  {
    name: "bump map node",
    upstream: () => bumpMap(texture(MAPS.upstream), float(TWO)),
    port: () => tslBumpMap(MAPS.port, { scale: TWO }),
  },
  {
    name: "placed bump map node",
    upstream: () => bumpMap(texture(MAPS.upstream, uv().mul(TWO)), float(TWO)),
    port: () => tslBumpMap(MAPS.port, { scale: TWO, uv: tslUv().mul(TWO) }),
  },
];
