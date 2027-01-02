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

/** @hime5 effect-three.test.mutable-scene.lone-item */
const LONE_ITEM = 1;

/** @hime5 effect-three.test.mutable-scene.nothing */
const NOTHING = 0;

/** @hime5 effect-three.test.mutable-scene.sample-table */
const SAMPLE = { half: 0.5, n2: 2, n3: 3, n4: 4, n5: 5, n10: 10, n12: 12 } as const;

/** @hime5 effect-three.test.mutable-scene.squared */
const SQUARED = 2;

/** @hime5 effect-three.test.mutable-scene.step */
const STEP = 1;

/** @hime5 effect-three.test.mutable-scene.whole */
const WHOLE = 1;

/** @hime5 effect-three.test.mutable-scene.x-offset */
const X_OFFSET = 0;

/** @hime5 effect-three.test.mutable-scene.y-offset */
const Y_OFFSET = 1;

/** @hime5 effect-three.test.mutable-scene.z-offset */
const Z_OFFSET = 2;

/** @hime5 effect-three.test.mutable-scene.twenty */
const TWENTY = 20;

/** @hime5 effect-three.test.mutable-scene.thirty */
const THIRTY = 30;

/** @hime5 effect-three.test.mutable-scene.fifty */
const FIFTY = 50;

/** @hime5 effect-three.test.mutable-scene.runs */
const RUNS = 100;

