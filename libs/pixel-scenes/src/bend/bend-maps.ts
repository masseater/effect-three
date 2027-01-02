import { TWICE, WHOLE } from "@effect-three/numbers";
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

import { asVec3 } from "#/node-case.ts";

import { MAPS } from "./bend-formula.ts";
import type { BendFormula } from "./bend-formula.ts";

/** @hime5 effect-three.pixel-match.bend-maps.sample-table */
const SAMPLE = { half: 0.5, n2: 2 } as const;

const upstreamBent = (): ReturnType<typeof normalMap> =>
  normalMap(texture(MAPS.upstream), vec2(SAMPLE.half, WHOLE));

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
    port: () => tslNormalMap(tslTexture(MAPS.port), { scale: tslVec2(SAMPLE.half, WHOLE) }),
  },
  {
    name: "two channel normal map node",
    upstream: () => upstreamPacked(NormalRGPacking),
    port: () =>
      tslNormalMap(tslTexture(MAPS.port), { scale: tslVec2(SAMPLE.half, WHOLE), packing: "rg" }),
  },
  {
    name: "green and alpha normal map node",
    upstream: () => upstreamPacked(NormalGAPacking),
    port: () =>
      tslNormalMap(tslTexture(MAPS.port), { scale: tslVec2(SAMPLE.half, WHOLE), packing: "ga" }),
  },
  {
    name: "object normal map node",
    upstream: upstreamObjectMap,
    port: () => tslObjectNormalMap(tslTexture(MAPS.port)),
  },
  {
    name: "bump map node",
    upstream: () => bumpMap(texture(MAPS.upstream), float(SAMPLE.n2)),
    port: () => tslBumpMap(MAPS.port, { scale: 2 }),
  },
  {
    name: "placed bump map node",
    upstream: () => bumpMap(texture(MAPS.upstream, uv().mul(TWICE)), float(SAMPLE.n2)),
    port: () => tslBumpMap(MAPS.port, { scale: 2, uv: tslUv().mul(TWICE) }),
  },
];
