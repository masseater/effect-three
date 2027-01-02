import { euler, quatFromEuler, vec3 } from "@effect-three/math/math";
import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import { Array as EffArray, Option, Predicate } from "effect";
import { double, record } from "fast-check";
import { Group as ThreeGroup, Object3D as ThreeObject3D, Quaternion as ThreeQuat } from "three";

import { groupNode, object3D, updateWorldMatrices } from "./index.ts";

/** @hime5 effect-three.test.scene.nothing */
const NOTHING = 0;

/** @hime5 effect-three.test.scene.sample-table */
const SAMPLE = { n12: 12 } as const;

/** @hime5 effect-three.test.scene.step */
const STEP = 1;

/** @hime5 effect-three.test.scene.whole */
const WHOLE = 1;

/** @hime5 effect-three.test.scene.runs */
const RUNS = 100;

/** @hime5 effect-three.test.scene.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [WHOLE];

/** @hime5 effect-three.test.scene.authority */
const AUTHORITY = "three@0.188.0 Object3D hierarchical worldMatrix";

/** @hime5 effect-three.test.scene.tolerance */
const TOLERANCE = 1e-4;

/** @hime5 effect-three.test.scene.bound */
const BOUND = 10;

/** @hime5 effect-three.test.scene.plan-arb */
const planArb = record({
  px: double({ min: -BOUND, max: BOUND, noNaN: true }),
  py: double({ min: -BOUND, max: BOUND, noNaN: true }),
  pz: double({ min: -BOUND, max: BOUND, noNaN: true }),
  rotY: double({ min: -Math.PI, max: Math.PI, noNaN: true }),
  cx: double({ min: -BOUND, max: BOUND, noNaN: true }),
  cy: double({ min: -BOUND, max: BOUND, noNaN: true }),
  cz: double({ min: -BOUND, max: BOUND, noNaN: true }),
});

const matrixGap = (left: readonly number[], right: readonly number[]): number => {
  let worst = 0;
  for (let index = 0; index < right.length; index += STEP) {
    const gap = Math.abs((left[index] ?? Number.NaN) - (right[index] ?? Number.NaN));
    if (Number.isNaN(gap) || gap > worst) {
      worst = gap;
    }
  }
  return worst;
};

const buildThreeHierarchy = (
  plan: Readonly<{
    px: number;
    py: number;
    pz: number;
    rotY: number;
    cx: number;
    cy: number;
    cz: number;
  }>,
): Readonly<{ parentWorld: readonly number[]; childWorld: readonly number[] }> => {
  const parent = new ThreeGroup();
  parent.position.set(plan.px, plan.py, plan.pz);
  parent.quaternion.copy(new ThreeQuat().setFromAxisAngle(new ThreeGroup().up, plan.rotY));
  const threeChild = new ThreeObject3D();
  threeChild.position.set(plan.cx, plan.cy, plan.cz);
  parent.add(threeChild);
  parent.updateMatrixWorld(true);
  return { parentWorld: parent.matrixWorld.elements, childWorld: threeChild.matrixWorld.elements };
};

const runSceneParity = (
  plan: Readonly<{
    px: number;
    py: number;
    pz: number;
    rotY: number;
    cx: number;
    cy: number;
    cz: number;
  }>,
): Readonly<{ childWorldX: number; worstDelta: number }> => {
  const ref = buildThreeHierarchy(plan);
  const root = groupNode({
    id: "parent",
    position: vec3(plan.px, plan.py, plan.pz),
    quaternion: quatFromEuler(euler(NOTHING, plan.rotY, { zz: 0, order: "YXZ" })),
    children: [object3D({ id: "child", position: vec3(plan.cx, plan.cy, plan.cz) })],
  });
  const updated = updateWorldMatrices(root);
  const childMatrix = Option.match(EffArray.get(updated.children, NOTHING), {
    onNone: () => [] as readonly number[],
    onSome: (child) => child.worldMatrix,
  });
  const worstDelta = Math.max(
    matrixGap(updated.worldMatrix, ref.parentWorld),
    matrixGap(childMatrix, ref.childWorld),
  );
  return {
    childWorldX: Option.getOrElse(EffArray.get(childMatrix, SAMPLE.n12), () => Number.NaN),
    worstDelta,
  };
};

const readSceneObs = (observations: readonly Observation[], key: string): unknown => {
  for (const item of observations) {
    if (item.checkpoint === key) {
      return item.value;
    }
  }
  return Number.NaN;
};

oracleProperty({
  id: "effect-three.scene.matches-three-world-matrix-hierarchy",
  owns: ["src/scene/nodes.ts#updateWorldMatrices"],
  law: {
    statement:
      "Hierarchical parent-child worldMatrix propagation matches three@0.188.0 Object3D.updateMatrixWorld within 1e-4.",
    authority: AUTHORITY,
    limits: "Two-level group -> child transform with translations in [-10, 10].",
  },
  histories: {
    arbitrary: planArb,
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: (plan) => ({
    childWorldX: plan.px + Math.cos(plan.rotY) * plan.cx + Math.sin(plan.rotY) * plan.cz,
    withinTolerance: true,
  }),
  driver: (plan, observe) => {
    const result = runSceneParity(plan);
    observe("childWorldX", result.childWorldX);
    observe("withinTolerance", result.worstDelta <= TOLERANCE);
  },
  check: (_plan, observations, expected) => {
    const childX = readSceneObs(observations, "childWorldX");
    if (!Predicate.isNumber(childX) || Math.abs(childX - expected.childWorldX) > TOLERANCE) {
      return Option.getOrElse(
        Option.fromUndefinedOr(
          differs("childWorldX", "child world X", childX, expected.childWorldX),
        ),
        () => pass,
      );
    }
    const tolOk = readSceneObs(observations, "withinTolerance");
    return Option.getOrElse(
      Option.fromUndefinedOr(
        differs(
          "withinTolerance",
          "three@0.188.0 hierarchy parity",
          tolOk,
          expected.withinTolerance,
        ),
      ),
      () => pass,
    );
  },
});
