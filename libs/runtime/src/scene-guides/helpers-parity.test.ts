import { createBox3, createMat4, plane, vec3 } from "@effect-three/math/math";
import {
  createDirectionalLight,
  createHemisphereLight,
  createPointLight,
  createSpotLight,
} from "@effect-three/shading/lights";
import {
  createOrthographicCameraHandle,
  createPerspectiveCameraHandle,
} from "@effect-three/spatial/cameras";
import { boxGeometry } from "@effect-three/spatial/geometry";
import {
  createBone,
  createInstancedMeshHandle,
  createMesh,
  createObject3D,
} from "@effect-three/spatial/scene";
import { differs, oracleProperty, pass } from "@tanstack/oracles";
import { Array as EffArray, Option, Predicate, pipe } from "effect";
import { boolean, constantFrom, integer, record } from "fast-check";
import {
  ArrowHelper,
  AxesHelper,
  Bone,
  Box3,
  Box3Helper,
  BoxGeometry,
  BoxHelper,
  CameraHelper,
  Color,
  DirectionalLight,
  DirectionalLightHelper,
  GridHelper,
  HemisphereLight,
  HemisphereLightHelper,
  InstancedMesh,
  Matrix4,
  Mesh,
  Object3D,
  OrthographicCamera,
  PerspectiveCamera,
  Plane,
  PlaneHelper,
  PointLight,
  PointLightHelper,
  PolarGridHelper,
  SkeletonHelper,
  SpotLight,
  SpotLightHelper,
  Vector3,
  WebGPUCoordinateSystem,
} from "three";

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
  createSkeletonHelper,
  createSpotLightHelper,
} from "./index.ts";

/** @hime5 effect-three.test.helpers-parity.plan */
const HELPER_PLAN = { tolerance: 2e-3, runs: 400, grain: 8, reach: 31, far: 40 } as const;

/** @hime5 effect-three.test.helpers-parity.seed */
const FIRST_SEED = 1;

/** @hime5 effect-three.test.helpers-parity.seeds */
const FIXED_SEEDS = [FIRST_SEED];

/** @hime5 effect-three.test.helpers-parity.case */
interface HelperCase {
  readonly kind: string;
  readonly first: number;
  readonly second: number;
  readonly third: number;
  readonly size: number;
  readonly count: number;
  readonly color: string;
  readonly other: string;
  readonly isTinted: boolean;
}

type OwnNode = Readonly<Pick<ReturnType<typeof createObject3D>, "traverse" | "updateMatrixWorld">>;

type UpstreamNode = Readonly<Pick<Object3D, "traverse" | "updateMatrixWorld">>;

/** @hime5 effect-three.test.helpers-parity.compared-helpers */
interface HelperPair {
  readonly own: OwnNode;
  readonly upstream: UpstreamNode;
}

/** @hime5 effect-three.test.helpers-parity.look-keys */
const LOOK_KEYS = [
  "vertexColors",
  "wireframe",
  "fog",
  "toneMapped",
  "transparent",
  "depthTest",
  "depthWrite",
];

const propertyOf = (holder: unknown, name: string): unknown => {
  if (Predicate.hasProperty(holder, name)) {
    return holder[name];
  }
  return "absent";
};

const lookOf = (material: unknown): readonly unknown[] =>
  EffArray.map((name: string) => propertyOf(material, name) === true)(LOOK_KEYS);

const rowsOf = (geometry: unknown, name: string): readonly unknown[] => {
  const array = propertyOf(propertyOf(propertyOf(geometry, "attributes"), name), "array");
  if (array instanceof Float32Array) {
    return [...array];
  }
  return ["none"];
};

const drawnState = (node: object, channels: readonly string[]): readonly unknown[] => {
  const geometry = propertyOf(node, "geometry");
  const material = propertyOf(node, "material");
  if (!Predicate.isObject(geometry) || !Predicate.isObject(material)) {
    return [];
  }
  const tint = propertyOf(material, "color");
  const state = [
    ...rowsOf(geometry, "position"),
    ...lookOf(material),
    propertyOf(material, "opacity"),
    ...EffArray.map((channel: string) => propertyOf(tint, channel))(channels),
  ];
  if (propertyOf(material, "vertexColors") === true) {
    return [...state, ...rowsOf(geometry, "color")];
  }
  return state;
};

