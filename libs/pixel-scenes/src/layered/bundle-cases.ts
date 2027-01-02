import { createMeshBasicNodeMaterial } from "@effect-three/shading/materials";
import { boxGeometry } from "@effect-three/spatial/geometry";
import { createBundleGroup, createMesh, createSceneHandle } from "@effect-three/spatial/scene";
import { Array as EffArray, Effect } from "effect";
import { BoxGeometry, BundleGroup, Color, Mesh, MeshBasicNodeMaterial, Scene } from "three/webgpu";

import { viewCenter } from "#/classic-painter.ts";

import { PORT_VIEW, VIEW } from "./clear-steps.ts";
import type { ClearedStep } from "./clear-steps.ts";
import { flatCase } from "./flat-case.ts";

/** @hime5 effect-three.pixel-match.bundle-recipe */
interface BundleRecipe {
  readonly name: string;
  readonly isStatic: boolean;
  readonly isChanged: boolean;
  readonly asksUpdate: boolean;
}

/** @hime5 effect-three.pixel-match.bundle-boxes */
const BOXES = {
  left: { size: 0.8, at: { x: -0.5, y: 0.1, zz: 0 }, color: { red: 0.9, green: 0.3, blue: 0.1 } },
  right: { size: 0.7, at: { x: 0.5, y: -0.1, zz: 0 }, color: { red: 0.1, green: 0.7, blue: 0.3 } },
  veil: { size: 1.2, at: { x: 0, y: 0, zz: 0.3 }, color: { red: 0.2, green: 0.3, blue: 0.9 } },
  late: { size: 0.5, at: { x: 0, y: 0.7, zz: 0 }, color: { red: 0.9, green: 0.8, blue: 0.2 } },
} as const;

/** @hime5 effect-three.pixel-match.bundle-veil-opacity */
const VEIL_OPACITY = 0.5;

/** @hime5 effect-three.pixel-match.bundle-moved-to */
const MOVED_TO = { x: -0.2, y: -0.5, zz: 0.2 } as const;

type Box = (typeof BOXES)[keyof typeof BOXES];

const upstreamBox = ({ size, at, color }: Box, opacity = VEIL_OPACITY + VEIL_OPACITY): Mesh => {
  const mesh = new Mesh(
    new BoxGeometry(size, size, size),
    new MeshBasicNodeMaterial({
      color: new Color(color.red, color.green, color.blue),
      transparent: opacity === VEIL_OPACITY,
      depthWrite: opacity !== VEIL_OPACITY,
      opacity,
    }),
  );
  mesh.position.set(at.x, at.y, at.zz);
  return mesh;
};

const portBox = (
  { size, at, color }: Box,
  opacity = VEIL_OPACITY + VEIL_OPACITY,
): ReturnType<typeof createMesh> => {
  const mesh = createMesh(
    boxGeometry({ width: size, height: size, depth: size }),
    createMeshBasicNodeMaterial({
      color,
      opacity,
      transparent: opacity === VEIL_OPACITY,
      depthWrite: opacity !== VEIL_OPACITY,
    }),
  );
  mesh.position.set(at.x, at.y, at.zz);
  return mesh;
};

/** @hime5 effect-three.pixel-match.bundle-upstream-stage */
interface UpstreamStage {
  readonly scene: Scene;
  readonly bundle: BundleGroup;
  readonly left: Mesh;
  readonly right: Mesh;
}

const upstreamStage = ({ isStatic }: BundleRecipe): UpstreamStage => {
  const scene = new Scene();
  const bundle = new BundleGroup();
  const left = upstreamBox(BOXES.left);
  const right = upstreamBox(BOXES.right);
  bundle.static = isStatic;
  bundle.add(left, right);
  scene.add(upstreamBox(BOXES.veil, VEIL_OPACITY), bundle);
  return { scene, bundle, left, right };
};

const drawTwice =
  (recipe: BundleRecipe): ClearedStep["upstream"] =>
  (renderer): void => {
    const { scene, bundle, left, right } = upstreamStage(recipe);
    const camera = viewCenter(VIEW);
    renderer.render(scene, camera);
    if (recipe.isChanged) {
      left.position.set(MOVED_TO.x, MOVED_TO.y, MOVED_TO.zz);
      right.visible = false;
      bundle.add(upstreamBox(BOXES.late));
    }
    bundle.needsUpdate = recipe.asksUpdate;
    renderer.render(scene, camera);
  };

/** @hime5 effect-three.pixel-match.bundle-port-stage */
interface PortStage {
  readonly scene: ReturnType<typeof createSceneHandle>;
  readonly bundle: ReturnType<typeof createBundleGroup>;
  readonly left: ReturnType<typeof createMesh>;
  readonly right: ReturnType<typeof createMesh>;
}

const portStage = ({ isStatic }: BundleRecipe): PortStage => {
  const scene = createSceneHandle();
  const bundle = createBundleGroup({ isStatic });
  const left = portBox(BOXES.left);
  const right = portBox(BOXES.right);
  bundle.add(left, right);
  scene.add(portBox(BOXES.veil, VEIL_OPACITY), bundle);
  return { scene, bundle, left, right };
};

const portTwice = (recipe: BundleRecipe): ClearedStep["port"] =>
  Effect.fn(function* drawBundle(renderer) {
    const { scene, bundle, left, right } = portStage(recipe);
    const input = { scene, camera: PORT_VIEW, materials: {} };
    yield* renderer.renderScene(input);
    if (recipe.isChanged) {
      left.position.set(MOVED_TO.x, MOVED_TO.y, MOVED_TO.zz);
      right.visible = false;
      bundle.add(portBox(BOXES.late));
    }
    if (recipe.asksUpdate) {
      bundle.requestUpdate();
    }
    yield* renderer.renderScene(input);
  });

const bundleCase = (recipe: BundleRecipe): ReturnType<typeof flatCase> =>
  flatCase({
    name: `bundle group, ${recipe.name}`,
    steps: [{ upstream: drawTwice(recipe), port: portTwice(recipe) }],
  });

/** @hime5 effect-three.pixel-match.bundle-cases */
export const BUNDLE_CASES = EffArray.map(bundleCase)([
  { name: "left alone", isStatic: true, isChanged: false, asksUpdate: false },
  { name: "static and changed", isStatic: true, isChanged: true, asksUpdate: false },
  { name: "static and asked to update", isStatic: true, isChanged: true, asksUpdate: true },
  { name: "not static and changed", isStatic: false, isChanged: true, asksUpdate: false },
]);
