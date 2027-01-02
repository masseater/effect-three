import { ONE, ZERO } from "@effect-three/core/numbers";
import { GpuRenderer } from "@effect-three/renderer/renderer";
import { basicMaterial, physicalMaterial, standardMaterial } from "@effect-three/shading/materials";
import { perspectiveCamera } from "@effect-three/spatial/cameras";
import { boxGeometry } from "@effect-three/spatial/geometry";
import { meshNode, sceneNode } from "@effect-three/spatial/scene";
import { Array as EffArray, Effect, Record } from "effect";
import {
  BoxGeometry,
  Color,
  Mesh,
  MeshBasicNodeMaterial,
  MeshPhysicalNodeMaterial,
  MeshStandardNodeMaterial,
  PMREMGenerator,
  Scene,
} from "three/webgpu";

import { REFLECTION_CASES } from "./reflection-cases.ts";
import type { SurfaceCase } from "./scenes.ts";

/** @hime5 effect-three.pixel-match.environment-blocks */
const BLOCKS = [
  { color: { red: 3, green: 1.2, blue: 0.4 }, at: { x: 4, y: 1, zz: 0.5 } },
  { color: { red: 0.2, green: 0.9, blue: 2.5 }, at: { x: -3, y: 2, zz: 2 } },
  { color: { red: 1.5, green: 1.5, blue: 1.5 }, at: { x: 0.5, y: 5, zz: -1 } },
  { color: { red: 0.1, green: 0.5, blue: 0.1 }, at: { x: 0, y: -4, zz: 0.3 } },
  { color: { red: 1, green: 0.1, blue: 0.8 }, at: { x: 1, y: 0.4, zz: 5 } },
] as const;

/** @hime5 effect-three.pixel-match.environment-backdrop */
const BACKDROP = { red: 0.12, green: 0.15, blue: 0.2 } as const;

/** @hime5 effect-three.pixel-match.environment-block-size */
const BLOCK_SIZE = 2.5;

/** @hime5 effect-three.pixel-match.environment-recipe */
interface EnvironmentRecipe {
  readonly name: string;
  readonly kind: "standard" | "physical";
  readonly surface: Readonly<Record<string, number>>;
  readonly sigma?: number;
  readonly intensity?: number;
  readonly rotation?: Readonly<{ x: number; y: number; zz: number }>;
}

export const upstreamSurroundings = (): Scene => {
  const scene = new Scene();
  scene.background = new Color(BACKDROP.red, BACKDROP.green, BACKDROP.blue);
  for (const { color, at } of BLOCKS) {
    const material = new MeshBasicNodeMaterial();
    material.color.setRGB(color.red, color.green, color.blue);
    const block = new Mesh(new BoxGeometry(BLOCK_SIZE, BLOCK_SIZE, BLOCK_SIZE), material);
    block.position.set(at.x, at.y, at.zz);
    scene.add(block);
  }
  return scene;
};

type EnvironmentBlock = (typeof BLOCKS)[number];

const blockId = (index: number): string => `block-${String(index)}`;

export const portSurroundings = (): Parameters<
  Effect.Success<typeof GpuRenderer>["pmremFromScene"]
>[0] => {
  const nodes = EffArray.map(({ at }: EnvironmentBlock, index) =>
    meshNode({
      id: blockId(index),
      materialId: blockId(index),
      geometry: boxGeometry({ width: BLOCK_SIZE, height: BLOCK_SIZE, depth: BLOCK_SIZE }),
      position: at,
    }),
  )(BLOCKS);
  const materials = EffArray.map(({ color }: EnvironmentBlock, index) => {
    const id = blockId(index);
    return [id, basicMaterial({ id, color })] as const;
  })(BLOCKS);
  return {
    scene: sceneNode({ id: "surroundings", children: nodes }),
    camera: perspectiveCamera({}),
    materials: Record.fromEntries(materials),
    clearColor: BACKDROP,
  };
};

const upstreamMaterial = ({ kind, surface }: EnvironmentRecipe): MeshStandardNodeMaterial => {
  if (kind === "physical") {
    return new MeshPhysicalNodeMaterial(surface);
  }
  return new MeshStandardNodeMaterial(surface);
};

const environmentCase = (recipe: EnvironmentRecipe): SurfaceCase => {
  const { name, kind, surface, sigma = ZERO, intensity = ONE, rotation } = recipe;
  const turn = rotation ?? { x: ZERO, y: ZERO, zz: ZERO };
  return {
    name,
    upstream: () => upstreamMaterial(recipe),
    port: (id): ReturnType<SurfaceCase["port"]> => {
      if (kind === "physical") {
        return physicalMaterial({ id, ...surface });
      }
      return standardMaterial({ id, ...surface });
    },
    lights: [],
    environment: {
      upstream: (renderer, scene): void => {
        const generator = new PMREMGenerator(renderer);
        scene.environment = generator.fromScene(upstreamSurroundings(), sigma).texture;
        scene.environmentIntensity = intensity;
        scene.environmentRotation.set(turn.x, turn.y, turn.zz);
      },
      port: GpuRenderer.pipe(
        Effect.flatMap((renderer) => renderer.pmremFromScene(portSurroundings(), { sigma })),
        Effect.map((map) => ({ map, intensity, rotation: { ...turn, order: "XYZ" as const } })),
      ),
    },
  };
};

/** @hime5 effect-three.pixel-match.environment-recipes */
const RECIPES: readonly EnvironmentRecipe[] = [
  { name: "mirror of a scene", kind: "standard", surface: { roughness: 0, metalness: 1 } },
  { name: "brushed metal in a scene", kind: "standard", surface: { roughness: 0.3, metalness: 1 } },
  { name: "rough metal in a scene", kind: "standard", surface: { roughness: 0.7, metalness: 1 } },
  { name: "chalk in a scene", kind: "standard", surface: { roughness: 1, metalness: 0 } },
  {
    name: "blurred scene",
    kind: "standard",
    surface: { roughness: 0.1, metalness: 0.5 },
    sigma: 0.04,
  },
  {
    name: "turned and dimmed scene",
    kind: "standard",
    surface: { roughness: 0.2, metalness: 1 },
    intensity: 0.5,
    rotation: { x: 0.3, y: 1.1, zz: -0.4 },
  },
  {
    name: "lacquer in a scene",
    kind: "physical",
    surface: { roughness: 0.6, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.1 },
  },
];

/** @hime5 effect-three.pixel-match.environment-cases */
export const ENVIRONMENT_CASES: readonly SurfaceCase[] = [
  ...EffArray.map(environmentCase)(RECIPES),
  ...REFLECTION_CASES,
];
