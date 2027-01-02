import { NOTHING, TWICE } from "@effect-three/numbers";
import { createMeshBasicNodeMaterial } from "@effect-three/shading/materials";
import { dataTexture } from "@effect-three/shading/textures";
import { meshNode } from "@effect-three/spatial/scene";
import { tslVec3 } from "@effect-three/tsl/tsl";
import {
  DataTexture,
  DoubleSide,
  FrontSide,
  LinearFilter,
  Mesh,
  MeshBasicNodeMaterial,
  RGFormat,
  RepeatWrapping,
} from "three/webgpu";
import type { Object3D } from "three/webgpu";

import { MAP_DATA } from "#/materials/index.ts";
import { asVec3 } from "#/node-case.ts";
import type { NodeCase } from "#/node-case.ts";
import type { SurfaceCase } from "#/scenes.ts";
import { copyGeometry } from "#/traits/index.ts";
import type { ball, shaped } from "#/traits/index.ts";

/** @hime5 effect-three.pixel-match.bend-formula.sample-table */
const SAMPLE = { half: 0.5 } as const;

/** @hime5 effect-three.pixel-match.bend-pose */
const POSE = {
  position: { x: 0.2, y: -0.1, zz: 0.3 },
  quaternion: { x: 0.36, y: 0.48, zz: 0, ww: 0.8 },
  scale: { x: 0.9, y: 0.6, zz: 1.2 },
} as const;

/** @hime5 effect-three.pixel-match.bend-map-size */
const SIDE = 8;

/** @hime5 effect-three.pixel-match.bend-pairs */
const PAIRS = Uint8Array.from(MAP_DATA.subarray(NOTHING, SIDE * SIDE * TWICE));

type BendShape = Parameters<typeof shaped>[2];

export const tilted = (build: typeof ball): BendShape => ({
  upstream: (material): readonly Object3D[] => {
    const mesh = new Mesh(copyGeometry(build()), material);
    const { position, quaternion, scale } = POSE;
    mesh.position.set(position.x, position.y, position.zz);
    mesh.quaternion.set(quaternion.x, quaternion.y, quaternion.zz, quaternion.ww);
    mesh.scale.set(scale.x, scale.y, scale.zz);
    return [mesh];
  },
  port: ({ id }) => [meshNode({ id: "bend", geometry: build(), materialId: id, ...POSE })],
});

export const upstreamTexture = (isPair: boolean): DataTexture => {
  const texture = new DataTexture(MAP_DATA, SIDE, SIDE);
  if (isPair) {
    texture.image.data = PAIRS;
    texture.format = RGFormat;
  }
  return Object.assign(texture, {
    magFilter: LinearFilter,
    minFilter: LinearFilter,
    wrapS: RepeatWrapping,
    wrapT: RepeatWrapping,
    needsUpdate: true,
  });
};

export const portTexture = (isPair: boolean): ReturnType<typeof dataTexture> => {
  const shared = {
    width: SIDE,
    height: SIDE,
    magFilter: "linear",
    minFilter: "linear",
    wrapS: "repeat",
    wrapT: "repeat",
  } as const;
  if (isPair) {
    return dataTexture({ ...shared, id: "bend-pairs", data: PAIRS, format: "rg8unorm" });
  }
  return dataTexture({ ...shared, id: "bend-map", data: MAP_DATA });
};

/** @hime5 effect-three.pixel-match.bend-maps */
export const MAPS = { upstream: upstreamTexture(false), port: portTexture(false) } as const;

/** @hime5 effect-three.pixel-match.bend-formula */
export interface BendFormula {
  readonly name: string;
  readonly isDouble?: boolean;
  readonly isFaceted?: boolean;
  readonly upstream: () => unknown;
  readonly port: () => NodeCase["port"];
}

export const formulaSurface = (formula: BendFormula): SurfaceCase => {
  const { name, isDouble = false, isFaceted = false, upstream, port } = formula;
  return {
    name,
    upstream: () =>
      Object.assign(
        new MeshBasicNodeMaterial({
          side: { true: DoubleSide, false: FrontSide }[`${isDouble}`],
        }),
        {
          flatShading: isFaceted,
          colorNode: asVec3(upstream()).mul(SAMPLE.half).add(SAMPLE.half),
        },
      ),
    port: (id): ReturnType<SurfaceCase["port"]> => {
      const shown = tslVec3(port());
      return createMeshBasicNodeMaterial({
        id,
        side: ({ true: "double", false: "front" } as const)[`${isDouble}`],
        flatShading: isFaceted,
        colorNode: tslVec3(shown.mul(SAMPLE.half).add(SAMPLE.half)),
      }).toDescriptor();
    },
    lights: [],
  };
};
