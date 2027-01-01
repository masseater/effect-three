import { ONE, ZERO } from "@effect-three/core/numbers";
import { hemisphereLight, pointLight, rectAreaLight } from "@effect-three/shading/lights";
import {
  lambertMaterial,
  physicalMaterial,
  standardMaterial,
} from "@effect-three/shading/materials";
import { Array as EffArray } from "effect";
import { RectAreaLightTexturesLib } from "three/addons/lights/RectAreaLightTexturesLib.js";
import {
  Color,
  HemisphereLight,
  MeshLambertMaterial,
  MeshPhysicalNodeMaterial,
  MeshStandardMaterial,
  PointLight,
  RectAreaLight,
  RectAreaLightNode,
  Vector3,
} from "three/webgpu";

import type { LightPair, SurfaceCase } from "./scenes.ts";
import { ALL_LIGHTS, ambient } from "./surface-cases.ts";

export { FOG_CASES } from "./fog-cases.ts";
export { SPOT_CASES } from "./spot-cases.ts";

RectAreaLightNode.setLTC(RectAreaLightTexturesLib.init());

/** @hime5 effect-three.pixel-match.area-tints */
const TINT = {
  ball: { red: 0.8, green: 0.45, blue: 0.3 },
  warm: { red: 1, green: 0.7, blue: 0.4 },
  cool: { red: 0.4, green: 0.6, blue: 1 },
  earth: { red: 0.3, green: 0.2, blue: 0.1 },
} as const;

/** @hime5 effect-three.pixel-match.area-places */
const PLACES = {
  front: { x: 1.2, y: 1, zz: 2.4 },
  side: { x: -2.2, y: 0.4, zz: 0.6 },
  over: { x: 0, y: 2.2, zz: 0 },
  middle: { x: 0, y: 0, zz: 0 },
  away: { x: 2.4, y: 2, zz: 4.8 },
  west: { x: -1, y: 0.3, zz: 0.2 },
  south: { x: 0.2, y: -1, zz: 0.6 },
} as const;

/** @hime5 effect-three.pixel-match.area-levels */
const LEVELS = {
  panel: 4,
  sky: 1.5,
  dim: 0.2,
  crowd: 12,
  ring: 2.4,
  lamp: 1.4,
  leastLit: 1000,
} as const;

type Tint = (typeof TINT)[keyof typeof TINT];

type Place = (typeof PLACES)[keyof typeof PLACES];

const upstreamColor = ({ red, green, blue }: Tint): Color => new Color().setRGB(red, green, blue);

const upstreamPlace = ({ x: px, y: py, zz }: Place): Vector3 => new Vector3(px, py, zz);

const panel = (
  position: Place,
  color: Tint,
  size: Readonly<{ width: number; height: number; target?: Place }>,
): LightPair => {
  const { width, height, target = PLACES.middle } = size;
  return {
    upstream: (): RectAreaLight => {
      const light = new RectAreaLight(upstreamColor(color), LEVELS.panel, width, height);
      light.position.copy(upstreamPlace(position));
      light.lookAt(upstreamPlace(target));
      return light;
    },
    port: (): ReturnType<typeof rectAreaLight> =>
      rectAreaLight({ color, intensity: LEVELS.panel, width, height, position, target }),
  };
};

const sky = (position: Place, color: Tint): LightPair => ({
  upstream: (): HemisphereLight => {
    const light = new HemisphereLight(upstreamColor(color), upstreamColor(TINT.earth), LEVELS.sky);
    light.position.copy(upstreamPlace(position));
    return light;
  },
  port: (): ReturnType<typeof hemisphereLight> =>
    hemisphereLight({ color, groundColor: TINT.earth, intensity: LEVELS.sky, position }),
});

const ringLamp = (index: number): LightPair => {
  const angle = (index / LEVELS.crowd) * Math.PI;
  const position = {
    x: Math.cos(angle) * LEVELS.ring,
    y: ONE,
    zz: Math.sin(angle) * LEVELS.ring,
  };
  return {
    upstream: (): PointLight => {
      const light = new PointLight(upstreamColor(TINT.warm), LEVELS.lamp);
      light.position.set(position.x, position.y, position.zz);
      return light;
    },
    port: (): ReturnType<typeof pointLight> =>
      pointLight({ color: TINT.warm, intensity: LEVELS.lamp, position }),
  };
};

/** @hime5 effect-three.pixel-match.area-front */
const FRONT = panel(PLACES.front, TINT.warm, { width: 1.5, height: 0.8 });

const standardCase = (
  name: string,
  values: Readonly<{ roughness: number; metalness: number }>,
  lights: readonly LightPair[],
): SurfaceCase => ({
  name,
  upstream: () => new MeshStandardMaterial({ ...values, color: upstreamColor(TINT.ball) }),
  port: (id) => standardMaterial({ ...values, id, color: TINT.ball }),
  lights,
  leastLit: LEVELS.leastLit,
});

const coatedCase = (name: string, lights: readonly LightPair[]): SurfaceCase => {
  const values = { roughness: 0.6, metalness: 0.2, clearcoat: 0.8, clearcoatRoughness: 0.15 };
  return {
    name,
    upstream: () => new MeshPhysicalNodeMaterial({ ...values, color: upstreamColor(TINT.ball) }),
    port: (id) => physicalMaterial({ ...values, id, color: TINT.ball }),
    lights,
    leastLit: LEVELS.leastLit,
  };
};

/** @hime5 effect-three.pixel-match.area-cases */
export const AREA_CASES: readonly SurfaceCase[] = [
  standardCase("area light on a rough surface", { roughness: 1, metalness: 0 }, [FRONT]),
  standardCase("area light on a glossy surface", { roughness: 0.15, metalness: 0 }, [FRONT]),
  standardCase("area light on polished metal", { roughness: 0.3, metalness: 1 }, [
    FRONT,
    ambient(LEVELS.dim),
  ]),
  standardCase("area light straight above", { roughness: 0.4, metalness: 0.1 }, [
    panel(PLACES.over, TINT.cool, { width: 2, height: 1 }),
    ambient(LEVELS.dim),
  ]),
  standardCase("area light turned away", { roughness: 0.4, metalness: 0 }, [
    panel(PLACES.front, TINT.warm, { width: 1.5, height: 0.8, target: PLACES.away }),
    ambient(ONE),
  ]),
  standardCase("two area lights among other lights", { roughness: 0.35, metalness: 0.3 }, [
    FRONT,
    ...ALL_LIGHTS,
    panel(PLACES.side, TINT.cool, { width: 0.6, height: 2 }),
  ]),
  coatedCase("area light on a clear coat", [FRONT, ambient(LEVELS.dim)]),
  {
    name: "area light beside lambert",
    upstream: () => new MeshLambertMaterial({ color: upstreamColor(TINT.ball) }),
    port: (id) => lambertMaterial({ id, color: TINT.ball }),
    lights: [FRONT, ...ALL_LIGHTS],
  },
  standardCase("two skies", { roughness: 0.3, metalness: 0.4 }, [
    sky(PLACES.west, TINT.warm),
    sky(PLACES.south, TINT.cool),
  ]),
  coatedCase("two skies on a clear coat", [
    sky(PLACES.west, TINT.warm),
    sky(PLACES.south, TINT.cool),
  ]),
  standardCase(
    "a dozen lamps",
    { roughness: 0.3, metalness: ZERO },
    EffArray.makeBy(LEVELS.crowd, ringLamp),
  ),
];
