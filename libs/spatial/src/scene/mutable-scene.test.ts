import {
  createMat4,
  createVec3,
  euler,
  mat4MakePerspective,
  quatFromEuler,
  vec3,
} from "@effect-three/math/math";
import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import { Option, Predicate } from "effect";
import { double, record } from "fast-check";
import {
  Bone as ThreeBone,
  Color as ThreeColor,
  Euler as ThreeEuler,
  InstancedMesh as ThreeInstancedMesh,
  Layers as ThreeLayers,
  MeshBasicMaterial as ThreeBasic,
  Quaternion as ThreeQuat,
  SphereGeometry as ThreeSphere,
  Vector3 as ThreeVec3,
} from "three";

import { boxGeometry, createBufferGeometryHandle, sphereGeometry } from "#/geometry/index.ts";
import type { CameraMatrixSource, MutableVec3, Object3DChildRef, Vec3Target } from "#/types.ts";

import {
  createBone,
  createGroup,
  createInstancedMeshHandle,
  createLayers,
  createLineSegments,
  createLod,
  createMesh,
  createMultiDrawMesh,
  createObject3D,
  createSceneHandle,
  getWorldDirection,
  getWorldPosition,
  getWorldQuaternion,
  localToWorld,
  onBeforeRender,
  traverse,
  updateMatrixWorld,
} from "./index.ts";

/** @hime5 effect-three.test.mutable-scene.zero */
const ZERO = 0;

/** @hime5 effect-three.test.mutable-scene.neg-one */
const NEG_ONE = -1;

/** @hime5 effect-three.test.mutable-scene.half */
const HALF = 0.5;

/** @hime5 effect-three.test.mutable-scene.one */
const ONE = 1;

/** @hime5 effect-three.test.mutable-scene.two */
const TWO = 2;

/** @hime5 effect-three.test.mutable-scene.three */
const THREE = 3;

/** @hime5 effect-three.test.mutable-scene.four */
const FOUR = 4;

/** @hime5 effect-three.test.mutable-scene.five */
const FIVE = 5;

/** @hime5 effect-three.test.mutable-scene.six */
const SIX = 6;

/** @hime5 effect-three.test.mutable-scene.ten */
const TEN = 10;

/** @hime5 effect-three.test.mutable-scene.twelve */
const TWELVE = 12;

/** @hime5 effect-three.test.mutable-scene.twenty */
const TWENTY = 20;

/** @hime5 effect-three.test.mutable-scene.thirty */
const THIRTY = 30;

/** @hime5 effect-three.test.mutable-scene.fifty */
const FIFTY = 50;

/** @hime5 effect-three.test.mutable-scene.runs */
const RUNS = 100;

/** @hime5 effect-three.test.mutable-scene.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [ONE];

/** @hime5 effect-three.test.mutable-scene.tol */
const TOL = 1e-4;

/** @hime5 effect-three.test.mutable-scene.hysteresis */
const HYSTERESIS = 0.1;

/** @hime5 effect-three.test.mutable-scene.authority */
const AUTHORITY = "three@0.188.0 Layers, Bone hierarchy, LOD, InstancedMesh, and MultiDraw";

/** @hime5 effect-three.test.mutable-scene.bone-plan */
interface BonePlan {
  readonly rootX: number;
  readonly rootY: number;
  readonly rootZ: number;
  readonly rot1: number;
  readonly rot2: number;
  readonly midY: number;
  readonly tipZ: number;
}

/** @hime5 effect-three.test.mutable-scene.bone-plan-arb */
const bonePlanArb = record({
  rootX: double({ min: -TEN, max: TEN, noNaN: true }),
  rootY: double({ min: -TEN, max: TEN, noNaN: true }),
  rootZ: double({ min: -TEN, max: TEN, noNaN: true }),
  rot1: double({ min: -Math.PI, max: Math.PI, noNaN: true }),
  rot2: double({ min: -Math.PI, max: Math.PI, noNaN: true }),
  midY: double({ min: -FIVE, max: FIVE, noNaN: true }),
  tipZ: double({ min: -FIVE, max: FIVE, noNaN: true }),
});

