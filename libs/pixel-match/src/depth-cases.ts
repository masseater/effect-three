import { HALF } from "@effect-three/core/numbers";
import { depthMaterial } from "@effect-three/shading/materials";
import { planeGeometry } from "@effect-three/spatial/geometry";
import { meshNode, sceneNode } from "@effect-three/spatial/scene";
import {
  BasicDepthPacking,
  Mesh,
  MeshDepthMaterial,
  PlaneGeometry,
  RGBDepthPacking,
  RGDepthPacking,
} from "three";
import type { Material } from "three";

import type { SurfaceCase } from "./scenes.ts";

/** @hime5 effect-three.pixel-match.depth-recipe */
interface DepthRecipe {
  readonly name: string;
  readonly packing: keyof typeof PACKINGS;
  readonly values?: Readonly<{ transparent: boolean; opacity: number }>;
}

/** @hime5 effect-three.pixel-match.depth-packings */
const PACKINGS = {
  basic: BasicDepthPacking,
  rg: RGDepthPacking,
  rgb: RGBDepthPacking,
} as const;

const depthCase = ({ name, packing, values }: DepthRecipe): SurfaceCase => ({
  name,
  upstream: () => new MeshDepthMaterial({ depthPacking: PACKINGS[packing], ...values }),
  port: (id) => depthMaterial({ id, depthPacking: packing, ...values }),
  lights: [],
  isClassic: true,
});

/** @hime5 effect-three.pixel-match.depth-card */
const CARD = { size: 2, eye: { x: 0.9, y: 0.7, zz: 2.8 } } as const;

const facingCard = (material: Material): Mesh => {
  const card = new Mesh(new PlaneGeometry(CARD.size, CARD.size), material);
  card.lookAt(CARD.eye.x, CARD.eye.y, CARD.eye.zz);
  return card;
};

type CardScene = ReturnType<NonNullable<SurfaceCase["scene"]>["port"]>;

const cardCase = (recipe: DepthRecipe): SurfaceCase => ({
  ...depthCase(recipe),
  scene: {
    upstream: (material) => [facingCard(material)],
    port: (material): CardScene => {
      const turn = facingCard(new MeshDepthMaterial()).quaternion;
      const card = meshNode({
        id: "card",
        materialId: material.id,
        geometry: planeGeometry({ width: CARD.size, height: CARD.size }),
        quaternion: { x: turn.x, y: turn.y, zz: turn.z, ww: turn.w },
      });
      return {
        scene: sceneNode({ id: recipe.name, children: [card] }),
        materials: { [material.id]: material },
      };
    },
  },
});

/** @hime5 effect-three.pixel-match.depth-material-cases */
export const DEPTH_MATERIAL_CASES: readonly SurfaceCase[] = [
  depthCase({ name: "depth in gray", packing: "basic" }),
  depthCase({
    name: "see-through depth",
    packing: "basic",
    values: { transparent: true, opacity: HALF },
  }),
  cardCase({ name: "depth in two bytes", packing: "rg" }),
  cardCase({ name: "depth in three bytes", packing: "rgb" }),
];