/** @hime5 effect-three.test.mutable-scene.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [WHOLE];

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
  rootX: double({ min: -SAMPLE.n10, max: 10, noNaN: true }),
  rootY: double({ min: -SAMPLE.n10, max: 10, noNaN: true }),
  rootZ: double({ min: -SAMPLE.n10, max: 10, noNaN: true }),
  rot1: double({ min: -Math.PI, max: Math.PI, noNaN: true }),
  rot2: double({ min: -Math.PI, max: Math.PI, noNaN: true }),
  midY: double({ min: -SAMPLE.n5, max: 5, noNaN: true }),
  tipZ: double({ min: -SAMPLE.n5, max: 5, noNaN: true }),
});

const maxGap = (left: readonly number[], right: readonly number[]): number => {
  let worst = 0;
  for (let idx = 0; idx < right.length; idx += STEP) {
    const gap = Math.abs((left[idx] ?? Number.NaN) - (right[idx] ?? Number.NaN));
    if (Number.isNaN(gap) || gap > worst) {
      worst = gap;
    }
  }
  return worst;
};

const makeTestCamera = (posZ: number): CameraMatrixSource => {
  const world = createMat4().makeTranslation(NOTHING, NOTHING, posZ);
  const worldInv = world.clone().invert();
  const proj = createMat4().copy(
    mat4MakePerspective({
      left: -1,
      right: 1,
      top: 1,
      bottom: -1,
      near: 1,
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
        return target.set(NOTHING, NOTHING, posZ);
      }
      return createVec3(NOTHING, NOTHING, posZ);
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
  const ownA = createLayers().set(SAMPLE.n2).enable(SAMPLE.n5);
  const ownB = createLayers().set(SAMPLE.n5);
  const refA = makeRefLayers(SAMPLE.n2, SAMPLE.n5);
  const refB = makeRefLayers(SAMPLE.n5);
  const firstMatch = ownA.mask === refA.mask && ownA.test(ownB) === refA.test(refB);
  ownA.disable(SAMPLE.n5);
  refA.disable(SAMPLE.n5);
  const secondMatch = ownA.mask === refA.mask && ownA.test(ownB) === refA.test(refB);
  ownB.set(THIRTY);
  return firstMatch && secondMatch && ownB.isEnabled(THIRTY) && ownB.mask === SQUARED ** THIRTY;
};

const buildOwnBoneTip = (plan: BonePlan): ReturnType<typeof createBone> => {
  const root = createBone({ name: "root", position: vec3(plan.rootX, plan.rootY, plan.rootZ) });
  root.quaternion.copy(quatFromEuler(euler(NOTHING, plan.rot1, { zz: 0, order: "XYZ" })));
  const mid = createBone({ name: "mid", position: vec3(NOTHING, plan.midY, NOTHING) });
  mid.quaternion.copy(quatFromEuler(euler(plan.rot2, NOTHING, { zz: 0, order: "XYZ" })));
  const tip = createBone({ name: "tip", position: vec3(NOTHING, NOTHING, plan.tipZ) });
  root.add(mid);
  mid.add(tip);
  updateMatrixWorld(root, true);
  return tip;
};

const makeRefBone = (pos: readonly [number, number, number], rot: ThreeEuler): ThreeBone => {
  const bone = new ThreeBone();
  bone.position.set(pos[X_OFFSET], pos[Y_OFFSET], pos[Z_OFFSET]);
  bone.quaternion.setFromEuler(rot);
  return bone;
};

const buildRefBoneTip = (plan: BonePlan): ThreeBone => {
  const root = makeRefBone(
    [plan.rootX, plan.rootY, plan.rootZ],
    new ThreeEuler(NOTHING, plan.rot1, NOTHING, "XYZ"),
  );
  const mid = makeRefBone(
    [NOTHING, plan.midY, NOTHING],
    new ThreeEuler(plan.rot2, NOTHING, NOTHING, "XYZ"),
  );
  const tip = makeRefBone([NOTHING, NOTHING, plan.tipZ], new ThreeEuler());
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
  const ownLocal = localToWorld(ownTip, createVec3(WHOLE, SAMPLE.n2, SAMPLE.n3));
  const refLocal = refTip.localToWorld(new ThreeVec3(WHOLE, SAMPLE.n2, SAMPLE.n3));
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
  const high = createMesh(boxGeometry({ width: 1, height: 1, depth: 1 }), "high");
  const low = createMesh(sphereGeometry({ radius: 0.5 }), "low");
  const lod = createLod().addLevel(high, NOTHING).addLevel(low, SAMPLE.n10, HYSTERESIS);
  lod.update(makeTestCamera(SAMPLE.n5));
  const nearOk = lod.getCurrentLevel() === NOTHING && high.visible && !low.visible;
  lod.update(makeTestCamera(TWENTY));
  return nearOk && lod.getCurrentLevel() === WHOLE && !high.visible && low.visible;
};

const checkLodCustomSight = (): boolean => {
  const swapTarget = createMesh(boxGeometry({ width: 1, height: 1, depth: 1 }), "mat");
  const altGeo = createBufferGeometryHandle(sphereGeometry({ radius: 1 }));
  const sight = createLod({
    onUpdate: () => {
      swapTarget.geometry = altGeo;
    },
  });
  sight.update(makeTestCamera(NOTHING));
  return swapTarget.geometry === altGeo;
};

const checkMultiDrawMesh = (): boolean => {
  const cam = makeTestCamera(NOTHING);
  const quilt = createMultiDrawMesh(boxGeometry({ width: 1, height: 1, depth: 1 }), "arena", {
    maxDraws: 4,
    ranges: [
      {
        start: 0,
        count: 6,
        boundingSphere: { center: vec3(NOTHING, NOTHING, -SAMPLE.n10), radius: 1 },
      },
      {
        start: 6,
        count: 6,
        boundingSphere: { center: vec3(NOTHING, NOTHING, SAMPLE.n10), radius: 1 },
      },
      { start: 12, count: 6, visible: false },
    ],
  });
  const culled = quilt.resolveRanges(cam);
  const firstCulled = culled[X_OFFSET];
  const cullOk =
    culled.length === LONE_ITEM &&
    Predicate.isNotUndefined(firstCulled) &&
    firstCulled.start === NOTHING;
  quilt.setSelectRanges(Option.some(() => [{ start: 12, count: 3 }]));
  const dynamic = quilt.resolveRanges(cam);
  const firstDyn = dynamic[X_OFFSET];
  return (
    cullOk &&
    dynamic.length === LONE_ITEM &&
    Predicate.isNotUndefined(firstDyn) &&
    firstDyn.start === SAMPLE.n12
  );
};

const checkInstanceColors = (): boolean => {
  const own = createInstancedMeshHandle(sphereGeometry({ radius: 1 }), "shards", SAMPLE.n4);
  const upstream = new ThreeInstancedMesh(new ThreeSphere(WHOLE), new ThreeBasic(), SAMPLE.n4);
  const readBack = new ThreeColor();
  own.setColorAt(SAMPLE.n2, { red: 0.5, green: 1, blue: 0 });
  upstream.setColorAt(SAMPLE.n2, new ThreeColor(SAMPLE.half, WHOLE, NOTHING));
  upstream.getColorAt(SAMPLE.n2, readBack);
  const { red, green, blue } = own.getColorAt(SAMPLE.n2);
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
    boxGeometry({ width: 1, height: 1, depth: 1 }),
    "shards",
    SAMPLE.n4,
  );
  const written = createMat4().makeTranslation(SAMPLE.n3, SAMPLE.n4, SAMPLE.n5);
  inst.setMatrixAt(SAMPLE.n2, written);
  const readBack = createMat4();
  inst.getMatrixAt(SAMPLE.n2, readBack);
  inst.count = SAMPLE.n3;
  return (
    checkInstanceColors() &&
    inst.instanceMatrix.stepMode === "instance" &&
    inst.count === SAMPLE.n3 &&
    maxGap([...readBack.elements], [...written.elements]) <= TOL
  );
};

const invokeBeforeRender = (node: Object3DChildRef, scene: Object3DChildRef): void => {
  const hook = node.getBeforeRender();
  if (Option.isSome(hook)) {
    hook.value(NOTHING, scene, NOTHING);
  }
};

const checkSceneTraverseAndHooks = (): boolean => {
  const scene = createSceneHandle({ name: "arena", environmentIntensity: 0.5 });
  const grp = createGroup({ name: "grp" });
  const lines = createLineSegments(boxGeometry({ width: 1, height: 1, depth: 1 }), "wire", {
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
    events.length === SAMPLE.n5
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