const ownState = (root: OwnNode): readonly unknown[] => {
  const seen: unknown[] = [];
  root.traverse((node) => {
    seen.push(...node.matrixWorld.elements, ...drawnState(node, ["red", "green", "blue"]));
  });
  return seen;
};

const upstreamState = (root: UpstreamNode): readonly unknown[] => {
  const seen: unknown[] = [];
  root.traverse((node) => {
    seen.push(...node.matrixWorld.elements, ...drawnState(node, ["r", "g", "b"]));
  });
  return seen;
};

const optionalColor = ({ isTinted, other }: HelperCase): Readonly<{ color?: string }> => {
  if (isTinted) {
    return { color: other };
  }
  return {};
};

type Posed = Pick<ReturnType<typeof createObject3D>, "position" | "rotation" | "scale">;

const poseOwn = ({ position, rotation, scale }: Posed, plan: HelperCase): void => {
  position.set(plan.first, plan.second, plan.third);
  rotation.set(plan.second, plan.first);
  scale.setScalar(plan.size);
};

const poseUpstream = (node: Object3D, plan: HelperCase): void => {
  node.position.set(plan.first, plan.second, plan.third);
  node.rotation.x = plan.second;
  node.rotation.y = plan.first;
  node.scale.setScalar(plan.size);
};

type OwnRoot = ReturnType<typeof createObject3D>;

const rootsOf = (plan: HelperCase): Readonly<{ own: OwnRoot; upstream: Object3D }> => {
  const own = createObject3D();
  const upstream = new Object3D();
  poseOwn(own, plan);
  poseUpstream(upstream, plan);
  return { own, upstream };
};

const gridPair = (plan: HelperCase): HelperPair => {
  const { size, count, color, other } = plan;
  const roots = rootsOf(plan);
  roots.own.add(createGridHelper({ size, divisions: count, color1: color, color2: other }));
  roots.upstream.add(new GridHelper(size, count, color, other));
  return roots;
};

const polarPair = (plan: HelperCase): HelperPair => {
  const { size, count, color, other } = plan;
  const options = { radius: size, sectors: count, rings: count, divisions: count };
  const roots = rootsOf(plan);
  roots.own.add(createPolarGridHelper({ ...options, color1: color, color2: other }));
  roots.upstream.add(new PolarGridHelper(size, count, count, count, color, other));
  return roots;
};

const axesPair = (plan: HelperCase): HelperPair => {
  const own = createAxesHelper(plan.size);
  const upstream = new AxesHelper(plan.size);
  if (plan.isTinted) {
    own.setColors({ x: plan.color, y: plan.other, zz: plan.color });
    upstream.setColors(plan.color, plan.other, plan.color);
  }
  return { own, upstream };
};

type ArrowHandle = ReturnType<typeof createArrowHelper>;

const ownArrow = (plan: HelperCase, { x: dx, y: dy, z: depth }: Vector3): ArrowHandle => {
  const { first, third, size, color } = plan;
  const direction = vec3(dx, dy, depth);
  const arrow = createArrowHelper({ direction, origin: vec3(third), length: size, color });
  if (plan.isTinted) {
    arrow.setColor(plan.other);
    arrow.setLength({ length: size, headLength: first });
  }
  return arrow;
};

const upstreamArrow = (plan: HelperCase, direction: Vector3): ArrowHelper => {
  const { first, third, size, color } = plan;
  const arrow = new ArrowHelper(direction, new Vector3().setX(third), size, color);
  if (plan.isTinted) {
    arrow.setColor(plan.other);
    arrow.setLength(size, first);
  }
  return arrow;
};

const arrowPair = (plan: HelperCase): HelperPair => {
  const direction = new Vector3(plan.first, plan.second, plan.third).normalize();
  const roots = rootsOf(plan);
  const arrow = ownArrow(plan, direction);
  const original = upstreamArrow(plan, direction);
  roots.own.add(arrow, arrow.clone());
  roots.upstream.add(original, original.clone());
  return roots;
};

