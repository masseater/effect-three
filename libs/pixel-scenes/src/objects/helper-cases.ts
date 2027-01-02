import { createBox3, plane, vec3 } from "@effect-three/math/math";
import {
  createArrowHelper,
  createAxesHelper,
  createBox3Helper,
  createBoxHelper,
  createCameraHelper,
  createDirectionalLightHelper,
  createGridHelper,
  createHemisphereLightHelper,
  createPlaneHelper,
  createPointLightHelper,
  createPolarGridHelper,
  createSpotLightHelper,
} from "@effect-three/runtime/helpers";
import {
  createDirectionalLight,
  createHemisphereLight,
  createPointLight,
  createSpotLight,
} from "@effect-three/shading/lights";
import { lambertMaterial } from "@effect-three/shading/materials";
import { createPerspectiveCameraHandle } from "@effect-three/spatial/cameras";
import { boxGeometry } from "@effect-three/spatial/geometry";
import { createMesh, createSceneHandle } from "@effect-three/spatial/scene";
import { Array as EffArray } from "effect";
import {
  ArrowHelper,
  AxesHelper,
  Box3,
  Box3Helper,
  BoxGeometry,
  BoxHelper,
  CameraHelper,
  DirectionalLight,
  DirectionalLightHelper,
  GridHelper,
  HemisphereLight,
  HemisphereLightHelper,
  Mesh,
  MeshLambertMaterial,
  PerspectiveCamera,
  Plane,
  PlaneHelper,
  PointLight,
  PointLightHelper,
  PolarGridHelper,
  SpotLight,
  SpotLightHelper,
  Vector3,
  WebGPUCoordinateSystem,
} from "three/webgpu";
import type { Object3D } from "three/webgpu";

import type { SurfaceCase } from "#/scenes.ts";

type PortScene = ReturnType<NonNullable<SurfaceCase["scene"]>["port"]>;

type OwnScene = ReturnType<typeof createSceneHandle>;

/** @hime5 effect-three.pixel-match.helper-recipe */
interface HelperRecipe {
  readonly name: string;
  readonly own: (scene: OwnScene) => void;
  readonly upstream: () => readonly Object3D[];
}

/** @hime5 effect-three.pixel-match.helper-places */
const PLACE = {
  box: { x: -0.5, y: 0.1, zz: 0.2 },
  light: { x: 0.4, y: 0.5, zz: 0.3 },
  away: { x: -0.8, y: -0.3, zz: -0.4 },
  camera: { x: 0.2, y: 0.1, zz: 0.5 },
} as const;

/** @hime5 effect-three.pixel-match.helper-values */
const HELPER = {
  color: "#66ccff",
  ground: "#886644",
  size: 0.9,
  small: 0.25,
  grid: 2,
  cells: 6,
  rings: 3,
  turn: 0.4,
  reach: 1.5,
  angle: 0.4,
  near: 0.2,
  far: 1.6,
  fov: 40,
  aspect: 1.3,
  bright: 1,
  offset: 0.2,
  leastLit: 60,
} as const;

/** @hime5 effect-three.pixel-match.helper-slope */
const SLOPE = new Vector3(HELPER.size, HELPER.grid, HELPER.turn).normalize();

/** @hime5 effect-three.pixel-match.helper-own-slope */
const OWN_SLOPE = vec3(SLOPE.x, SLOPE.y, SLOPE.z);

const helperCase = (recipe: HelperRecipe): SurfaceCase => ({
  name: recipe.name,
  upstream: () => new MeshLambertMaterial(),
  port: (id) => lambertMaterial({ id }),
  lights: [],
  leastLit: HELPER.leastLit,
  scene: {
    upstream: recipe.upstream,
    port: (): PortScene => {
      const scene = createSceneHandle();
      recipe.own(scene);
      return { scene, materials: {} };
    },
  },
});

/** @hime5 effect-three.pixel-match.helper-floor-case */
const FLOORS: HelperRecipe = {
  name: "grid, axes and arrow helpers",
  own: (scene) => {
    const axes = createAxesHelper(HELPER.size);
    axes.position.y = HELPER.small;
    scene.add(
      createGridHelper({ size: HELPER.grid, divisions: HELPER.cells, color1: HELPER.color }),
      axes,
      createArrowHelper({ direction: OWN_SLOPE, origin: PLACE.away, length: HELPER.size }),
    );
  },
  upstream: () => {
    const axes = new AxesHelper(HELPER.size);
    axes.position.y = HELPER.small;
    const { x: px, y: py, zz } = PLACE.away;
    return [
      new GridHelper(HELPER.grid, HELPER.cells, HELPER.color),
      axes,
      new ArrowHelper(SLOPE, new Vector3(px, py, zz), HELPER.size),
    ];
  },
};

