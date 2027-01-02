import { GpuRenderer } from "@effect-three/renderer/renderer";
import {
  createAmbientLight,
  createDirectionalLight,
  createHemisphereLight,
  createPointLight,
  createRectAreaLight,
  createSpotLight,
  shadowConfig,
} from "@effect-three/shading/lights";
import { standardMaterial } from "@effect-three/shading/materials";
import { boxGeometry, sphereGeometry } from "@effect-three/spatial/geometry";
import { createGroup, createMesh, createSceneHandle } from "@effect-three/spatial/scene";
import { Array as EffArray, Effect } from "effect";
import {
  AmbientLight,
  BoxGeometry,
  DirectionalLight,
  Group,
  HemisphereLight,
  Mesh,
  MeshStandardMaterial,
  PCFShadowMap,
  PointLight,
  RectAreaLight,
  SphereGeometry,
  SpotLight,
} from "three/webgpu";
import type { Light, Material, Object3D } from "three/webgpu";

import type { SurfaceCase } from "./scenes.ts";

type OwnLight = ReturnType<typeof createAmbientLight>;

/** @hime5 effect-three.pixel-match.graph-recipe */
interface GraphRecipe {
  readonly name: string;
  readonly own: () => readonly OwnLight[];
  readonly upstream: () => readonly Light[];
  readonly isShadowed?: boolean;
}

/** @hime5 effect-three.pixel-match.graph-tints */
const TINT = { warm: "#ffc080", cool: "#80a0ff", earth: "#604020" } as const;

/** @hime5 effect-three.pixel-match.graph-levels */
const LEVEL = { sun: 2, lamp: 30, bulb: 20, sky: 0.8, panel: 5, dim: 0.2, mapSize: 256 } as const;

/** @hime5 effect-three.pixel-match.graph-places */
const PLACE = {
  rig: { x: 0.4, y: 0.6, zz: 0.2, turn: 0.7, tilt: 0.3, size: 1.2 },
  high: { x: 1.5, y: 2.5, zz: 1 },
  aside: { x: -2, y: 1.5, zz: 1.5 },
  aim: { x: 0.3, y: -0.4, zz: -0.2 },
  floor: -1.1,
} as const;

/** @hime5 effect-three.pixel-match.graph-cone */
const CONE = {
  distance: 12,
  angle: 0.5,
  penumbra: 0.4,
  width: 2,
  height: 1,
  bias: -0.005,
} as const;

/** @hime5 effect-three.pixel-match.graph-ball */
const BALL = { radius: 1, widthSegments: 32, heightSegments: 16 } as const;

/** @hime5 effect-three.pixel-match.graph-slab */
const SLAB = { width: 5, height: 0.2, depth: 5 } as const;

/** @hime5 effect-three.src.graph-cases.spot */
type Spot = Readonly<{ x: number; y: number; zz: number }>;

const placeOwn = (light: OwnLight, { x: px, y: py, zz }: Spot, aim?: Spot): OwnLight => {
  light.position.set(px, py, zz);
  light.target.position.copy(aim ?? light.target.position);
  return light;
};

const placeUpstream = <Lamp extends Light>(light: Lamp, { x: px, y: py, zz }: Spot): Lamp => {
  light.position.set(px, py, zz);
  return light;
};

const ownSun = (): OwnLight => {
  const sun = createDirectionalLight({ color: TINT.warm, intensity: LEVEL.sun });
  return placeOwn(sun, PLACE.high, PLACE.aim);
};

const upstreamSun = (): DirectionalLight => {
  const sun = placeUpstream(new DirectionalLight(TINT.warm, LEVEL.sun), PLACE.high);
  sun.target.position.set(PLACE.aim.x, PLACE.aim.y, PLACE.aim.zz);
  return sun;
};

const ownLamp = (): OwnLight => {
  const { distance, angle, penumbra } = CONE;
  const shape = { color: TINT.cool, intensity: LEVEL.lamp, distance, angle, penumbra };
  return placeOwn(createSpotLight(shape), PLACE.aside);
};

const upstreamLamp = (): SpotLight => {
  const { distance, angle, penumbra } = CONE;
  const lamp = new SpotLight(TINT.cool, LEVEL.lamp, distance, angle, penumbra);
  return placeUpstream(lamp, PLACE.aside);
};

const ownBulb = (): OwnLight =>
  placeOwn(createPointLight({ color: TINT.warm, intensity: LEVEL.bulb }), PLACE.high);

const upstreamBulb = (): PointLight =>
  placeUpstream(new PointLight(TINT.warm, LEVEL.bulb), PLACE.high);

const ownSky = (): OwnLight =>
  createHemisphereLight({ color: TINT.cool, groundColor: TINT.earth, intensity: LEVEL.sky });

const upstreamSky = (): HemisphereLight => new HemisphereLight(TINT.cool, TINT.earth, LEVEL.sky);

const ownPanel = (): OwnLight => {
  const { width, height } = CONE;
  const panel = createRectAreaLight({ color: TINT.warm, intensity: LEVEL.panel, width, height });
  placeOwn(panel, PLACE.high).lookAt(PLACE.aim);
  return panel;
};

