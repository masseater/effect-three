import { plane, vec3 } from "@effect-three/math/math";
import { GpuRenderer } from "@effect-three/renderer/renderer";
import { createDirectionalLight, shadowConfig } from "@effect-three/shading/lights";
import { lambertMaterial, standardMaterial } from "@effect-three/shading/materials";
import { boxGeometry, sphereGeometry } from "@effect-three/spatial/geometry";
import { createClippingGroup, createMesh, createSceneHandle } from "@effect-three/spatial/scene";
import { Array as EffArray, Effect, Option } from "effect";
import {
  BoxGeometry,
  ClippingGroup,
  DirectionalLight,
  DoubleSide,
  Mesh,
  MeshLambertMaterial,
  MeshStandardMaterial,
  PCFShadowMap,
  Plane,
  Scene,
  SphereGeometry,
  Vector3,
} from "three/webgpu";
import type { Material, Object3D } from "three/webgpu";

import type { SurfaceCase } from "#/scenes.ts";

/** @hime5 effect-three.pixel-match.clip-cut */
interface Cut {
  readonly x: number;
  readonly y: number;
  readonly zz: number;
  readonly constant: number;
}

/** @hime5 effect-three.pixel-match.clip-group */
interface ClipGroupPlan {
  readonly cuts: readonly Cut[];
  readonly clipIntersection?: boolean;
  readonly clipShadows?: boolean;
  readonly enabled?: boolean;
}

/** @hime5 effect-three.pixel-match.clip-plan */
interface ClipPlan {
  readonly name: string;
  readonly outer: ClipGroupPlan;
  readonly inner?: ClipGroupPlan;
  readonly isOverridden?: boolean;
  readonly isBallHidden?: boolean;
}

/** @hime5 effect-three.pixel-match.clip-places */
const PLACE = {
  sun: { x: 1.2, y: 2.5, zz: -1.6 },
  group: { x: 0.1, y: 0.05, turn: 0.4 },
  floor: -1.1,
  sunLevel: 3,
  mapSize: 256,
  bias: -0.005,
} as const;

/** @hime5 effect-three.pixel-match.clip-ball */
const BALL = { radius: 1, widthSegments: 32, heightSegments: 16 } as const;

/** @hime5 effect-three.pixel-match.clip-slab */
const SLAB = { width: 5, height: 0.2, depth: 5 } as const;

/** @hime5 effect-three.pixel-match.clip-cuts */
const CUT = {
  right: { x: -1, y: 0, zz: 0, constant: 0.33 },
  top: { x: 0, y: -1, zz: 0, constant: 0.41 },
  slant: { x: 0.6, y: 0, zz: -0.8, constant: 0.52 },
} as const;

/** @hime5 effect-three.pixel-match.clip-override-color */
const OVERRIDE_TINT = { red: 1, green: 0.5, blue: 0.25 } as const;

const ownGroupOf = ({ cuts, ...flags }: ClipGroupPlan): ReturnType<typeof createClippingGroup> =>
  createClippingGroup({
    ...flags,
    clippingPlanes: EffArray.map(({ x: nx, y: ny, zz, constant }: Cut) =>
      plane(vec3(nx, ny, zz), constant),
    )(cuts),
  });

const upstreamGroupOf = ({ cuts, ...flags }: ClipGroupPlan): ClippingGroup => {
  const group = Object.assign(new ClippingGroup(), flags);
  group.clippingPlanes = EffArray.map(
    ({ x: nx, y: ny, zz, constant }: Cut) => new Plane(new Vector3(nx, ny, zz), constant),
  )(cuts);
  return group;
};

const ownSun = (): ReturnType<typeof createDirectionalLight> => {
  const sun = createDirectionalLight({ intensity: PLACE.sunLevel });
  sun.position.set(PLACE.sun.x, PLACE.sun.y, PLACE.sun.zz);
  sun.castShadow = true;
  sun.shadow = shadowConfig({ mapSize: PLACE.mapSize, filter: "pcf", bias: PLACE.bias });
  return sun;
};

const upstreamSun = (): DirectionalLight => {
  const sun = new DirectionalLight("white", PLACE.sunLevel);
  sun.position.set(PLACE.sun.x, PLACE.sun.y, PLACE.sun.zz);
  sun.castShadow = true;
  sun.shadow.mapSize.set(PLACE.mapSize, PLACE.mapSize);
  sun.shadow.bias = PLACE.bias;
  return sun;
};

const ownBall = ({ isBallHidden = false }: ClipPlan): ReturnType<typeof createMesh> =>
  createMesh(
    sphereGeometry(BALL),
    standardMaterial({
      id: "clipped-ball",
      roughness: 0.6,
      side: "double",
      visible: !isBallHidden,
    }),
    { castShadow: true, receiveShadow: true },
  );

