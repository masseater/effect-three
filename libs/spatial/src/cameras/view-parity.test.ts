import { createMat4, createSphere, vec3 } from "@effect-three/math/math";
import { NO_ITEMS } from "@effect-three/numbers";
import { differs, oracleProperty, pass } from "@tanstack/oracles";
import { Array as EffArray, Equal, Option } from "effect";
import { array, boolean, integer, record } from "fast-check";
import {
  ArrayCamera,
  Box3,
  FrustumArray,
  InstancedMesh,
  Matrix4,
  Mesh,
  Object3D,
  PerspectiveCamera,
  Sphere,
  SphereGeometry,
  Sprite,
  Vector2,
  Vector3,
  WebGPUCoordinateSystem,
} from "three";

import { sphereGeometry } from "#/geometry/index.ts";
import {
  createFrustumArray,
  createInstancedMeshHandle,
  createMesh,
  createObject3D,
  createSprite,
} from "#/scene/index.ts";

import { createArrayCamera, createPerspectiveCameraHandle } from "./index.ts";

/** @hime5 effect-three.test.view-parity.plan */
const VIEW_PLAN = { runs: 300, half: 2, across: 8, down: 6, far: 20.37, near: 0.53 } as const;

/** @hime5 effect-three.test.view-parity.eye-shift */
const EYE_SHIFT = { x: 0.037, y: 0.053 } as const;

/** @hime5 effect-three.test.view-parity.seed */
const FIRST_SEED = 1;

/** @hime5 effect-three.test.view-parity.seeds */
const FIXED_SEEDS = [FIRST_SEED];

/** @hime5 effect-three.test.view-parity.place */
interface Place {
  readonly x: number;
  readonly y: number;
  readonly depth: number;
  readonly turn: number;
}

/** @hime5 effect-three.test.view-parity.case */
interface ViewCase {
  readonly eyes: readonly Place[];
  readonly object: Place;
  readonly crowd: readonly Place[];
  readonly size: number;
  readonly center: number;
  readonly isCopied: boolean;
}

type OwnEye = ReturnType<typeof createPerspectiveCameraHandle>;

const ownEye = ({ x, y, depth, turn }: Place): OwnEye => {
  const camera = createPerspectiveCameraHandle({ near: VIEW_PLAN.near, far: VIEW_PLAN.far });
  camera.position.set(x + EYE_SHIFT.x, y + EYE_SHIFT.y, depth);
  camera.rotation.y = turn;
  camera.updateMatrixWorld();
  return camera;
};

const upstreamEye = ({ x, y, depth, turn }: Place): PerspectiveCamera => {
  const camera = new PerspectiveCamera();
  Object.assign(camera, {
    near: VIEW_PLAN.near,
    far: VIEW_PLAN.far,
    coordinateSystem: WebGPUCoordinateSystem,
  });
  camera.updateProjectionMatrix();
  camera.position.set(x + EYE_SHIFT.x, y + EYE_SHIFT.y, depth);
  camera.rotation.y = turn;
  camera.updateMatrixWorld();
  return camera;
};

type OwnNode = Readonly<
  Pick<ReturnType<typeof createObject3D>, "position" | "rotation" | "scale" | "updateMatrixWorld">
>;

const pickCopy = <TViews>({ isCopied }: ViewCase, pair: readonly TViews[]): readonly TViews[] =>
  pair.slice(Number(isCopied));

const placeOwn = (node: OwnNode, { object, size }: ViewCase): void => {
  node.position.set(object.x, object.y, object.depth);
  node.rotation.y = object.turn;
  node.scale.setScalar(size);
  node.updateMatrixWorld();
};

const placeUpstream = (node: Object3D, { object, size }: ViewCase): void => {
  node.position.set(object.x, object.y, object.depth);
  node.rotation.y = object.turn;
  node.scale.setScalar(size);
  node.updateMatrixWorld();
};

const ownCrowd = (
  ball: ReturnType<typeof sphereGeometry>,
  plan: ViewCase,
): ReturnType<typeof createInstancedMeshHandle> => {
  const crowd = createInstancedMeshHandle(ball, "", plan.crowd.length);
  for (const [index, { x, y, depth }] of plan.crowd.entries()) {
    crowd.setMatrixAt(index, createMat4().makeTranslation(x, y, depth));
  }
  return crowd;
};

const ownObjects = (plan: ViewCase): readonly ReturnType<typeof createObject3D>[] => {
  const ball = sphereGeometry({
    radius: FIRST_SEED,
    widthSegments: VIEW_PLAN.across,
    heightSegments: VIEW_PLAN.down,
  });
  const sprite = createSprite();
  sprite.center.x = plan.center;
  const nodes = [createMesh(ball), sprite, ownCrowd(ball, plan), createObject3D()];
  for (const node of nodes) {
    placeOwn(node, plan);
  }
  return nodes;
};

