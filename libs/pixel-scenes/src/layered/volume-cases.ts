import { BYTE_MAX, NOTHING } from "@effect-three/numbers";
import { data3DTexture } from "@effect-three/shading/textures";
import { tslFloor, tslTexture3D, tslTexture3DLoad, tslUVec3, tslVec3 } from "@effect-three/tsl/tsl";
import { Array as EffArray } from "effect";
import { float, ivec3, texture3D, texture3DLoad, vec3 } from "three/tsl";
import { Data3DTexture, LinearFilter, NearestFilter } from "three/webgpu";

import { PORT, UPSTREAM, nodeSurface } from "#/node-case.ts";

type SurfaceCase = ReturnType<typeof nodeSurface>;

/** @hime5 effect-three.pixel-match.volume-size */
const SIZE = { width: 5, height: 4, depth: 3 } as const;

/** @hime5 effect-three.pixel-match.volume-steps */
const STEPS = { red: 37, green: 91, blue: 53 } as const;

/** @hime5 effect-three.pixel-match.volume-filters */
const FILTERS = { linear: LinearFilter, nearest: NearestFilter } as const;

const volumeTexels = (): Uint8Array<ArrayBuffer> => {
  const texels = EffArray.makeBy(SIZE.width * SIZE.height * SIZE.depth, (index) => [
    (index * STEPS.red) % BYTE_MAX,
    (index * STEPS.green) % BYTE_MAX,
    (index * STEPS.blue) % BYTE_MAX,
    BYTE_MAX,
  ]);
  return Uint8Array.from(EffArray.flatten(texels));
};

const upstreamVolume = (filter: keyof typeof FILTERS): Data3DTexture => {
  const volume = new Data3DTexture(volumeTexels(), SIZE.width, SIZE.height, SIZE.depth);
  volume.minFilter = FILTERS[filter];
  volume.magFilter = FILTERS[filter];
  volume.needsUpdate = true;
  return volume;
};

const portVolume = (filter: keyof typeof FILTERS): ReturnType<typeof data3DTexture> =>
  data3DTexture({
    id: `volume ${filter}`,
    ...SIZE,
    minFilter: filter,
    magFilter: filter,
    data: volumeTexels(),
  });

const sampledCase = (filter: keyof typeof FILTERS): SurfaceCase =>
  nodeSurface({
    name: `a ${filter} volume`,
    upstream: texture3D(upstreamVolume(filter), UPSTREAM.unit).rgb,
    port: tslTexture3D(portVolume(filter), PORT.unit).rgb,
  });

const loadedCase = (): SurfaceCase => {
  const ahead = UPSTREAM.unit.mul(vec3(SIZE.width, SIZE.height, SIZE.depth));
  const own = PORT.unit.mul(tslVec3(SIZE.width, SIZE.height, SIZE.depth));
  const texel = tslUVec3(tslFloor(own));
  return nodeSurface({
    name: "loaded volume texels",
    upstream: texture3DLoad(upstreamVolume("nearest"), ivec3(ahead)).rgb,
    port: tslTexture3DLoad(portVolume("nearest"), texel).rgb,
  });
};

/** @hime5 effect-three.pixel-match.volume-cases */
export const VOLUME_CASES: readonly SurfaceCase[] = [
  sampledCase("linear"),
  sampledCase("nearest"),
  nodeSurface({
    name: "a volume at level zero",
    upstream: texture3D(upstreamVolume("linear"), UPSTREAM.unit).level(float(NOTHING)).rgb,
    port: tslTexture3D(portVolume("linear"), PORT.unit).level(NOTHING).rgb,
  }),
  loadedCase(),
];