/** @hime5 effect-three.pixel-match.helper-box-case */
const BOXES: HelperRecipe = {
  name: "polar grid, box and plane helpers",
  own: (scene) => {
    const { size, small, rings, cells, turn } = HELPER;
    const box = createMesh(boxGeometry({ width: small, height: small, depth: size }));
    box.position.copy(PLACE.box);
    box.rotation.y = turn;
    scene.add(
      createPolarGridHelper({ radius: size, sectors: cells, rings, divisions: cells }),
      createBoxHelper(box, HELPER.color),
      createBox3Helper(createBox3(PLACE.away, PLACE.light)),
      createPlaneHelper(plane(OWN_SLOPE, HELPER.offset), size, HELPER.ground),
    );
  },
  upstream: () => {
    const { size, small, rings, cells, turn } = HELPER;
    const box = new Mesh(new BoxGeometry(small, small, size));
    box.position.set(PLACE.box.x, PLACE.box.y, PLACE.box.zz);
    box.rotation.y = turn;
    const { away, light } = PLACE;
    const bounds = new Box3(
      new Vector3(away.x, away.y, away.zz),
      new Vector3(light.x, light.y, light.zz),
    );
    return [
      new PolarGridHelper(size, cells, rings, cells),
      new BoxHelper(box, HELPER.color),
      new Box3Helper(bounds),
      new PlaneHelper(
        new Plane(SLOPE, HELPER.offset),
        size,
        new MeshLambertMaterial({ color: HELPER.ground }).color.getHex(),
      ),
    ];
  },
};

/** @hime5 effect-three.pixel-match.helper-camera-case */
const CAMERAS: HelperRecipe = {
  name: "camera helper",
  own: (scene) => {
    const { fov, aspect, near, far, turn } = HELPER;
    const camera = createPerspectiveCameraHandle({
      fov,
      aspect,
      near,
      far,
      position: PLACE.camera,
    });
    camera.rotation.y = turn;
    scene.add(camera, createCameraHelper(camera));
  },
  upstream: () => {
    const camera = new PerspectiveCamera(HELPER.fov, HELPER.aspect, HELPER.near, HELPER.far);
    camera.coordinateSystem = WebGPUCoordinateSystem;
    camera.position.set(PLACE.camera.x, PLACE.camera.y, PLACE.camera.zz);
    camera.rotation.y = HELPER.turn;
    return [camera, new CameraHelper(camera)];
  },
};

/** @hime5 effect-three.pixel-match.helper-light-case */
const LIGHTS: HelperRecipe = {
  name: "directional and spot light helpers",
  own: (scene) => {
    const { color, ground, reach, angle, small } = HELPER;
    const sun = createDirectionalLight({ color, position: PLACE.light });
    const lamp = createSpotLight({ color: ground, distance: reach, angle, position: PLACE.away });
    scene.add(
      sun,
      lamp,
      createDirectionalLightHelper(sun, { size: small }),
      createSpotLightHelper(lamp),
    );
  },
  upstream: () => {
    const { color, ground, reach, angle, small } = HELPER;
    const sun = new DirectionalLight(color);
    const lamp = new SpotLight(ground, HELPER.bright, reach, angle);
    sun.position.set(PLACE.light.x, PLACE.light.y, PLACE.light.zz);
    lamp.position.set(PLACE.away.x, PLACE.away.y, PLACE.away.zz);
    return [sun, lamp, new DirectionalLightHelper(sun, small), new SpotLightHelper(lamp)];
  },
};

/** @hime5 effect-three.pixel-match.helper-wire-case */
const WIRES: HelperRecipe = {
  name: "point and hemisphere light helpers",
  own: (scene) => {
    const { color, ground, small, size } = HELPER;
    const bulb = createPointLight({ color, position: PLACE.light });
    const sky = createHemisphereLight({ color, groundColor: ground, position: PLACE.away });
    scene.add(
      bulb,
      sky,
      createPointLightHelper(bulb, { sphereSize: small }),
      createHemisphereLightHelper(sky, { size, color: ground }),
    );
  },
  upstream: () => {
    const { color, ground, small, size } = HELPER;
    const bulb = new PointLight(color);
    const sky = new HemisphereLight(color, ground);
    bulb.position.set(PLACE.light.x, PLACE.light.y, PLACE.light.zz);
    sky.position.set(PLACE.away.x, PLACE.away.y, PLACE.away.zz);
    return [
      bulb,
      sky,
      new PointLightHelper(bulb, small),
      new HemisphereLightHelper(sky, size, ground),
    ];
  },
};

/** @hime5 effect-three.pixel-match.helper-cases */
export const HELPER_CASES: readonly SurfaceCase[] = EffArray.map(helperCase)([
  FLOORS,
  BOXES,
  CAMERAS,
  LIGHTS,
  WIRES,
]);