const box3Pair = (plan: HelperCase): HelperPair => {
  const { first, second, third, size, color } = plan;
  const roots = rootsOf(plan);
  const min = vec3(first, second, third);
  const max = vec3(first + size, second + size, third + first);
  roots.own.add(createBox3Helper(createBox3(min, max), color));
  const upstreamMax = new Vector3(max.x, max.y, max.zz);
  const upstreamBox = new Box3(new Vector3(first, second, third), upstreamMax);
  roots.upstream.add(new Box3Helper(upstreamBox, color));
  return roots;
};

const ownCrowd = ({ count, first }: HelperCase): ReturnType<typeof createInstancedMeshHandle> => {
  const crowd = createInstancedMeshHandle(boxGeometry(), "", count);
  for (const index of Array.from({ length: count }).keys()) {
    crowd.setMatrixAt(index, createMat4().makeTranslation(index, first, index));
  }
  return crowd;
};

const upstreamCrowd = ({ count, first }: HelperCase): InstancedMesh => {
  const crowd = new InstancedMesh(new BoxGeometry(), new Mesh().material, count);
  for (const index of Array.from({ length: count }).keys()) {
    crowd.setMatrixAt(index, new Matrix4().makeTranslation(index, first, index));
  }
  return crowd;
};

const boxPair = (plan: HelperCase): HelperPair => {
  const roots = rootsOf(plan);
  const inner = createMesh(boxGeometry());
  const upstreamInner = new Mesh(new BoxGeometry());
  poseOwn(inner, plan);
  poseUpstream(upstreamInner, plan);
  roots.own.add(inner, ownCrowd(plan));
  roots.upstream.add(upstreamInner, upstreamCrowd(plan));
  return {
    own: createBoxHelper(roots.own, plan.color),
    upstream: new BoxHelper(roots.upstream, plan.color),
  };
};

const planePair = (plan: HelperCase): HelperPair => {
  const { first, second, third, size, color } = plan;
  const normal = new Vector3(first, second, third).normalize();
  const roots = rootsOf(plan);
  const { x: nx, y: ny, z: depth } = normal;
  const watched = plane(vec3(nx, ny, depth), third);
  roots.own.add(createPlaneHelper(watched, size, color));
  const hex = new Color(color).getHex();
  roots.upstream.add(new PlaneHelper(new Plane(normal, third), size, hex));
  return roots;
};

const ownLens = ({ size, color, other, isTinted }: HelperCase): readonly OwnRoot[] => {
  const camera = createPerspectiveCameraHandle({ aspect: size, far: HELPER_PLAN.far });
  const helper = createCameraHelper(camera);
  if (isTinted) {
    helper.setColors({ frustum: color, cone: other, up: color, target: other, cross: color });
  }
  return [camera, helper];
};

const upstreamLens = ({ size, color, other, isTinted }: HelperCase): readonly Object3D[] => {
  const camera = new PerspectiveCamera();
  Object.assign(camera, {
    aspect: size,
    far: HELPER_PLAN.far,
    coordinateSystem: WebGPUCoordinateSystem,
  });
  const helper = new CameraHelper(camera);
  if (isTinted) {
    const tint = new Color(color);
    helper.setColors(tint, new Color(other), tint, new Color(other), tint);
  }
  return [camera, helper];
};

const perspectivePair = (plan: HelperCase): HelperPair => {
  const roots = rootsOf(plan);
  roots.own.add(...ownLens(plan));
  roots.upstream.add(...upstreamLens(plan));
  return roots;
};

const flatPair = (plan: HelperCase): HelperPair => {
  const { size } = plan;
  const camera = createOrthographicCameraHandle({
    left: -size,
    right: size,
    top: size,
    bottom: -size,
  });
  const upstreamCamera = new OrthographicCamera(-size, size, size, -size, camera.near, camera.far);
  upstreamCamera.coordinateSystem = WebGPUCoordinateSystem;
  return { own: createCameraHelper(camera), upstream: new CameraHelper(upstreamCamera) };
};

