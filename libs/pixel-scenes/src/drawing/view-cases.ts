import { colorFromCssHex, createMat4, createSphere, vec3 } from "@effect-three/math/math";
import { NOTHING, STEP, WHOLE } from "@effect-three/numbers";
import { ambientLight, directionalLight } from "@effect-three/shading/lights";
import { lambertMaterial } from "@effect-three/shading/materials";
import { createArrayCamera, createPerspectiveCameraHandle } from "@effect-three/spatial/cameras";
import { boxGeometry, sphereGeometry } from "@effect-three/spatial/geometry";
import {
  createInstancedMeshHandle,
  createMesh,
  createSceneHandle,
} from "@effect-three/spatial/scene";
import { Array as EffArray, Option } from "effect";
import {
  AmbientLight,
  ArrayCamera,
  BoxGeometry,
  DirectionalLight,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshLambertMaterial,
  PerspectiveCamera,
  Sphere,
  SphereGeometry,
  Vector3,
  Vector4,
} from "three/webgpu";
import type { Material, Object3D } from "three/webgpu";

import type { SurfaceCase } from "#/scenes.ts";

/** @hime5 effect-three.pixel-match.view-window */
interface Window {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly eye: Readonly<{ x: number; y: number; zz: number }>;
  readonly layer?: number;
}

/** @hime5 effect-three.pixel-match.view-recipe */
interface ViewRecipe {
  readonly name: string;
  readonly windows: readonly Window[];
  readonly isCulledPerView?: boolean;
  readonly opacity?: number;
}

/** @hime5 effect-three.pixel-match.view-lens */
const LENS = { fov: 50, near: 0.1, far: 30 } as const;

/** @hime5 effect-three.pixel-match.view-shapes */
const SHAPE = {
  radius: 0.8,
  across: 24,
  down: 12,
  side: 0.9,
  aside: { x: 1.1, y: 0.3, zz: -0.4 },
  crowd: 4,
  gap: 0.9,
  lift: -0.9,
  tint: "#cc8855",
  tintBox: "#5588cc",
} as const;

/** @hime5 effect-three.pixel-match.view-lights */
const LIGHT = { sun: 2, sky: 0.4, place: { x: 1, y: 2, zz: 1.5 } } as const;

/** @hime5 effect-three.pixel-match.view-windows */
const WINDOWS: readonly Window[] = [
  { x: 0, y: 0, width: 48, height: 48, eye: { x: 0.13, y: 0.07, zz: 4 } },
  { x: 48, y: 0, width: 48, height: 48, eye: { x: 3, y: 1, zz: 2 }, layer: 1 },
  { x: 0, y: 48, width: 48, height: 48, eye: { x: -2, y: 3, zz: 2 } },
  { x: 48, y: 48, width: 48, height: 48, eye: { x: 0, y: -2, zz: 3.5 } },
];

/** @hime5 effect-three.pixel-match.view-wide */
const WIDE: Window = { x: 0, y: 0, width: 96, height: 96, eye: { x: 0.9, y: 0.7, zz: 3 } };

/** @hime5 effect-three.pixel-match.view-overlaps */
const OVERLAPS: readonly Window[] = [
  WIDE,
  { x: 30, y: 20, width: 60, height: 50, eye: { x: -1, y: 1, zz: 3 } },
];

const upstreamEye = ({ x, y, width, height, eye, layer = NOTHING }: Window): PerspectiveCamera => {
  const camera = new PerspectiveCamera(LENS.fov, width / height, LENS.near, LENS.far);
  camera.position.set(eye.x, eye.y, eye.zz);
  camera.lookAt(NOTHING, NOTHING, NOTHING);
  camera.layers.enable(layer);
  camera.updateMatrixWorld();
  return Object.assign(camera, { viewport: new Vector4(x, y, width, height) });
};

type OwnEye = ReturnType<typeof createPerspectiveCameraHandle>;

const ownEye = ({ eye, layer = NOTHING, ...viewport }: Window): OwnEye => {
  const camera = createPerspectiveCameraHandle({
    ...LENS,
    aspect: viewport.width / viewport.height,
  });
  camera.position.copy(eye);
  camera.lookAt(vec3());
  camera.layers.enable(layer);
  camera.updateMatrixWorld();
  camera.viewport = Option.some(viewport);
  return camera;
};

const upstreamBoxes = (paint: Material): readonly Object3D[] => {
  const box = new Mesh(new BoxGeometry(SHAPE.side, SHAPE.side, SHAPE.side), paint);
  box.position.set(SHAPE.aside.x, SHAPE.aside.y, SHAPE.aside.zz);
  box.layers.enable(WHOLE);
  const crowd = new InstancedMesh(box.geometry, paint, SHAPE.crowd);
  for (const index of EffArray.range(NOTHING, SHAPE.crowd - STEP)) {
    crowd.setMatrixAt(
      index,
      new Matrix4().makeTranslation(-index * SHAPE.gap, SHAPE.lift, NOTHING),
    );
  }
  return [box, crowd];
};

const upstreamObjects = (opacity: number): readonly Object3D[] => {
  const traits = { opacity, transparent: opacity < WHOLE };
  const ball = new Mesh(
    new SphereGeometry(SHAPE.radius, SHAPE.across, SHAPE.down),
    new MeshLambertMaterial({ color: SHAPE.tint, ...traits }),
  );
  return [ball, ...upstreamBoxes(new MeshLambertMaterial({ color: SHAPE.tintBox, ...traits }))];
};

