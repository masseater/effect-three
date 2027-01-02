import { NOTHING, WHOLE } from "@effect-three/numbers";
import { GpuRenderer } from "@effect-three/renderer/renderer";
import { basicMaterial } from "@effect-three/shading/materials";
import { boxGeometry } from "@effect-three/spatial/geometry";
import { createGroup, createMesh, createSceneHandle } from "@effect-three/spatial/scene";
import { Array as EffArray, Effect, Option, Predicate } from "effect";
import { BoxGeometry, Group, Mesh, MeshBasicNodeMaterial } from "three/webgpu";
import type { WebGPURenderer } from "three/webgpu";

import type { SurfaceCase } from "#/scenes.ts";

/** @hime5 effect-three.pixel-match.order-pane */
interface Pane {
  readonly depth: number;
  readonly across: number;
  readonly color: Readonly<{ red: number; green: number; blue: number }>;
  readonly opacity?: number;
  readonly ignoresDepth?: boolean;
  readonly renderOrder?: number;
  readonly groupOrder?: number;
}

/** @hime5 effect-three.pixel-match.order-pane-size */
const PANE_SIZE = { width: 1.4, height: 1.1, depth: 0.1 } as const;

const placePane = (
  mesh: Pick<ReturnType<typeof createMesh>, "position" | "renderOrder"> | Mesh,
  { across, depth, renderOrder = NOTHING }: Pane,
): void => {
  mesh.position.set(across, across, depth);
  mesh.renderOrder = renderOrder;
};

const upstreamPaneMaterial = (pane: Pane): MeshBasicNodeMaterial => {
  const material = new MeshBasicNodeMaterial({
    transparent: Predicate.isNotUndefined(pane.opacity),
    opacity: pane.opacity ?? WHOLE,
    depthTest: pane.ignoresDepth !== true,
  });
  material.color.setRGB(pane.color.red, pane.color.green, pane.color.blue);
  return material;
};

const upstreamPane = (pane: Pane): Mesh | Group => {
  const { width, height, depth } = PANE_SIZE;
  const mesh = new Mesh(new BoxGeometry(width, height, depth), upstreamPaneMaterial(pane));
  placePane(mesh, pane);
  if (Predicate.isUndefined(pane.groupOrder)) {
    return mesh;
  }
  const group = new Group();
  group.renderOrder = pane.groupOrder;
  return group.add(mesh);
};

const portPane = (pane: Pane, index: number): ReturnType<typeof createGroup> => {
  const material = basicMaterial({
    id: `pane-${String(index)}`,
    color: pane.color,
    transparent: Predicate.isNotUndefined(pane.opacity),
    opacity: pane.opacity ?? WHOLE,
    depthTest: pane.ignoresDepth !== true,
  });
  const mesh = createMesh(boxGeometry(PANE_SIZE), material);
  placePane(mesh, pane);
  if (Predicate.isUndefined(pane.groupOrder)) {
    return mesh;
  }
  const group = createGroup({ renderOrder: pane.groupOrder });
  group.add(mesh);
  return group;
};

const portPanes = (
  panes: readonly Pane[],
): ReturnType<NonNullable<SurfaceCase["scene"]>["port"]> => {
  const scene = createSceneHandle();
  scene.add(...EffArray.map(portPane)(panes));
  return { scene, materials: {} };
};

const paneCase = (name: string, panes: readonly Pane[]): SurfaceCase => ({
  name,
  upstream: () => new MeshBasicNodeMaterial(),
  port: (id) => basicMaterial({ id }),
  lights: [],
  scene: {
    upstream: () => EffArray.map(upstreamPane)(panes),
    port: () => portPanes(panes),
  },
});

/** @hime5 effect-three.pixel-match.order-colors */
const COLORS = {
  rose: { red: 0.8, green: 0.1, blue: 0.3 },
  leaf: { red: 0.1, green: 0.7, blue: 0.2 },
  lake: { red: 0.1, green: 0.3, blue: 0.9 },
} as const;

/** @hime5 effect-three.pixel-match.order-faces */
const FACES = [COLORS.rose, COLORS.leaf, COLORS.lake, COLORS.leaf, COLORS.lake, COLORS.rose];

const upstreamFace = ({ red, green, blue }: Pane["color"]): MeshBasicNodeMaterial => {
  const material = new MeshBasicNodeMaterial();
  material.color.setRGB(red, green, blue);
  return material;
};

const portFace = (color: Pane["color"], index: number): ReturnType<typeof basicMaterial> =>
  basicMaterial({ id: `face-${String(index)}`, color });

/** @hime5 effect-three.pixel-match.order-cube */
const CUBE = { width: 1.4, height: 1.3, depth: 1.5, widthSegments: 2 } as const;

