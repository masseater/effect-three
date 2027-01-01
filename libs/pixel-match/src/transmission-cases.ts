import { HALF, ONE, QUARTER } from "@effect-three/core/numbers";
import { createMeshPhysicalNodeMaterial } from "@effect-three/shading/materials";
import { tslFloat, tslPositionWorld, tslVec3 } from "@effect-three/tsl/tsl";
import { Array as EffArray } from "effect";
import { float, positionWorld, vec3 } from "three/tsl";
import { MeshPhysicalNodeMaterial } from "three/webgpu";

import { BEFORE_WALL } from "./draw-cases.ts";
import { mapped } from "./map-cases.ts";
import type { SurfaceCase } from "./scenes.ts";
import { ALL_LIGHTS } from "./surface-cases.ts";

/** @hime5 effect-three.pixel-match.glass-spec */
type GlassSpec = Omit<Parameters<typeof mapped>[1], "kind" | "maps"> &
  Readonly<{ name: string; maps?: Parameters<typeof mapped>[1]["maps"] }>;

const throughGlass = ({ name, maps = [], ...spec }: GlassSpec): SurfaceCase => ({
  ...mapped(name, { kind: "physical", maps, ...spec }),
  scene: BEFORE_WALL,
});

/** @hime5 effect-three.pixel-match.glass */
const GLASS = { transmission: 1, roughness: 0.05, metalness: 0, thickness: 0.6 } as const;

/** @hime5 effect-three.pixel-match.backdrop-case */
const BACKDROP: SurfaceCase = {
  name: "lit backdrop node",
  upstream: () =>
    Object.assign(new MeshPhysicalNodeMaterial({ roughness: QUARTER, clearcoat: HALF }), {
      backdropNode: vec3(positionWorld.x.abs(), HALF, QUARTER),
      backdropAlphaNode: float(HALF),
    }),
  port: (id) =>
    createMeshPhysicalNodeMaterial({
      id,
      roughness: QUARTER,
      clearcoat: HALF,
      backdropNode: tslVec3(tslPositionWorld().x.abs(), HALF, QUARTER),
      backdropAlphaNode: tslFloat(HALF),
    }).toDescriptor(),
  lights: ALL_LIGHTS,
  scene: BEFORE_WALL,
};

/** @hime5 effect-three.pixel-match.glass-nodes-case */
const GLASS_NODES: SurfaceCase = {
  name: "glass nodes",
  upstream: () =>
    Object.assign(new MeshPhysicalNodeMaterial({ roughness: QUARTER }), {
      transmissionNode: positionWorld.y.mul(HALF).add(HALF),
      thicknessNode: float(HALF),
      attenuationDistanceNode: float(QUARTER),
      attenuationColorNode: vec3(HALF, ONE, QUARTER),
      dispersionNode: float(ONE),
    }),
  port: (id) =>
    createMeshPhysicalNodeMaterial({
      id,
      roughness: QUARTER,
      transmissionNode: tslPositionWorld().y.mul(HALF).add(HALF),
      thicknessNode: tslFloat(HALF),
      attenuationDistanceNode: tslFloat(QUARTER),
      attenuationColorNode: tslVec3(HALF, ONE, QUARTER),
      dispersionNode: tslFloat(ONE),
    }).toDescriptor(),
  lights: ALL_LIGHTS,
  scene: BEFORE_WALL,
};

/** @hime5 effect-three.pixel-match.glass-cases */
const GLASS_CASES: readonly SurfaceCase[] = EffArray.map(throughGlass)([
  { name: "clear glass", values: { ...GLASS, roughness: 0, thickness: 0 } },
  { name: "thick glass", values: GLASS },
  { name: "frosted glass", values: { ...GLASS, roughness: 0.6 } },
  { name: "half glass", values: { ...GLASS, transmission: 0.5, metalness: 0.3, ior: 1.2 } },
  { name: "tinted glass", values: { ...GLASS, attenuationDistance: 0.4 } },
  { name: "dispersed glass", values: { ...GLASS, dispersion: 5, roughness: 0.2 } },
  { name: "glass maps", maps: ["transmissionMap", "thicknessMap"], values: GLASS },
  { name: "glass inside", side: "back", values: GLASS },
  { name: "glass both sides", side: "double", values: { ...GLASS, roughness: 0.3 } },
  {
    name: "glass both sides at once",
    side: "double",
    values: { ...GLASS, roughness: 0.3, forceSinglePass: true },
  },
  {
    name: "blended glass both sides",
    side: "double",
    values: { ...GLASS, transparent: true, opacity: 0.6 },
  },
  {
    name: "blended both sides",
    side: "double",
    values: { roughness: 0.4, transparent: true, opacity: 0.5 },
  },
]);

/** @hime5 effect-three.pixel-match.transmission-cases */
export const TRANSMISSION_CASES: readonly SurfaceCase[] = [...GLASS_CASES, GLASS_NODES, BACKDROP];