const maxGap = (left: readonly number[], right: readonly number[]): number => {
  let worst = ZERO;
  for (let idx = ZERO; idx < right.length; idx += ONE) {
    const gap = Math.abs((left[idx] ?? Number.NaN) - (right[idx] ?? Number.NaN));
    if (Number.isNaN(gap) || gap > worst) {
      worst = gap;
    }
  }
  return worst;
};

const makeTestCamera = (posZ: number): CameraMatrixSource => {
  const world = createMat4().makeTranslation(ZERO, ZERO, posZ);
  const worldInv = world.clone().invert();
  const proj = createMat4().copy(
    mat4MakePerspective({
      left: NEG_ONE,
      right: ONE,
      top: ONE,
      bottom: NEG_ONE,
      near: ONE,
      far: FIFTY,
      depthMode: "webgpu-zero-to-one",
    }),
  );
  return {
    matrixWorld: world,
    matrixWorldInverse: worldInv,
    projectionMatrix: proj,
    depthMode: "webgpu-zero-to-one",
    getWorldPosition: (target?: Vec3Target): MutableVec3 => {
      if (Predicate.isNotUndefined(target)) {
        return target.set(ZERO, ZERO, posZ);
      }
      return createVec3(ZERO, ZERO, posZ);
    },
  };
};

const makeRefLayers = (channel: number, extra?: number): ThreeLayers => {
  const layers = new ThreeLayers();
  layers.set(channel);
  if (Predicate.isNotUndefined(extra)) {
    layers.enable(extra);
  }
  return layers;
};

const checkLayersParity = (): boolean => {
  const ownA = createLayers().set(TWO).enable(FIVE);
  const ownB = createLayers().set(FIVE);
  const refA = makeRefLayers(TWO, FIVE);
  const refB = makeRefLayers(FIVE);
  const firstMatch = ownA.mask === refA.mask && ownA.test(ownB) === refA.test(refB);
  ownA.disable(FIVE);
  refA.disable(FIVE);
  const secondMatch = ownA.mask === refA.mask && ownA.test(ownB) === refA.test(refB);
  ownB.set(THIRTY);
  return firstMatch && secondMatch && ownB.isEnabled(THIRTY) && ownB.mask === TWO ** THIRTY;
};

const buildOwnBoneTip = (plan: BonePlan): ReturnType<typeof createBone> => {
  const root = createBone({ name: "root", position: vec3(plan.rootX, plan.rootY, plan.rootZ) });
  root.quaternion.copy(quatFromEuler(euler(ZERO, plan.rot1, { zz: ZERO, order: "XYZ" })));
  const mid = createBone({ name: "mid", position: vec3(ZERO, plan.midY, ZERO) });
  mid.quaternion.copy(quatFromEuler(euler(plan.rot2, ZERO, { zz: ZERO, order: "XYZ" })));
  const tip = createBone({ name: "tip", position: vec3(ZERO, ZERO, plan.tipZ) });
  root.add(mid);
  mid.add(tip);
  updateMatrixWorld(root, true);
  return tip;
};

const makeRefBone = (pos: readonly [number, number, number], rot: ThreeEuler): ThreeBone => {
  const bone = new ThreeBone();
  bone.position.set(pos[ZERO], pos[ONE], pos[TWO]);
  bone.quaternion.setFromEuler(rot);
  return bone;
};

const buildRefBoneTip = (plan: BonePlan): ThreeBone => {
  const root = makeRefBone(
    [plan.rootX, plan.rootY, plan.rootZ],
    new ThreeEuler(ZERO, plan.rot1, ZERO, "XYZ"),
  );
  const mid = makeRefBone([ZERO, plan.midY, ZERO], new ThreeEuler(plan.rot2, ZERO, ZERO, "XYZ"));
  const tip = makeRefBone([ZERO, ZERO, plan.tipZ], new ThreeEuler());
  root.add(mid);
  mid.add(tip);
  root.updateMatrixWorld(true);
  return tip;
};