/** @hime5 effect-three.pixel-match.order-faces-case */
const FACES_CASE: SurfaceCase = {
  name: "one material per face",
  upstream: () => new MeshBasicNodeMaterial(),
  port: (id) => basicMaterial({ id }),
  lights: [],
  scene: {
    upstream: () => {
      const geometry = new BoxGeometry(CUBE.width, CUBE.height, CUBE.depth, CUBE.widthSegments);
      return [new Mesh(geometry, EffArray.map(upstreamFace)(FACES))];
    },
    port: () => {
      const scene = createSceneHandle();
      scene.add(createMesh(boxGeometry(CUBE), EffArray.map(portFace)(FACES)));
      return { scene, materials: {} };
    },
  },
};

/** @hime5 effect-three.pixel-match.order-cases */
export const ORDER_CASES: readonly SurfaceCase[] = [
  paneCase("transparent panes added near first", [
    { depth: 0.5, across: 0.2, color: COLORS.rose, opacity: 0.5 },
    { depth: -0.5, across: -0.2, color: COLORS.leaf, opacity: 0.5 },
    { depth: 0, across: 0, color: COLORS.lake, opacity: 0.5 },
  ]),
  paneCase("opaque panes come before transparent ones whatever their order", [
    { depth: 0, across: 0.3, color: COLORS.rose, opacity: 0.5, renderOrder: -1 },
    { depth: -0.5, across: 0, color: COLORS.leaf, renderOrder: 5 },
  ]),
  paneCase("opaque panes without a depth test go near first", [
    { depth: -0.5, across: -0.2, color: COLORS.leaf, ignoresDepth: true },
    { depth: 0.5, across: 0.2, color: COLORS.rose, ignoresDepth: true },
  ]),
  paneCase("a group decides the order before its members", [
    { depth: 0.5, across: 0.2, color: COLORS.rose, opacity: 0.5, groupOrder: 1, renderOrder: -3 },
    { depth: -0.5, across: -0.2, color: COLORS.leaf, opacity: 0.5, groupOrder: 2 },
    { depth: 0, across: 0, color: COLORS.lake, opacity: 0.5, renderOrder: 4 },
  ]),
  FACES_CASE,
];

type DrawOrder = Parameters<Effect.Success<typeof GpuRenderer>["setDrawOrder"]>[0];

type UpstreamSort = Parameters<WebGPURenderer["setOpaqueSort"]>[0];

/** @hime5 effect-three.pixel-match.order-choice */
interface OrderChoice {
  readonly order: DrawOrder;
  readonly solid?: UpstreamSort;
  readonly blended?: UpstreamSort;
}

/** @hime5 effect-three.pixel-match.order-stack */
const STACK: readonly Pane[] = [
  { depth: 0.5, across: 0.2, color: COLORS.rose, ignoresDepth: true },
  { depth: -0.5, across: -0.2, color: COLORS.leaf, ignoresDepth: true, renderOrder: 1 },
  { depth: 0.3, across: 0.35, color: COLORS.lake, opacity: 0.5 },
  { depth: -0.3, across: -0.35, color: COLORS.rose, opacity: 0.5, renderOrder: 1 },
  { depth: 0, across: 0, color: COLORS.leaf, opacity: 0.5 },
];

const chosenOrderCase = (name: string, { order, solid, blended }: OrderChoice): SurfaceCase => ({
  ...paneCase(name, STACK),
  before: {
    upstream: (renderer): void => {
      renderer.sortObjects = order.isSorted ?? true;
      renderer.setOpaqueSort(Option.getOrNull(Option.fromUndefinedOr(solid)));
      renderer.setTransparentSort(Option.getOrNull(Option.fromUndefinedOr(blended)));
    },
    port: GpuRenderer.pipe(Effect.flatMap((renderer) => renderer.setDrawOrder(order))),
  },
});

/** @hime5 effect-three.pixel-match.chosen-order-cases */
export const CHOSEN_ORDER_CASES: readonly SurfaceCase[] = [
  chosenOrderCase("panes in the order they were added", { order: { isSorted: false } }),
  chosenOrderCase("panes in an order of their own", {
    order: {
      solid: (left, right) => left.renderOrder - right.renderOrder || right.depth - left.depth,
      blended: (left, right) => left.depth - right.depth,
    },
    solid: (left, right) =>
      (left.renderOrder ?? NOTHING) - (right.renderOrder ?? NOTHING) ||
      (right.z ?? NOTHING) - (left.z ?? NOTHING),
    blended: (left, right) => (left.z ?? NOTHING) - (right.z ?? NOTHING),
  }),
  chosenOrderCase("panes back in the usual order", { order: {} }),
];
