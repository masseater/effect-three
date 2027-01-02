import { FOUR, THREE, TWO } from "@effect-three/numbers";

import { mapped } from "./map-cases.ts";
import type { SurfaceCase } from "./scenes.ts";
import { depthCase, FACINGS, FORMULAS } from "./trait-nodes.ts";
import {
  ball,
  combed,
  crowd,
  meshShape,
  movingCrowd,
  painted,
  shaped,
  tintedCrowd,
} from "./trait-shapes.ts";

export { BEND_CASES } from "./bend-cases.ts";
export { BLOCK_CASES } from "./block-cases.ts";
export { FORMAT_CASES } from "./format-cases.ts";
export { GRAPH_CASES } from "./graph-cases.ts";
export { HELPER_CASES } from "./helper-cases.ts";
export { MARK_CASES } from "./mark-cases.ts";
export { VIEW_CASES } from "./view-cases.ts";
export { RASTER_CASES } from "./raster-cases.ts";
export { CAPTURE_CASES } from "./capture-cases.ts";

/** @hime5 effect-three.pixel-match.trait-mirror */
const MIRROR = { x: -1, y: 0.7, zz: 1 } as const;

const grained = (transparent: boolean): SurfaceCase =>
  mapped(`hashed map with transparency ${String(transparent)}`, {
    kind: "standard",
    maps: ["map"],
    values: { alphaHash: true, transparent, opacity: 0.8 },
  });

/** @hime5 effect-three.pixel-match.trait-vertex-colors */
const TINTED = mapped("vertex colors", {
  kind: "standard",
  maps: [],
  values: { vertexColors: true },
});

/** @hime5 effect-three.pixel-match.trait-bent */
const BENT = { kind: "physical", maps: ["normalMap"], normalScale: { x: 0.6, y: 0.8 } } as const;

/** @hime5 effect-three.pixel-match.trait-cases */
export const TRAIT_CASES: readonly SurfaceCase[] = [
  shaped(
    TINTED,
    "three channels",
    meshShape(() => painted(THREE)),
  ),
  shaped(
    mapped("vertex alpha", {
      kind: "basic",
      maps: [],
      values: { vertexColors: true, transparent: true },
    }),
    "four channels",
    meshShape(() => painted(FOUR)),
  ),
  shaped(TINTED, "no colors", meshShape(ball)),
  shaped(
    TINTED,
    "a tinted crowd",
    tintedCrowd(() => painted(THREE)),
  ),
  shaped(mapped("plain", { kind: "standard", maps: [] }), "a crowd", crowd(ball)),
  movingCrowd(mapped("plain", { kind: "standard", maps: [] }), ball),
  shaped(mapped("plain", { kind: "standard", maps: [] }), "a mirror", meshShape(ball, MIRROR)),
  shaped(
    mapped("inside", { kind: "standard", maps: [], side: "back" }),
    "a mirror",
    meshShape(ball, MIRROR),
  ),
  shaped(
    mapped("both sides", { kind: "standard", maps: [], side: "double" }),
    "a mirror",
    meshShape(ball, MIRROR),
  ),
  ...FACINGS,
  shaped(FORMULAS.normals, "a crowd", crowd(ball)),
  shaped(FORMULAS.positions, "a crowd", crowd(ball)),
  shaped(
    FORMULAS.colors,
    "three channels",
    meshShape(() => painted(THREE)),
  ),
  shaped(FORMULAS.colors, "no colors", meshShape(ball)),
  shaped(mapped("bent", BENT), "tangents", meshShape(combed)),
  shaped(mapped("bent inside", { ...BENT, side: "back" }), "tangents", meshShape(combed)),
  shaped(mapped("bent both sides", { ...BENT, side: "double" }), "tangents", meshShape(combed)),
  shaped(
    mapped("bent facets", { ...BENT, values: { flatShading: true } }),
    "tangents",
    meshShape(combed),
  ),
  shaped(mapped("bent", BENT), "mirrored tangents", meshShape(combed, MIRROR)),
  shaped(
    mapped("bent stretch", { ...BENT, values: { anisotropy: 0.8, roughness: 0.4, metalness: 1 } }),
    "tangents",
    meshShape(combed),
  ),
  shaped(
    mapped("stretch", {
      kind: "physical",
      maps: [],
      values: { anisotropy: 0.8, anisotropyRotation: TWO, roughness: 0.4, metalness: 1 },
    }),
    "tangents",
    meshShape(combed),
  ),
  shaped(
    mapped("coat", {
      kind: "physical",
      maps: ["clearcoatNormalMap"],
      values: { clearcoat: 1, clearcoatRoughness: 0.3 },
    }),
    "tangents",
    meshShape(combed),
  ),
  grained(false),
  grained(true),
  depthCase(),
];