const checkBoneTransformMetrics = (ownTip: Object3DChildRef, refTip: ThreeBone): boolean => {
  const ownPos = getWorldPosition(ownTip);
  const refPos = refTip.getWorldPosition(new ThreeVec3());
  const ownQuat = getWorldQuaternion(ownTip);
  const refQuat = refTip.getWorldQuaternion(new ThreeQuat());
  const ownDir = getWorldDirection(ownTip);
  const refDir = refTip.getWorldDirection(new ThreeVec3());
  const ownLocal = localToWorld(ownTip, createVec3(ONE, TWO, THREE));
  const refLocal = refTip.localToWorld(new ThreeVec3(ONE, TWO, THREE));
  return (
    maxGap([...ownTip.matrixWorld.elements], [...refTip.matrixWorld.elements]) <= TOL &&
    maxGap([ownPos.x, ownPos.y, ownPos.zz], [refPos.x, refPos.y, refPos.z]) <= TOL &&
    maxGap(
      [ownQuat.x, ownQuat.y, ownQuat.zz, ownQuat.ww],
      [refQuat.x, refQuat.y, refQuat.z, refQuat.w],
    ) <= TOL &&
    maxGap([ownDir.x, ownDir.y, ownDir.zz], [refDir.x, refDir.y, refDir.z]) <= TOL &&
    maxGap([ownLocal.x, ownLocal.y, ownLocal.zz], [refLocal.x, refLocal.y, refLocal.z]) <= TOL
  );
};

const checkBoneHierarchyParity = (plan: BonePlan): boolean =>
  checkBoneTransformMetrics(buildOwnBoneTip(plan), buildRefBoneTip(plan));

const checkLodDistance = (): boolean => {
  const high = createMesh(boxGeometry({ width: ONE, height: ONE, depth: ONE }), "high");
  const low = createMesh(sphereGeometry({ radius: HALF }), "low");
  const lod = createLod().addLevel(high, ZERO).addLevel(low, TEN, HYSTERESIS);
  lod.update(makeTestCamera(FIVE));
  const nearOk = lod.getCurrentLevel() === ZERO && high.visible && !low.visible;
  lod.update(makeTestCamera(TWENTY));
  return nearOk && lod.getCurrentLevel() === ONE && !high.visible && low.visible;
};

const checkLodCustomSight = (): boolean => {
  const swapTarget = createMesh(boxGeometry({ width: ONE, height: ONE, depth: ONE }), "mat");
  const altGeo = createBufferGeometryHandle(sphereGeometry({ radius: ONE }));
  const sight = createLod({
    onUpdate: () => {
      swapTarget.geometry = altGeo;
    },
  });
  sight.update(makeTestCamera(ZERO));
  return swapTarget.geometry === altGeo;
};

const checkMultiDrawMesh = (): boolean => {
  const cam = makeTestCamera(ZERO);
  const quilt = createMultiDrawMesh(boxGeometry({ width: ONE, height: ONE, depth: ONE }), "arena", {
    maxDraws: FOUR,
    ranges: [
      { start: ZERO, count: SIX, boundingSphere: { center: vec3(ZERO, ZERO, -TEN), radius: ONE } },
      { start: SIX, count: SIX, boundingSphere: { center: vec3(ZERO, ZERO, TEN), radius: ONE } },
      { start: TWELVE, count: SIX, visible: false },
    ],
  });
  const culled = quilt.resolveRanges(cam);
  const firstCulled = culled[ZERO];
  const cullOk =
    culled.length === ONE && Predicate.isNotUndefined(firstCulled) && firstCulled.start === ZERO;
  quilt.setSelectRanges(Option.some(() => [{ start: TWELVE, count: THREE }]));
  const dynamic = quilt.resolveRanges(cam);
  const firstDyn = dynamic[ZERO];
  return (
    cullOk &&
    dynamic.length === ONE &&
    Predicate.isNotUndefined(firstDyn) &&
    firstDyn.start === TWELVE
  );
};

const checkInstanceColors = (): boolean => {
  const own = createInstancedMeshHandle(sphereGeometry({ radius: ONE }), "shards", FOUR);
  const upstream = new ThreeInstancedMesh(new ThreeSphere(ONE), new ThreeBasic(), FOUR);
  const readBack = new ThreeColor();
  own.setColorAt(TWO, { red: HALF, green: ONE, blue: ZERO });
  upstream.setColorAt(TWO, new ThreeColor(HALF, ONE, ZERO));
  upstream.getColorAt(TWO, readBack);
  const { red, green, blue } = own.getColorAt(TWO);
  const written = [...(upstream.instanceColor ?? { array: [] }).array];
  const stored = [...(own.instanceColor ?? { array: [] }).array];
  return (
    maxGap([red, green, blue], readBack.toArray()) <= TOL &&
    stored.length === written.length &&
    maxGap(stored, written) <= TOL
  );
};

