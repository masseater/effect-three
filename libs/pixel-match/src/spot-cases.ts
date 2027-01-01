import { ONE, ZERO } from "@effect-three/core/numbers";
import { iesSpotLight, projectorLight, spotLight } from "@effect-three/shading/lights";
import { physicalMaterial, standardMaterial } from "@effect-three/shading/materials";
import { tslVec3 } from "@effect-three/tsl/tsl";
import { Fn, vec3 } from "three/tsl";
import {
  ClampToEdgeWrapping,
  DataTexture,
  IESSpotLight,
  LinearFilter,
  MeshPhysicalNodeMaterial,
  MeshStandardNodeMaterial,
  ProjectorLight,
  RepeatWrapping,
  RGBAFormat,
  SpotLight,
} from "three/webgpu";
import type { Node } from "three/webgpu";

import { MAP_DATA, dataTexture } from "./map-cases.ts";
import { asVec3 } from "./node-case.ts";
import type { LightPair, SurfaceCase } from "./scenes.ts";
import { ambient } from "./surface-cases.ts";

/** @hime5 effect-three.pixel-match.spot-values */
const SPOT = {
  intensity: 30,
  angle: 0.42,
  penumbra: 0.4,
  decay: 2,
  position: { x: 1.2, y: 1.6, zz: 2.2 },
  target: { x: 0.1, y: -0.1, zz: 0 },
} as const;

/** @hime5 effect-three.pixel-match.spot-image */
const IMAGE = { width: 8, height: 4, bytes: 128, bands: 9 } as const;

/** @hime5 effect-three.pixel-match.spot-levels */
const LEVELS = { dim: 0.2, tall: 0.6 } as const;

const upstreamImage = (wrapT: DataTexture["wrapT"]): DataTexture => {
  const data = MAP_DATA.subarray(ZERO, IMAGE.bytes);
  return Object.assign(new DataTexture(data, IMAGE.width, IMAGE.height, RGBAFormat), {
    magFilter: LinearFilter,
    minFilter: LinearFilter,
    wrapT,
    needsUpdate: true,
  });
};

const portImage = (id: string, wrapT: "repeat" | "clamp-to-edge"): ReturnType<typeof dataTexture> =>
  dataTexture({
    id,
    data: MAP_DATA.subarray(ZERO, IMAGE.bytes),
    width: IMAGE.width,
    height: IMAGE.height,
    magFilter: "linear",
    minFilter: "linear",
    colorSpace: "no-color-space",
    wrapT,
  });

const aimed = <TLight extends SpotLight>(light: TLight): TLight => {
  const { position, target } = SPOT;
  light.position.set(position.x, position.y, position.zz);
  light.target.position.set(target.x, target.y, target.zz);
  light.target.updateMatrixWorld();
  return light;
};

type SpotArgs = ConstructorParameters<typeof SpotLight>;

/** @hime5 effect-three.pixel-match.spot-args */
const SPOT_ARGS: SpotArgs = ["white", SPOT.intensity, ZERO, SPOT.angle, SPOT.penumbra, SPOT.decay];

/** @hime5 effect-three.pixel-match.spot-image-pair */
const IMAGED: LightPair = {
  upstream: () =>
    Object.assign(aimed(new SpotLight(...SPOT_ARGS)), { map: upstreamImage(ClampToEdgeWrapping) }),
  port: () => spotLight({ ...SPOT, map: portImage("spot-image", "clamp-to-edge") }),
};

/** @hime5 effect-three.pixel-match.spot-upstream-bands */
const UPSTREAM_BANDS = Fn(([given]: readonly [Node]) => {
  const coord = asVec3(given);
  return vec3(coord.x.mul(IMAGE.bands).sin().abs(), coord.y, ONE);
});

/** @hime5 effect-three.pixel-match.spot-colored-pair */
const COLORED: LightPair = {
  upstream: () =>
    Object.assign(aimed(new SpotLight(...SPOT_ARGS)), {
      colorNode: UPSTREAM_BANDS,
    }),
  port: () =>
    spotLight({
      ...SPOT,
      colorNode: (coord) => tslVec3(coord.x.mul(IMAGE.bands).sin().abs(), coord.y, ONE),
    }),
};

/** @hime5 effect-three.pixel-match.spot-profile-pair */
const PROFILED: LightPair = {
  upstream: () =>
    Object.assign(aimed(new IESSpotLight(...SPOT_ARGS)), {
      iesMap: upstreamImage(RepeatWrapping),
    }),
  port: () => iesSpotLight({ ...SPOT, iesMap: portImage("spot-profile", "repeat") }),
};

const projector = (shape: Readonly<{ aspect?: number }> = {}): LightPair => ({
  upstream: () =>
    Object.assign(aimed(new ProjectorLight(...SPOT_ARGS)), {
      map: upstreamImage(ClampToEdgeWrapping),
      ...shape,
    }),
  port: () =>
    projectorLight({
      ...SPOT,
      map: portImage("spot-image", "clamp-to-edge"),
      ...shape,
    }),
});

const spotCase = (name: string, lights: readonly LightPair[]): SurfaceCase => ({
  name,
  upstream: () => new MeshStandardNodeMaterial({ roughness: 0.5 }),
  port: (id) => standardMaterial({ id, roughness: 0.5 }),
  lights: [...lights, ambient(LEVELS.dim)],
  hasFloor: true,
});

/** @hime5 effect-three.pixel-match.spot-cases */
export const SPOT_CASES: readonly SurfaceCase[] = [
  spotCase("spot light with an image", [IMAGED]),
  spotCase("spot light with a color node", [COLORED]),
  spotCase("spot light with a measured profile", [PROFILED]),
  spotCase("projector shaped by its image", [projector()]),
  spotCase("projector with its own aspect", [projector({ aspect: LEVELS.tall })]),
  {
    ...spotCase("projector beside other spots on a clear coat", [PROFILED, projector(), COLORED]),
    upstream: () => new MeshPhysicalNodeMaterial({ roughness: 0.6, clearcoat: 1 }),
    port: (id) => physicalMaterial({ id, roughness: 0.6, clearcoat: 1 }),
  },
];
