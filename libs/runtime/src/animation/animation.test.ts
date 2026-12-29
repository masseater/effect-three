import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import { Option, Predicate } from "effect";
import { double, record } from "fast-check";
import {
  AnimationClip,
  AnimationMixer,
  LoopOnce,
  LoopPingPong,
  Object3D,
  Quaternion,
  QuaternionKeyframeTrack,
  Vector3,
  VectorKeyframeTrack,
} from "three";

import {
  animationAction,
  animationClip,
  createAnimationMixer,
  crossFadeActions,
  evaluateClipAt,
  evaluateKeyframeTrackAt,
  evaluateMorphTargets,
  quaternionKeyframeTrack,
  stepAnimationMixer,
  trimClip,
  vectorKeyframeTrack,
} from "./index.ts";

/** @hime5 effect-three.test.animation.zero */
const ZERO = 0;

/** @hime5 effect-three.test.animation.one */
const ONE = 1;

/** @hime5 effect-three.test.animation.two */
const TWO = 2;

/** @hime5 effect-three.test.animation.three */
const THREE = 3;

/** @hime5 effect-three.test.animation.half */
const HALF = 0.5;

/** @hime5 effect-three.test.animation.ten */
const TEN = 10;

/** @hime5 effect-three.test.animation.runs */
const RUNS = 100;

/** @hime5 effect-three.test.animation.tol */
const TOL = 1e-4;

/** @hime5 effect-three.test.animation.max-pos */
const MAX_POS = 10;

/** @hime5 effect-three.test.animation.authority */
const AUTHORITY =
  "Animation tracks, quaternion slerp, AnimationMixer loop modes (once/repeat/pingpong), crossFade, trimClip, and morph targets match three@0.188.0.";

/** @hime5 effect-three.test.animation.plan */
interface AnimPlan {
  readonly endX: number;
  readonly endY: number;
  readonly sampleT: number;
  readonly angleY: number;
}

/** @hime5 effect-three.test.animation.fixed-seeds */
const FIXED_SEEDS: readonly [number] = [ONE];

/** @hime5 effect-three.test.animation.plan-arb */
const animPlanArb = record({
  endX: double({ min: -MAX_POS, max: MAX_POS, noNaN: true }),
  endY: double({ min: -MAX_POS, max: MAX_POS, noNaN: true }),
  sampleT: double({ min: ZERO, max: TWO, noNaN: true }),
  angleY: double({ min: -Math.PI, max: Math.PI, noNaN: true }),
});

const buildWalkClip = (plan: AnimPlan): AnimationClip => {
  const qEnd = new Quaternion().setFromAxisAngle(new Vector3(ZERO, ONE, ZERO), plan.angleY);
  return new AnimationClip("walk", TWO, [
    new VectorKeyframeTrack(
      ".position",
      [ZERO, TWO],
      [ZERO, ZERO, ZERO, plan.endX, plan.endY, ZERO],
    ),
    new QuaternionKeyframeTrack(
      ".quaternion",
      [ZERO, TWO],
      [ZERO, ZERO, ZERO, ONE, qEnd.x, qEnd.y, qEnd.z, qEnd.w],
    ),
  ]);
};

const evalThreeOnceAt = (plan: AnimPlan): Object3D => {
  const root = new Object3D();
  const mixer = new AnimationMixer(root);
  const action = mixer.clipAction(buildWalkClip(plan)).setLoop(LoopOnce, ONE);
  action.clampWhenFinished = true;
  action.play();
  mixer.setTime(plan.sampleT);
  return root;
};

const checkVectorAndQuatParity = (plan: AnimPlan): boolean => {
  const qEnd = new Quaternion().setFromAxisAngle(new Vector3(ZERO, ONE, ZERO), plan.angleY);
  const vecTrack = vectorKeyframeTrack(".position", [ZERO, TWO], {
    values: [ZERO, ZERO, ZERO, plan.endX, plan.endY, ZERO],
  });
  const quatTrack = quaternionKeyframeTrack(".quaternion", [ZERO, TWO], {
    values: [ZERO, ZERO, ZERO, ONE, qEnd.x, qEnd.y, qEnd.z, qEnd.w],
  });
  const root = evalThreeOnceAt(plan);
  const pos = evaluateKeyframeTrackAt(vecTrack, plan.sampleT);
  const quat = evaluateKeyframeTrackAt(quatTrack, plan.sampleT);
  const dot = Math.abs(
    (quat[ZERO] ?? ZERO) * root.quaternion.x +
      (quat[ONE] ?? ZERO) * root.quaternion.y +
      (quat[TWO] ?? ZERO) * root.quaternion.z +
      (quat[THREE] ?? ONE) * root.quaternion.w,
  );
  return (
    Math.abs((pos[ZERO] ?? ZERO) - root.position.x) <= TOL &&
    Math.abs((pos[ONE] ?? ZERO) - root.position.y) <= TOL &&
    Math.abs(dot - ONE) <= TOL
  );
};

const evalThreePingPongX = (plan: AnimPlan): number => {
  const root = new Object3D();
  const mixer = new AnimationMixer(root);
  const clip = new AnimationClip("test", ONE, [
    new VectorKeyframeTrack(
      ".position",
      [ZERO, ONE],
      [ZERO, ZERO, ZERO, plan.endX, plan.endY, ZERO],
    ),
  ]);
  mixer.clipAction(clip).setLoop(LoopPingPong, TWO).play();
  mixer.update(ONE + HALF);
  return root.position.x;
};