const checkInstancedMesh = (): boolean => {
  const inst = createInstancedMeshHandle(
    boxGeometry({ width: ONE, height: ONE, depth: ONE }),
    "shards",
    FOUR,
  );
  const written = createMat4().makeTranslation(THREE, FOUR, FIVE);
  inst.setMatrixAt(TWO, written);
  const readBack = createMat4();
  inst.getMatrixAt(TWO, readBack);
  inst.count = THREE;
  return (
    checkInstanceColors() &&
    inst.instanceMatrix.stepMode === "instance" &&
    inst.count === THREE &&
    maxGap([...readBack.elements], [...written.elements]) <= TOL
  );
};

const invokeBeforeRender = (node: Object3DChildRef, scene: Object3DChildRef): void => {
  const hook = node.getBeforeRender();
  if (Option.isSome(hook)) {
    hook.value(ZERO, scene, ZERO);
  }
};

const checkSceneTraverseAndHooks = (): boolean => {
  const scene = createSceneHandle({ name: "arena", environmentIntensity: HALF });
  const grp = createGroup({ name: "grp" });
  const lines = createLineSegments(boxGeometry({ width: ONE, height: ONE, depth: ONE }), "wire", {
    renderOrder: TWENTY,
  });
  const events: string[] = [];
  onBeforeRender(lines, () => {
    events.push("before-render");
  });
  scene.add(grp.add(createObject3D({ name: "obj" }), lines));
  traverse(scene, (entry) => {
    events.push(entry.getName());
  });
  invokeBeforeRender(lines, scene);
  return (
    scene.isScene &&
    grp.isGroup &&
    lines.isLineSegments &&
    lines.renderOrder === TWENTY &&
    events.length === FIVE
  );
};

const readObs = (observations: readonly Observation[], key: string): unknown => {
  for (const item of observations) {
    if (item.checkpoint === key) {
      return item.value;
    }
  }
  return false;
};

oracleProperty({
  id: "effect-three.spatial.mutable-scene-handles",
  owns: [
    "src/scene/mutable-layers.ts#createLayers",
    "src/scene/mutable-object.ts#createBone",
    "src/scene/mutable-lod.ts#createLod",
    "src/scene/mutable-instanced-mesh.ts#createInstancedMeshHandle",
    "src/scene/mutable-multi-draw.ts#createMultiDrawMesh",
  ],
  law: {
    statement:
      "Mutable Layers, Bone hierarchy transforms, LOD, InstancedMesh, MultiDrawMesh, and Scene handles match three@0.188.0 within 1e-4.",
    authority: AUTHORITY,
    limits:
      "Bone positions in [-10, 10], angles in [-PI, PI], plus enumerated LOD/Quilt/Layers cases.",
  },
  histories: {
    arbitrary: bonePlanArb,
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: () => ({ ok: true }),
  driver: (plan, observe) => {
    observe("layers", checkLayersParity());
    observe("bones", checkBoneHierarchyParity(plan));
    observe("lod", checkLodDistance() && checkLodCustomSight());
    observe("multiDrawInstanced", checkMultiDrawMesh() && checkInstancedMesh());
    observe("sceneTraverse", checkSceneTraverseAndHooks());
  },
  check: (_plan, observations, expected) => {
    const keys: readonly string[] = [
      "layers",
      "bones",
      "lod",
      "multiDrawInstanced",
      "sceneTraverse",
    ];
    for (const key of keys) {
      const actual = readObs(observations, key);
      if (!Predicate.isBoolean(actual) || actual !== expected.ok) {
        return Option.getOrElse(
          Option.fromUndefinedOr(differs(key, key, actual, expected.ok)),
          () => pass,
        );
      }
    }
    return pass;
  },
});