const upstreamBall = ({ isBallHidden = false }: ClipPlan): Mesh => {
  const shape = new SphereGeometry(BALL.radius, BALL.widthSegments, BALL.heightSegments);
  const skin = new MeshStandardMaterial({ roughness: 0.6, side: DoubleSide });
  skin.visible = !isBallHidden;
  return Object.assign(new Mesh(shape, skin), { castShadow: true, receiveShadow: true });
};

const ownNest = (plan: ClipPlan): ReturnType<typeof createClippingGroup> => {
  const outer = ownGroupOf(plan.outer);
  const inner = ownGroupOf(plan.inner ?? { cuts: [] });
  outer.position.set(PLACE.group.x, PLACE.group.y, PLACE.group.x);
  outer.rotation.set(PLACE.group.turn, PLACE.group.turn);
  inner.add(ownBall(plan));
  outer.add(inner);
  return outer;
};

const ownScene = (plan: ClipPlan, material: unknown): ReturnType<typeof createSceneHandle> => {
  const scene = createSceneHandle();
  const floor = createMesh(boxGeometry(SLAB), material, { receiveShadow: true });
  floor.position.y = PLACE.floor;
  scene.add(ownNest(plan), floor, ownSun());
  if (plan.isOverridden === true) {
    scene.overrideMaterial = Option.some(
      lambertMaterial({ id: "override", color: OVERRIDE_TINT, side: "double" }),
    );
  }
  return scene;
};

const overrideOnArrival = (node: Object3D): Object3D => {
  node.addEventListener("added", () => {
    if (node.parent instanceof Scene) {
      const { red, green, blue } = OVERRIDE_TINT;
      const skin = new MeshLambertMaterial({ side: DoubleSide });
      skin.color.setRGB(red, green, blue);
      node.parent.overrideMaterial = skin;
    }
  });
  return node;
};

const upstreamNest = (plan: ClipPlan): ClippingGroup => {
  const outer = upstreamGroupOf(plan.outer);
  const inner = upstreamGroupOf(plan.inner ?? { cuts: [] });
  outer.position.set(PLACE.group.x, PLACE.group.y, PLACE.group.x);
  outer.rotation.set(PLACE.group.turn, PLACE.group.turn, outer.rotation.z);
  inner.add(upstreamBall(plan));
  outer.add(inner);
  return outer;
};

const upstreamScene = (plan: ClipPlan, material: Material): readonly Object3D[] => {
  const outer = upstreamNest(plan);
  const floor = new Mesh(new BoxGeometry(SLAB.width, SLAB.height, SLAB.depth), material);
  floor.receiveShadow = true;
  floor.position.y = PLACE.floor;
  if (plan.isOverridden === true) {
    return [overrideOnArrival(outer), floor, upstreamSun()];
  }
  return [outer, floor, upstreamSun()];
};

const clipCase = (plan: ClipPlan): SurfaceCase => ({
  name: plan.name,
  upstream: () => new MeshStandardMaterial({ roughness: 0.6 }),
  port: (id) => standardMaterial({ id, roughness: 0.6 }),
  lights: [],
  scene: {
    upstream: (material) => upstreamScene(plan, material),
    port: (material) => ({ scene: ownScene(plan, material), materials: {} }),
  },
  before: {
    upstream: (renderer): void => {
      Object.assign(renderer.shadowMap, { enabled: true, type: PCFShadowMap });
    },
    port: GpuRenderer.pipe(Effect.flatMap((renderer) => renderer.setShadowMapEnabled(true))),
  },
});

/** @hime5 effect-three.pixel-match.clip-cases */
export const CLIP_CASES: readonly SurfaceCase[] = EffArray.map(clipCase)([
  { name: "ball cut by two planes", outer: { cuts: [CUT.right, CUT.top] } },
  {
    name: "ball cut where two planes meet",
    outer: { cuts: [CUT.right, CUT.top], clipIntersection: true },
  },
  {
    name: "ball and its shadow cut by a plane",
    outer: { cuts: [CUT.slant], clipShadows: true },
  },
  {
    name: "ball cut by nested groups",
    outer: { cuts: [CUT.slant] },
    inner: { cuts: [CUT.right, CUT.top], clipIntersection: true, clipShadows: true },
  },
  {
    name: "ball cut by nested meeting planes",
    outer: { cuts: [CUT.right], clipIntersection: true },
    inner: { cuts: [CUT.top], clipIntersection: true },
  },
  { name: "ball in a switched off cut", outer: { cuts: [CUT.right], enabled: false } },
  {
    name: "cut ball under an override material",
    outer: { cuts: [CUT.right] },
    isOverridden: true,
  },
  { name: "ball with a hidden material", outer: { cuts: [] }, isBallHidden: true },
]);
