import { differs, oracleProperty, pass } from "@tanstack/oracles";
import { Array as EffArray, Equal, Option } from "effect";
import { array, boolean, integer, record } from "fast-check";
import { LOD, Object3D, PerspectiveCamera } from "three";

import { createLod, createObject3D } from "#/scene/index.ts";
import type { Object3DChildRef } from "#/types.ts";

import { createPerspectiveCameraHandle } from "./index.ts";

/** @hime5 effect-three.test.lod-parity.plan */
const LOD_PLAN = { runs: 300, tenth: 10, half: 2, decimals: 9 } as const;

/** @hime5 effect-three.test.lod-parity.seed */
const FIRST_SEED = 1;

/** @hime5 effect-three.test.lod-parity.seeds */
const FIXED_SEEDS = [FIRST_SEED];

/** @hime5 effect-three.test.lod-parity.level-plan */
interface LevelPlan {
  readonly distance: number;
  readonly hysteresis: number;
}

/** @hime5 effect-three.test.lod-parity.case */
interface LodCase {
  readonly levels: readonly LevelPlan[];
  readonly transition: boolean;
  readonly zoom: number;
  readonly walk: readonly number[];
  readonly dropped: number;
}

const nameOf = (level: Option.Option<Object3DChildRef>): string =>
  Option.match(level, { onNone: () => "none", onSome: (node) => node.getName() });

type OwnLod = ReturnType<typeof createLod>;

const ownLod = ({ levels, transition }: LodCase): OwnLod => {
  const lod = createLod({ transition });
  for (const [index, { distance, hysteresis }] of levels.entries()) {
    lod.addLevel(createObject3D({ name: String(index) }), distance, hysteresis / LOD_PLAN.tenth);
  }
  return lod;
};

const ownWalk = (plan: LodCase): readonly string[] => {
  const { zoom, walk, dropped } = plan;
  const lod = ownLod(plan);
  const camera = createPerspectiveCameraHandle({ zoom });
  const seen = EffArray.map((distance: number) => {
    camera.position.zz = distance;
    camera.updateMatrixWorld();
    lod.update(camera);
    const shown = EffArray.map(
      ({ object }: (typeof lod.levels)[number]) => `${object.getName()}${object.visible}`,
    )(lod.levels);
    return `${EffArray.join(shown, ",")} ${lod.getCurrentLevel()} ${lod.getTransitionProgress().toFixed(LOD_PLAN.decimals)} ${nameOf(lod.getObjectForDistance(distance))}`;
  })(walk);
  const isDropped = lod.removeLevel(dropped);
  return [...seen, `${isDropped} ${lod.children.length} ${lod.clone().levels.length}`];
};

const upstreamLod = ({ levels, transition }: LodCase): LOD => {
  const lod = new LOD();
  lod.transition = transition;
  for (const [index, { distance, hysteresis }] of levels.entries()) {
    const node = new Object3D();
    node.name = String(index);
    lod.addLevel(node, distance, hysteresis / LOD_PLAN.tenth);
  }
  return lod;
};

const upstreamWalk = (plan: LodCase): readonly string[] => {
  const { zoom, walk, dropped } = plan;
  const lod = upstreamLod(plan);
  const camera = new PerspectiveCamera();
  camera.zoom = zoom;
  const seen = EffArray.map((distance: number) => {
    camera.position.setZ(distance);
    camera.updateMatrixWorld();
    lod.update(camera);
    const shown = EffArray.map(
      ({ object }: (typeof lod.levels)[number]) => `${object.name}${object.visible}`,
    )(lod.levels);
    const chosen = Option.fromNullishOr(lod.getObjectForDistance(distance)).pipe(
      Option.match({ onNone: () => "none", onSome: ({ name }) => name }),
    );
    return `${EffArray.join(shown, ",")} ${lod.getCurrentLevel()} ${lod.getTransitionProgress().toFixed(LOD_PLAN.decimals)} ${chosen}`;
  })(walk);
  const isDropped = lod.removeLevel(dropped);
  return [...seen, `${isDropped} ${lod.children.length} ${lod.clone().levels.length}`];
};

/** @hime5 effect-three.test.lod-parity.level-history */
const levelHistory = record({
  distance: integer({ min: 0, max: 40 }),
  hysteresis: integer({ min: 0, max: 12 }),
});

/** @hime5 effect-three.test.lod-parity.walk-history */
const walkHistory = array(integer({ min: 0, max: 60 }), { minLength: 2, maxLength: 12 });

/** @hime5 effect-three.test.lod-parity.zoom-history */
const zoomHistory = integer({ min: 1, max: 4 }).map((step) => step / LOD_PLAN.half);

oracleProperty({
  id: "effect-three.scene.lod-switches-like-three",
  owns: ["src/scene/mutable-lod.ts#createLod"],
  law: {
    statement: "Walking a camera past the levels shows, blends and drops the same ones as three.",
    authority: "three@0.188.0 LOD",
    limits: "At most five levels along one axis; rendering of the blend is not compared here.",
  },
  histories: {
    arbitrary: record({
      levels: array(levelHistory, { maxLength: 5 }),
      transition: boolean(),
      zoom: zoomHistory,
      walk: walkHistory,
      dropped: integer({ min: 0, max: 40 }),
    }),
    runs: LOD_PLAN.runs,
    fixedSeeds: FIXED_SEEDS,
  },
  model: () => true,
  driver: (plan, observe) => {
    observe("walk", Equal.equals(ownWalk(plan), upstreamWalk(plan)));
  },
  check: (_plan, observations, expected) => {
    for (const { checkpoint, value } of observations) {
      if (value !== expected) {
        return differs(checkpoint, "three LOD levels", value, expected) ?? pass;
      }
    }
    return pass;
  },
});