const upstreamCrowd = ({ geometry, material }: Mesh, plan: ViewCase): InstancedMesh => {
  const crowd = new InstancedMesh(geometry, material, plan.crowd.length);
  for (const [index, { x, y, depth }] of plan.crowd.entries()) {
    crowd.setMatrixAt(index, new Matrix4().makeTranslation(x, y, depth));
  }
  return crowd;
};

const upstreamObjects = (plan: ViewCase): readonly Object3D[] => {
  const ball = new SphereGeometry(FIRST_SEED, VIEW_PLAN.across, VIEW_PLAN.down);
  const sprite = new Sprite();
  sprite.center = new Vector2(plan.center, sprite.center.y);
  const mesh = new Mesh(ball);
  const nodes = [mesh, sprite, upstreamCrowd(mesh, plan), new Object3D()];
  for (const node of nodes) {
    placeUpstream(node, plan);
  }
  return nodes;
};

const ownAnswers = (plan: ViewCase): readonly boolean[] => {
  const camera = createArrayCamera(EffArray.map(ownEye)(plan.eyes));
  const made = createFrustumArray(camera);
  const [views = made] = pickCopy(plan, [made, made.clone()]);
  const { x, y, depth } = plan.object;
  const center = vec3(x, y, depth);
  const corner = vec3(x + plan.size, y + plan.size, depth + plan.size);
  return [
    ...EffArray.map(views.intersectsObject.bind(views))(ownObjects(plan)),
    views.intersectsSphere(createSphere(center, plan.size)),
    views.intersectsBox({ min: center, max: corner }),
    views.containsPoint(center),
    Option.isSome(views.getFrustum(plan.crowd.length)),
    camera.clone().cameras.length > NO_ITEMS,
  ];
};

const upstreamAnswers = (plan: ViewCase): readonly boolean[] => {
  const camera = new ArrayCamera(EffArray.map(upstreamEye)(plan.eyes));
  const made = new FrustumArray().setFromArrayCamera(camera);
  const [views = made] = pickCopy(plan, [made, made.clone()]);
  const { x, y, depth } = plan.object;
  const center = new Vector3(x, y, depth);
  const corner = new Vector3(x + plan.size, y + plan.size, depth + plan.size);
  return [
    ...EffArray.map((node: Object3D) => node.intersectsFrustum(views))(upstreamObjects(plan)),
    views.intersectsSphere(new Sphere(center, plan.size)),
    views.intersectsBox(new Box3(center, corner)),
    views.containsPoint(center),
    Option.isSome(Option.fromNullishOr(views.getFrustum(plan.crowd.length))),
    new ArrayCamera().copy(camera).cameras.length > NO_ITEMS,
  ];
};

/** @hime5 effect-three.test.view-parity.place-history */
const placeHistory = record({
  x: integer({ min: -9, max: 9 }),
  y: integer({ min: -6, max: 6 }),
  depth: integer({ min: -25, max: 10 }),
  turn: integer({ min: -3, max: 3 }),
});

oracleProperty({
  id: "effect-three.cameras.views-cull-like-three",
  owns: [
    "src/cameras/array-camera.ts#createArrayCamera",
    "src/scene/frustum-array.ts#createFrustumArray",
  ],
  law: {
    statement: "The cameras of an array see the same objects, spheres, boxes and points as three.",
    authority: "three@0.188.0 ArrayCamera, FrustumArray, Frustum and Object3D.intersectsFrustum",
    limits: "Drawing into the window of each camera is compared in pixel-match.",
  },
  histories: {
    arbitrary: record({
      eyes: array(placeHistory, { maxLength: 3 }),
      object: placeHistory,
      crowd: array(placeHistory, { minLength: 1, maxLength: 4 }),
      size: integer({ min: 1, max: 6 }).map((step) => step / VIEW_PLAN.half),
      center: integer({ min: 0, max: 4 }).map((step) => step / VIEW_PLAN.half),
      isCopied: boolean(),
    }),
    runs: VIEW_PLAN.runs,
    fixedSeeds: FIXED_SEEDS,
  },
  model: () => true,
  driver: (plan, observe) => {
    observe("views", Equal.equals(ownAnswers(plan), upstreamAnswers(plan)));
  },
  check: (_plan, observations, expected) => {
    for (const { checkpoint, value } of observations) {
      if (value !== expected) {
        return differs(checkpoint, "three visibility", value, expected) ?? pass;
      }
    }
    return pass;
  },
});