const growOwnBones = (root: OwnRoot, plan: HelperCase): void => {
  let parent = root;
  for (const bone of Array.from({ length: plan.count }, () => createBone())) {
    poseOwn(bone, plan);
    parent.add(bone);
    parent = bone;
  }
  root.updateMatrixWorld();
};

const growUpstreamBones = (root: Object3D, plan: HelperCase): void => {
  let parent = root;
  for (const bone of Array.from({ length: plan.count }, () => new Bone())) {
    poseUpstream(bone, plan);
    parent.add(bone);
    parent = bone;
  }
  root.updateMatrixWorld();
};

const skeletonPair = (plan: HelperCase): HelperPair => {
  const roots = rootsOf(plan);
  growOwnBones(roots.own, plan);
  growUpstreamBones(roots.upstream, plan);
  return { own: createSkeletonHelper(roots.own), upstream: new SkeletonHelper(roots.upstream) };
};

type OwnLight = ReturnType<typeof createPointLight>;

const lightRoots = (
  plan: HelperCase,
  light: OwnLight,
  upstreamLight: Object3D,
): ReturnType<typeof rootsOf> => {
  const roots = rootsOf(plan);
  poseOwn(light, plan);
  poseUpstream(upstreamLight, plan);
  roots.own.add(light);
  roots.upstream.add(upstreamLight);
  return roots;
};

const aimBoth = (
  own: OwnLight,
  upstream: Readonly<{ target: Object3D }>,
  plan: HelperCase,
): void => {
  own.target.position.set(plan.third, plan.first, plan.second);
  upstream.target.position.set(plan.third, plan.first, plan.second);
};

const directionalPair = (plan: HelperCase): HelperPair => {
  const light = createDirectionalLight({ color: plan.color });
  const upstreamLight = new DirectionalLight(plan.color);
  aimBoth(light, upstreamLight, plan);
  const roots = lightRoots(plan, light, upstreamLight);
  const options = optionalColor(plan);
  roots.own.add(createDirectionalLightHelper(light, { size: plan.size, ...options }));
  roots.upstream.add(new DirectionalLightHelper(upstreamLight, plan.size, options.color));
  return roots;
};

const refreshed = (
  roots: HelperPair,
  ...helpers: readonly Readonly<{ update: () => void }>[]
): HelperPair => {
  for (const helper of helpers) {
    helper.update();
  }
  return roots;
};

const spotPair = (plan: HelperCase): HelperPair => {
  const light = createSpotLight({ color: plan.color, distance: plan.count });
  const upstreamLight = new SpotLight(plan.color, FIRST_SEED, plan.count);
  aimBoth(light, upstreamLight, plan);
  const roots = lightRoots(plan, light, upstreamLight);
  const helper = createSpotLightHelper(light, { color: plan.other });
  const upstreamHelper = new SpotLightHelper(upstreamLight, plan.other);
  roots.own.add(helper);
  roots.upstream.add(upstreamHelper);
  return refreshed(roots, helper, upstreamHelper);
};

const pointPair = (plan: HelperCase): HelperPair => {
  const light = createPointLight({ color: plan.color });
  const upstreamLight = new PointLight(plan.color);
  const roots = lightRoots(plan, light, upstreamLight);
  const options = optionalColor(plan);
  roots.own.add(createPointLightHelper(light, { sphereSize: plan.size, ...options }));
  roots.upstream.add(new PointLightHelper(upstreamLight, plan.size, options.color));
  return roots;
};

const hemispherePair = (plan: HelperCase): HelperPair => {
  const light = createHemisphereLight({ color: plan.color, groundColor: plan.other });
  const upstreamLight = new HemisphereLight(plan.color, plan.other);
  const roots = lightRoots(plan, light, upstreamLight);
  const options = optionalColor(plan);
  roots.own.add(createHemisphereLightHelper(light, { size: plan.size, ...options }));
  roots.upstream.add(new HemisphereLightHelper(upstreamLight, plan.size, options.color));
  return roots;
};