const upstreamPanel = (): RectAreaLight => {
  const panel = new RectAreaLight(TINT.warm, LEVEL.panel, CONE.width, CONE.height);
  placeUpstream(panel, PLACE.high).lookAt(PLACE.aim.x, PLACE.aim.y, PLACE.aim.zz);
  return panel;
};

const castOwn = (light: OwnLight): OwnLight => {
  light.uuid = `9--${light.lightKind}`;
  light.castShadow = true;
  light.shadow = {
    ...shadowConfig({ mapSize: LEVEL.mapSize, filter: "pcf", bias: CONE.bias }),
  };
  return light;
};

const castUpstream = <Lamp extends DirectionalLight | PointLight | SpotLight>(
  light: Lamp,
): Lamp => {
  light.castShadow = true;
  light.shadow.mapSize.set(LEVEL.mapSize, LEVEL.mapSize);
  light.shadow.bias = CONE.bias;
  return light;
};

const hide = <Lamp extends { visible: boolean }>(light: Lamp): Lamp => {
  light.visible = false;
  return light;
};

const ownRig = ({ own }: GraphRecipe): ReturnType<typeof createGroup> => {
  const rig = createGroup();
  const { x: px, y: py, zz, turn, tilt, size } = PLACE.rig;
  rig.position.set(px, py, zz);
  rig.rotation.set(tilt, turn);
  rig.scale.setScalar(size);
  rig.add(...own());
  return rig;
};

const ownScene = (recipe: GraphRecipe, material: unknown): ReturnType<typeof createSceneHandle> => {
  const scene = createSceneHandle();
  const shade = { castShadow: true, receiveShadow: true };
  const floor = createMesh(boxGeometry(SLAB), material, shade);
  floor.position.y = PLACE.floor;
  scene.add(createMesh(sphereGeometry(BALL), material, shade), floor, ownRig(recipe));
  return scene;
};

const upstreamRig = ({ upstream }: GraphRecipe): Group => {
  const rig = new Group();
  const { x: px, y: py, zz, turn, tilt, size } = PLACE.rig;
  rig.position.set(px, py, zz);
  rig.rotation.x = tilt;
  rig.rotation.y = turn;
  rig.scale.setScalar(size);
  rig.add(...upstream());
  return rig;
};

const upstreamScene = (recipe: GraphRecipe, material: Material): readonly Object3D[] => {
  const ball = new SphereGeometry(BALL.radius, BALL.widthSegments, BALL.heightSegments);
  const floor = new Mesh(new BoxGeometry(SLAB.width, SLAB.height, SLAB.depth), material);
  floor.position.y = PLACE.floor;
  return EffArray.map((node: Object3D) =>
    Object.assign(node, { castShadow: true, receiveShadow: true }),
  )([new Mesh(ball, material), floor, upstreamRig(recipe)]);
};

const graphCase = (recipe: GraphRecipe): SurfaceCase => ({
  name: recipe.name,
  upstream: () => new MeshStandardMaterial({ roughness: 0.6 }),
  port: (id) => standardMaterial({ id, roughness: 0.6 }),
  lights: [],
  scene: {
    upstream: (material) => upstreamScene(recipe, material),
    port: (material) => ({ scene: ownScene(recipe, material), materials: {} }),
  },
  before: {
    upstream: (renderer): void => {
      const enabled = recipe.isShadowed ?? false;
      Object.assign(renderer.shadowMap, { enabled, type: PCFShadowMap });
    },
    port: GpuRenderer.pipe(
      Effect.flatMap((renderer) => renderer.setShadowMapEnabled(recipe.isShadowed ?? false)),
    ),
  },
});

/** @hime5 effect-three.pixel-match.graph-cases */
export const GRAPH_CASES: readonly SurfaceCase[] = EffArray.map(graphCase)([
  { name: "sun inside a turned group", own: () => [ownSun()], upstream: () => [upstreamSun()] },
  { name: "lamp inside a turned group", own: () => [ownLamp()], upstream: () => [upstreamLamp()] },
  { name: "bulb inside a turned group", own: () => [ownBulb()], upstream: () => [upstreamBulb()] },
  { name: "sky inside a turned group", own: () => [ownSky()], upstream: () => [upstreamSky()] },
  {
    name: "panel inside a turned group",
    own: () => [ownPanel()],
    upstream: () => [upstreamPanel()],
  },
  {
    name: "hidden and cloned lights in a group",
    own: () => [
      hide(ownLamp()),
      ownSun().clone(),
      createAmbientLight({ color: TINT.cool, intensity: LEVEL.dim }),
    ],
    upstream: () => [
      hide(upstreamLamp()),
      upstreamSun().clone(),
      new AmbientLight(TINT.cool, LEVEL.dim),
    ],
  },
  {
    name: "shadows of lights in a group",
    isShadowed: true,
    own: () => [castOwn(ownSun()), castOwn(ownLamp())],
    upstream: () => [castUpstream(upstreamSun()), castUpstream(upstreamLamp())],
  },
  {
    name: "shadow of a bulb in a group",
    isShadowed: true,
    own: () => [castOwn(ownBulb()), ownSky()],
    upstream: () => [castUpstream(upstreamBulb()), upstreamSky()],
  },
]);