type OwnMesh = ReturnType<typeof createMesh>;

const ownBall = (traits: Readonly<{ opacity: number; transparent: boolean }>): OwnMesh => {
  const { radius, across, down, tint } = SHAPE;
  return createMesh(
    sphereGeometry({ radius, widthSegments: across, heightSegments: down }),
    lambertMaterial({ id: "view-ball", color: colorFromCssHex(tint), ...traits }),
  );
};

const ownBoxes = (
  traits: Readonly<{ opacity: number; transparent: boolean }>,
): readonly (OwnMesh | ReturnType<typeof createInstancedMeshHandle>)[] => {
  const { side, tintBox, aside } = SHAPE;
  const paint = lambertMaterial({ id: "view-box", color: colorFromCssHex(tintBox), ...traits });
  const cube = boxGeometry({ width: side, height: side, depth: side });
  const box = createMesh(cube, paint);
  box.position.copy(aside);
  box.layers.enable(WHOLE);
  const crowd = createInstancedMeshHandle(cube, paint, SHAPE.crowd);
  for (const index of EffArray.range(NOTHING, SHAPE.crowd - STEP)) {
    crowd.setMatrixAt(index, createMat4().makeTranslation(-index * SHAPE.gap, SHAPE.lift, NOTHING));
  }
  return [box, crowd];
};

const ownObjects = (opacity: number): ReturnType<typeof createSceneHandle> => {
  const traits = { opacity, transparent: opacity < WHOLE };
  const scene = createSceneHandle();
  scene.add(ownBall(traits), ...ownBoxes(traits));
  return scene;
};

/** @hime5 effect-three.pixel-match.view-light-pairs */
const LIGHTS: SurfaceCase["lights"] = [
  {
    upstream: (): DirectionalLight => {
      const light = new DirectionalLight("#ffffff", LIGHT.sun);
      light.position.set(LIGHT.place.x, LIGHT.place.y, LIGHT.place.zz);
      return light;
    },
    port: () => directionalLight({ id: "view-sun", intensity: LIGHT.sun, position: LIGHT.place }),
  },
  {
    upstream: () => new AmbientLight("#ffffff", LIGHT.sky),
    port: () => ambientLight({ id: "view-sky", intensity: LIGHT.sky }),
  },
];

const viewed = ({
  name,
  windows,
  isCulledPerView = false,
  opacity = WHOLE,
}: ViewRecipe): SurfaceCase => ({
  name,
  upstream: () => new MeshLambertMaterial(),
  port: (id) => lambertMaterial({ id }),
  lights: LIGHTS,
  leastLit: 1500,
  camera: {
    upstream: () =>
      Object.assign(new ArrayCamera(EffArray.map(upstreamEye)(windows)), {
        perCameraFrustumCulled: isCulledPerView,
      }),
    port: () =>
      Object.assign(createArrayCamera(EffArray.map(ownEye)(windows)), {
        perCameraFrustumCulled: isCulledPerView,
      }),
  },
  scene: {
    upstream: () => upstreamObjects(opacity),
    port: () => ({ scene: ownObjects(opacity), materials: {} }),
  },
});

/** @hime5 effect-three.pixel-match.view-hidden */
const HIDDEN = { place: 40, radius: 0.5 } as const;

/** @hime5 effect-three.pixel-match.view-culled */
const CULLED: SurfaceCase = {
  name: "objects outside the view by their bounding sphere",
  upstream: () => new MeshLambertMaterial(),
  port: (id) => lambertMaterial({ id }),
  lights: LIGHTS,
  leastLit: 500,
  camera: {
    upstream: () => upstreamEye(WIDE),
    port: () => ownEye(WIDE),
  },
  scene: {
    upstream: (): readonly Object3D[] => {
      const objects = upstreamObjects(WHOLE);
      const [ball] = objects;
      if (ball instanceof Mesh && ball.geometry instanceof SphereGeometry) {
        const center = new Vector3(HIDDEN.place, NOTHING, NOTHING);
        ball.geometry.boundingSphere = new Sphere(center, HIDDEN.radius);
      }
      return objects;
    },
    port: (): ReturnType<NonNullable<SurfaceCase["scene"]>["port"]> => {
      const scene = createSceneHandle();
      const ball = ownBall({ opacity: 1, transparent: false });
      const center = vec3(HIDDEN.place, NOTHING, NOTHING);
      ball.geometry.boundingSphere = Option.some(createSphere(center, HIDDEN.radius));
      scene.add(ball, ...ownBoxes({ opacity: 1, transparent: false }));
      return { scene, materials: {} };
    },
  },
};

/** @hime5 effect-three.pixel-match.view-cases */
export const VIEW_CASES: readonly SurfaceCase[] = [
  viewed({ name: "array camera with four windows", windows: WINDOWS }),
  viewed({
    name: "array camera culling each window",
    windows: WINDOWS,
    isCulledPerView: true,
  }),
  viewed({ name: "array camera with overlapping glass", windows: OVERLAPS, opacity: 0.6 }),
  CULLED,
];