/** @hime5 effect-three.test.helpers-parity.builders */
const BUILDERS: Readonly<Record<string, (plan: HelperCase) => HelperPair>> = {
  grid: gridPair,
  polar: polarPair,
  axes: axesPair,
  arrow: arrowPair,
  box3: box3Pair,
  box: boxPair,
  plane: planePair,
  perspective: perspectivePair,
  flat: flatPair,
  skeleton: skeletonPair,
  directional: directionalPair,
  spot: spotPair,
  point: pointPair,
  hemisphere: hemispherePair,
};

const isSame = (own: unknown, upstream: unknown): boolean => {
  if (Predicate.isNumber(own) && Predicate.isNumber(upstream)) {
    const room = HELPER_PLAN.tolerance * Math.max(Math.abs(upstream), FIRST_SEED);
    return Math.abs(own - upstream) <= room;
  }
  return own === upstream;
};

const isSameHelper = ({ own, upstream }: HelperPair): boolean => {
  const mine = ownState(own);
  const theirs = upstreamState(upstream);
  return (
    mine.length === theirs.length &&
    pipe(
      theirs,
      EffArray.every((value, index) => isSame(mine[index], value)),
    )
  );
};

/** @hime5 effect-three.test.helpers-parity.step-history */
const stepHistory = integer({ min: 1, max: HELPER_PLAN.reach }).map(
  (step) => step / HELPER_PLAN.grain,
);

/** @hime5 effect-three.test.helpers-parity.color-history */
const colorHistory = constantFrom("#ff0000", "#808080", "#3366cc", "#ffffff");

oracleProperty({
  id: "effect-three.helpers.figures-like-three",
  owns: [
    "src/scene-guides/arrow-helper.ts#createArrowHelper",
    "src/scene-guides/axes-helper.ts#createAxesHelper",
    "src/scene-guides/box-helper.ts#createBoxHelper",
    "src/scene-guides/box3-helper.ts#createBox3Helper",
    "src/scene-guides/camera-helper.ts#createCameraHelper",
    "src/scene-guides/directional-light-helper.ts#createDirectionalLightHelper",
    "src/scene-guides/grids.ts#createGridHelper",
    "src/scene-guides/grids.ts#createPolarGridHelper",
    "src/scene-guides/hemisphere-light-helper.ts#createHemisphereLightHelper",
    "src/scene-guides/plane-helper.ts#createPlaneHelper",
    "src/scene-guides/point-light-helper.ts#createPointLightHelper",
    "src/scene-guides/skeleton-helper.ts#createSkeletonHelper",
    "src/scene-guides/spot-light-helper.ts#createSpotLightHelper",
  ],
  law: {
    statement: "Every helper has the vertices, colors, material flags and matrices of three.",
    authority: "three@0.188.0 helpers",
    limits: "Positive offsets and uniform scales; drawing them is compared in pixel-match.",
  },
  histories: {
    arbitrary: record({
      kind: constantFrom(
        "grid",
        "polar",
        "axes",
        "arrow",
        "box3",
        "box",
        "plane",
        "perspective",
        "flat",
        "skeleton",
        "directional",
        "spot",
        "point",
        "hemisphere",
      ),
      first: stepHistory,
      second: stepHistory,
      third: stepHistory,
      size: stepHistory,
      count: integer({ min: 1, max: 9 }),
      color: colorHistory,
      other: colorHistory,
      isTinted: boolean(),
    }),
    runs: HELPER_PLAN.runs,
    fixedSeeds: FIXED_SEEDS,
  },
  model: () => true,
  driver: (plan, observe) => {
    const build = Option.fromUndefinedOr(BUILDERS[plan.kind]);
    if (Option.isSome(build)) {
      const pair = build.value(plan);
      pair.own.updateMatrixWorld();
      pair.upstream.updateMatrixWorld();
      observe(plan.kind, isSameHelper(pair));
    }
  },
  check: (_plan, observations, expected) => {
    for (const { checkpoint, value } of observations) {
      if (value !== expected) {
        return differs(checkpoint, "three helper state", value, expected) ?? pass;
      }
    }
    return pass;
  },
});