const checkEvalAndMorph = (
  clip: ReturnType<typeof animationClip>,
  sampleTime: number,
  plan: AnimPlan,
): boolean => {
  const evalPing = evaluateClipAt(clip, sampleTime)["p"] ?? [];
  const morphed = evaluateMorphTargets(
    new Float32Array([ZERO, ZERO, ZERO]),
    [new Float32Array([plan.endX, plan.endY, ZERO])],
    [HALF],
  );
  return (
    Math.abs((evalPing[ZERO] ?? ZERO) - evalThreePingPongX(plan)) <= TOL &&
    trimClip(clip, ZERO, HALF).duration === HALF &&
    Math.abs((morphed[ZERO] ?? ZERO) - plan.endX * HALF) <= TOL
  );
};

const checkRepeatLoop = (clip: ReturnType<typeof animationClip>): boolean => {
  const rep = animationAction("r", clip, { loopMode: "repeat", repetitions: TWO });
  let repMixer = createAnimationMixer([rep]);
  repMixer = stepAnimationMixer(repMixer, HALF + ONE / TEN);
  repMixer = stepAnimationMixer(repMixer, HALF + ONE / TEN);
  const afterTwo = repMixer.actions[ZERO];
  repMixer = stepAnimationMixer(repMixer, ONE);
  const doneRep = repMixer.actions[ZERO];
  return (
    Predicate.isNotUndefined(afterTwo) &&
    !afterTwo.finished &&
    Predicate.isNotUndefined(doneRep) &&
    doneRep.finished &&
    !doneRep.enabled
  );
};

const checkMultiStepLoops = (clip: ReturnType<typeof animationClip>): boolean => {
  const ping = animationAction("p", clip, { loopMode: "pingpong", repetitions: TWO });
  let pingMixer = createAnimationMixer([ping]);
  pingMixer = stepAnimationMixer(pingMixer, HALF + ONE / TEN);
  pingMixer = stepAnimationMixer(pingMixer, HALF + ONE / TEN);
  const pongAction = pingMixer.actions[ZERO];
  return (
    checkRepeatLoop(clip) &&
    Predicate.isNotUndefined(pongAction) &&
    Math.abs(pongAction.time - (ONE - (HALF + ONE / TEN + HALF + ONE / TEN - ONE))) <= TOL
  );
};

const checkReverseOnceAndCubic = (): boolean => {
  const track = vectorKeyframeTrack("v", [ZERO, ONE, THREE], {
    values: [ZERO, ZERO, ZERO, TWO, ZERO, ZERO, TWO, TWO, ZERO],
    interpolation: "cubic-spline",
  });
  const clip = animationClip("c", [track]);
  const rev = animationAction("rev", clip, { loopMode: "once", time: ONE, timeScale: -ONE });
  const revDone = stepAnimationMixer(createAnimationMixer([rev]), TWO).actions[ZERO];
  const mid = evaluateKeyframeTrackAt(track, HALF);
  return (
    Predicate.isNotUndefined(revDone) &&
    revDone.finished &&
    revDone.time === ZERO &&
    !revDone.enabled &&
    mid.length === THREE &&
    Number.isFinite(mid[ZERO] ?? Number.NaN)
  );
};

const checkMixerLoopsAndMorph = (plan: AnimPlan): boolean => {
  const track = vectorKeyframeTrack("p", [ZERO, ONE], {
    values: [ZERO, ZERO, ZERO, plan.endX, plan.endY, ZERO],
  });
  const clip = animationClip("test", [track]);
  const ping = animationAction("pp", clip, { loopMode: "pingpong" });
  const stepped = stepAnimationMixer(createAnimationMixer([ping]), ONE + HALF);
  const firstAction = stepped.actions[ZERO];
  let sampleTime = ZERO;
  if (Predicate.isNotUndefined(firstAction)) {
    sampleTime = firstAction.time;
  }
  const faded = crossFadeActions(ping, ping, HALF);
  return (
    Math.abs(faded[ZERO].weight + faded[ONE].weight - ONE) <= TOL &&
    checkEvalAndMorph(clip, sampleTime, plan) &&
    checkMultiStepLoops(clip) &&
    checkReverseOnceAndCubic()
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
  id: "effect-three.animation.tracks-and-mixer-match-three",
  owns: [
    "src/animation/tracks.ts#evaluateKeyframeTrackAt",
    "src/animation/mixer.ts#stepAnimationMixer",
  ],
  law: {
    statement:
      "KeyframeTracks, quaternion slerp, pingpong/once loops, crossFade, and morph targets match three@0.188.0.",
    authority: AUTHORITY,
    limits: "positions in [-10, 10], sampleT in [0, 2], angleY in [-pi, pi].",
  },
  histories: {
    arbitrary: animPlanArb,
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: () => ({ allOk: true }),
  driver: (plan, observe) => {
    observe("allOk", checkVectorAndQuatParity(plan) && checkMixerLoopsAndMorph(plan));
  },
  check: (_plan, observations, expected) => {
    const val = readObs(observations, "allOk");
    if (!Predicate.isBoolean(val) || val !== expected.allOk) {
      return Option.fromUndefinedOr(differs("allOk", "allOk", val, expected.allOk)).pipe(
        Option.getOrElse(() => pass),
      );
    }
    return pass;
  },
});
