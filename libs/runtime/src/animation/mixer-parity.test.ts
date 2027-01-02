import { LAST_OFFSET, NOTHING, WHOLE } from "@effect-three/numbers";
import { createGroup, createMesh } from "@effect-three/spatial/scene";
import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import { Array as EffArray, Option, Predicate, Record as EffRecord, pipe } from "effect";
import { array, boolean, constantFrom, double, integer, record, tuple } from "fast-check";
import {
  AdditiveAnimationBlendMode,
  AnimationClip,
  AnimationMixer,
  BooleanKeyframeTrack,
  BufferGeometry,
  ColorKeyframeTrack,
  Group,
  InterpolateBezier,
  InterpolateDiscrete,
  InterpolateLinear,
  InterpolateSmooth,
  LoopOnce,
  LoopPingPong,
  LoopRepeat,
  Mesh,
  MeshBasicMaterial,
  NormalAnimationBlendMode,
  NumberKeyframeTrack,
  QuaternionKeyframeTrack,
  StringKeyframeTrack,
  VectorKeyframeTrack,
} from "three";
import type { AnimationAction, KeyframeTrack } from "three";

import {
  animationClip,
  booleanKeyframeTrack,
  colorKeyframeTrack,
  createAnimationMixer,
  numberKeyframeTrack,
  quaternionKeyframeTrack,
  stringKeyframeTrack,
  vectorKeyframeTrack,
} from "./index.ts";

/** @hime5 effect-three.test.mixer-parity.sample-table */
const SAMPLE = { n3: 3, n4: 4 } as const;

/** @hime5 effect-three.test.mixer-parity.plan */
const MIXER_PLAN = {
  tolerance: 1e-5,
  runs: 400,
  keys: 4,
  lean: 0.1,
  upright: 3,
  operations: 30,
  channels: 12,
  amount: 2,
  repetitions: 3,
} as const;

/** @hime5 effect-three.test.mixer-parity.modes */
const MODES = {
  discrete: InterpolateDiscrete,
  linear: InterpolateLinear,
  smooth: InterpolateSmooth,
  bezier: InterpolateBezier,
} as const;

/** @hime5 effect-three.test.mixer-parity.loops */
const LOOPS = { once: LoopOnce, repeat: LoopRepeat, pingpong: LoopPingPong } as const;

/** @hime5 effect-three.test.mixer-parity.blends */
const BLENDS = {
  normal: NormalAnimationBlendMode,
  additive: AdditiveAnimationBlendMode,
} as const;

/** @hime5 effect-three.test.mixer-parity.stretches */
const STRETCHES = { same: 1, shorter: 0.6, longer: 1.5 } as const;

/** @hime5 effect-three.test.mixer-parity.seed */
const FIRST_SEED = 1;

/** @hime5 effect-three.test.mixer-parity.seeds */
const FIXED_SEEDS = [FIRST_SEED];

/** @hime5 effect-three.test.mixer-parity.layout */
const LAYOUT = { position: 0, turn: 3, color: 7, opacity: 10, height: 11 } as const;

/** @hime5 effect-three.test.mixer-parity.labels */
const LABELS = ["first", "second", "third", "fourth"] as const;

/** @hime5 effect-three.test.mixer-parity.action-slots */
const ACTION_SLOTS = { first: 0, second: 1, third: 2 } as const;

/** @hime5 effect-three.test.mixer-parity.clip-plan */
interface ClipPlan {
  readonly steps: readonly number[];
  readonly values: readonly number[];
  readonly interpolation: keyof typeof MODES;
  readonly blendMode: keyof typeof BLENDS;
  readonly stretch: number;
}

/** @hime5 effect-three.test.mixer-parity.operation */
interface Operation {
  readonly kind: string;
  readonly target: number;
  readonly other: number;
  readonly amount: number;
  readonly span: number;
  readonly flag: boolean;
  readonly loop: keyof typeof LOOPS;
  readonly repetitions: number;
}

type OwnAction = ReturnType<ReturnType<typeof createAnimationMixer>["clipAction"]>;

/** @hime5 effect-three.test.mixer-parity.own-scene */
interface OwnScene {
  readonly root: object;
  readonly mixer: ReturnType<typeof createAnimationMixer>;
  readonly action: (index: number) => OwnAction;
  readonly read: () => readonly unknown[];
}

/** @hime5 effect-three.test.mixer-parity.upstream-scene */
interface UpstreamScene {
  readonly root: Group;
  readonly mixer: AnimationMixer;
  readonly action: (index: number) => AnimationAction;
  readonly setLoop: (index: number, loop: keyof typeof LOOPS, repetitions: number) => void;
  readonly read: () => readonly unknown[];
}

/** @hime5 effect-three.test.mixer-parity.scene-pair */
interface ScenePair {
  readonly own: OwnScene;
  readonly upstream: UpstreamScene;
}

/** @hime5 effect-three.test.mixer-parity.curve-spec */
interface CurveSpec {
  readonly values: readonly number[];
  readonly inTangents: readonly number[];
  readonly outTangents: readonly number[];
}

/** @hime5 effect-three.test.mixer-parity.track-specs */
interface TrackSpecs {
  readonly duration: number;
  readonly times: readonly number[];
  readonly position: CurveSpec;
  readonly turn: CurveSpec;
  readonly color: CurveSpec;
  readonly opacity: CurveSpec;
  readonly height: CurveSpec;
  readonly flags: readonly boolean[];
  readonly labels: readonly string[];
}

/** @hime5 effect-three.test.mixer-parity.amount */
const amount = double({ min: -MIXER_PLAN.amount, max: MIXER_PLAN.amount, noNaN: true });

/** @hime5 effect-three.test.mixer-parity.positive */
const positive = double({ min: 0.05, max: MIXER_PLAN.amount, noNaN: true });

/** @hime5 effect-three.test.mixer-parity.clip-history */
const clipPlan = record({
  steps: array(positive, { minLength: 2, maxLength: MIXER_PLAN.keys }),
  values: array(amount, {
    minLength: MIXER_PLAN.keys * MIXER_PLAN.channels,
    maxLength: MIXER_PLAN.keys * MIXER_PLAN.channels,
  }),
  interpolation: constantFrom("discrete", "linear", "smooth", "bezier"),
  blendMode: constantFrom("normal", "additive"),
  stretch: constantFrom(...EffRecord.values(STRETCHES)),
});

const channelValues = (plan: ClipPlan, from: number, size: number): readonly number[] =>
  EffArray.flatMap((_step: number, key) => {
    const start = key * MIXER_PLAN.channels + from;
    const part = plan.values.slice(start, start + size);
    if (from !== LAYOUT.turn) {
      return part;
    }
    const turned = [...part.slice(FIRST_SEED), MIXER_PLAN.upright];
    const length = Math.hypot(...turned);
    return EffArray.map((value: number) => value / length)(turned);
  })(plan.steps);

const keyTimes = (plan: ClipPlan): readonly number[] => {
  let now = -FIRST_SEED;
  return EffArray.map((step: number) => {
    now = Math.max(now + step, NOTHING);
    return now;
  })(plan.steps);
};

const tangentsFor = (
  times: readonly number[],
  values: readonly number[],
  lean: number,
): readonly number[] => {
  const size = values.length / times.length;
  return EffArray.flatMap((value: number, index) => [
    (times[Math.floor(index / size)] ?? NOTHING) + lean,
    value + lean,
  ])(values);
};

const trackSpecs = (plan: ClipPlan): TrackSpecs => {
  const times = keyTimes(plan);
  const curve = (from: number, size: number): CurveSpec => {
    const values = channelValues(plan, from, size);
    return {
      values,
      inTangents: tangentsFor(times, values, -MIXER_PLAN.lean),
      outTangents: tangentsFor(times, values, MIXER_PLAN.lean),
    };
  };
  const opacity = curve(LAYOUT.opacity, WHOLE);
  return {
    times,
    duration: (times[times.length - LAST_OFFSET] ?? NOTHING) * plan.stretch,
    position: curve(LAYOUT.position, SAMPLE.n3),
    turn: curve(LAYOUT.turn, SAMPLE.n4),
    color: curve(LAYOUT.color, SAMPLE.n3),
    opacity,
    height: curve(LAYOUT.height, WHOLE),
    flags: EffArray.map((value: number) => value > NOTHING)(opacity.values),
    labels: LABELS.slice(NOTHING, times.length),
  };
};

const ownClip = (plan: ClipPlan, name: string): ReturnType<typeof animationClip> => {
  const specs = trackSpecs(plan);
  const { interpolation, blendMode } = plan;
  const curve = (spec: CurveSpec): CurveSpec & Readonly<{ interpolation: keyof typeof MODES }> => ({
    ...spec,
    interpolation,
  });
  return animationClip(
    name,
    [
      vectorKeyframeTrack(".position", specs.times, curve(specs.position)),
      quaternionKeyframeTrack("arm.quaternion", specs.times, curve(specs.turn)),
      colorKeyframeTrack("arm.material.color", specs.times, curve(specs.color)),
      numberKeyframeTrack("arm.material.opacity", specs.times, curve(specs.opacity)),
      numberKeyframeTrack("arm.position[z]", specs.times, curve(specs.height)),
      booleanKeyframeTrack("arm.visible", specs.times, specs.flags),
      stringKeyframeTrack("arm.userData[label]", specs.times, specs.labels),
      numberKeyframeTrack("nobody.opacity", specs.times, curve(specs.height)),
    ],
    { duration: specs.duration, blendMode },
  );
};

/** @hime5 effect-three.test.mixer-parity.upstream-tracks */
const UPSTREAM_TRACKS = {
  vector: VectorKeyframeTrack,
  quaternion: QuaternionKeyframeTrack,
  color: ColorKeyframeTrack,
  number: NumberKeyframeTrack,
} as const;

const upstreamClip = (plan: ClipPlan, name: string): AnimationClip => {
  const specs = trackSpecs(plan);
  const times = [...specs.times];
  const bent = (
    kind: keyof typeof UPSTREAM_TRACKS,
    path: string,
    { values, inTangents, outTangents }: CurveSpec,
  ): KeyframeTrack =>
    Object.assign(new UPSTREAM_TRACKS[kind](path, times, [...values], MODES[plan.interpolation]), {
      settings: {
        inTangents: new Float32Array(inTangents),
        outTangents: new Float32Array(outTangents),
      },
    });
  return new AnimationClip(
    name,
    specs.duration,
    [
      bent("vector", ".position", specs.position),
      bent("quaternion", "arm.quaternion", specs.turn),
      bent("color", "arm.material.color", specs.color),
      bent("number", "arm.material.opacity", specs.opacity),
      bent("number", "arm.position[z]", specs.height),
      new BooleanKeyframeTrack("arm.visible", times, [...specs.flags]),
      new StringKeyframeTrack("arm.userData[label]", times, [...specs.labels]),
      bent("number", "nobody.opacity", specs.height),
    ],
    BLENDS[plan.blendMode],
  );
};

const usageOf = ({
  time,
  stats,
}: Readonly<{ time: number; stats: AnimationMixer["stats"] }>): readonly unknown[] => [
  time,
  [stats.actions.total, stats.actions.inUse],
  [stats.bindings.total, stats.bindings.inUse],
  [stats.controlInterpolants.total, stats.controlInterpolants.inUse],
];

const ownBody = (): Pick<OwnScene, "root" | "read"> => {
  const root = createGroup();
  const color = { red: 1, green: 1, blue: 1 };
  const material = { blending: "normal", needsUpdate: false, opacity: 1, color };
  const arm = createMesh({}, material, { name: "arm" });
  arm.userData["label"] = "none";
  root.add(arm);
  return {
    root,
    read: () => [
      [root.position.x, root.position.y, root.position.zz],
      [arm.quaternion.x, arm.quaternion.y, arm.quaternion.zz, arm.quaternion.ww],
      [color.red, color.green, color.blue, material.opacity],
      [arm.position.zz, arm.visible, arm.userData["label"]],
    ],
  };
};

const ownActionState = (played: OwnAction): readonly unknown[] => {
  const { time, timeScale, weight, paused, enabled } = played.settings;
  return [
    [time, timeScale, weight, paused, enabled],
    [played.getEffectiveWeight(), played.getEffectiveTimeScale()],
    [played.isRunning(), played.isScheduled()],
  ];
};

const ownScene = (plans: readonly ClipPlan[]): OwnScene => {
  const { root, read } = ownBody();
  const events: string[] = [];
  const mixer = createAnimationMixer(root);
  mixer.addEventListener("loop", (event) => {
    events.push(`loop ${Number("loopDelta" in event && event.loopDelta)}`);
  });
  mixer.addEventListener("finished", (event) => {
    events.push(`finished ${Number("direction" in event && event.direction)}`);
  });
  const clips = EffArray.map((plan: ClipPlan, index) => ownClip(plan, String(index)))(plans);
  const action = (index: number): OwnAction =>
    mixer.clipAction(clips[index] ?? animationClip("none", []));
  const actionStates = (): readonly unknown[] =>
    EffArray.map((index: number) => ownActionState(action(index)))(EffRecord.values(ACTION_SLOTS));
  return { root, mixer, action, read: () => [read(), usageOf(mixer), events, actionStates()] };
};

const upstreamBody = (): Pick<UpstreamScene, "root" | "read"> => {
  const root = new Group();
  const material = new MeshBasicMaterial();
  const arm = new Mesh(new BufferGeometry(), material);
  Object.assign(arm, { name: "arm", userData: { label: "none" } });
  root.add(arm);
  return {
    root,
    read: () => [
      root.position.toArray(),
      arm.quaternion.toArray(),
      [...material.color, material.opacity],
      [arm.position.z, arm.visible, arm.userData["label"]],
    ],
  };
};

const upstreamActionState = (played: AnimationAction): readonly unknown[] => [
  [played.time, played.timeScale, played.weight, played.paused, played.enabled],
  [played.getEffectiveWeight(), played.getEffectiveTimeScale()],
  [played.isRunning(), played.isScheduled()],
];

const upstreamScene = (plans: readonly ClipPlan[]): UpstreamScene => {
  const { root, read } = upstreamBody();
  const events: string[] = [];
  const mixer = new AnimationMixer(root);
  mixer.addEventListener("loop", ({ loopDelta }) => {
    events.push(`loop ${loopDelta}`);
  });
  mixer.addEventListener("finished", ({ direction }) => {
    events.push(`finished ${direction}`);
  });
  const clips = EffArray.map((plan: ClipPlan, index) => upstreamClip(plan, String(index)))(plans);
  const action = (index: number): AnimationAction =>
    mixer.clipAction(clips[index] ?? new AnimationClip("none"));
  const actionStates = (): readonly unknown[] =>
    EffArray.map((index: number) => upstreamActionState(action(index)))(
      EffRecord.values(ACTION_SLOTS),
    );
  return {
    root,
    mixer,
    action,
    setLoop: (index, loop, repetitions): void => {
      action(index).setLoop(LOOPS[loop], repetitions);
    },
    read: () => [read(), usageOf(mixer), events, actionStates()],
  };
};

/** @hime5 effect-three.test.mixer-parity.operations */
const OPERATIONS: Readonly<Record<string, (pair: ScenePair, operation: Operation) => void>> = {
  play: ({ own, upstream }, { target }) => {
    own.action(target).play();
    upstream.action(target).play();
  },
  forward: ({ own, upstream }, { span }) => {
    own.mixer.update(span);
    upstream.mixer.update(span);
  },
  either: ({ own, upstream }, { amount: delta }) => {
    own.mixer.update(delta);
    upstream.mixer.update(delta);
  },
  stop: ({ own, upstream }, { target }) => {
    own.action(target).stop();
    upstream.action(target).stop();
  },
  reset: ({ own, upstream }, { target }) => {
    own.action(target).reset();
    upstream.action(target).reset();
  },
  fadeIn: ({ own, upstream }, { target, span }) => {
    own.action(target).fadeIn(span);
    upstream.action(target).fadeIn(span);
  },
  fadeOut: ({ own, upstream }, { target, span }) => {
    own.action(target).fadeOut(span);
    upstream.action(target).fadeOut(span);
  },
  crossFade: ({ own, upstream }, { target, other, span, flag }) => {
    own.action(target).crossFadeTo(own.action(other), span, flag);
    upstream.action(target).crossFadeTo(upstream.action(other), span, flag);
  },
  warp: ({ own, upstream }, { target, amount: start, span }) => {
    own.action(target).warp(start, span, span);
    upstream.action(target).warp(start, span, span);
  },
  halt: ({ own, upstream }, { target, span }) => {
    own.action(target).halt(span);
    upstream.action(target).halt(span);
  },
  loop: ({ own, upstream }, { target, loop, repetitions }) => {
    own.action(target).setLoop(loop, repetitions);
    upstream.setLoop(target, loop, repetitions);
  },
  timeScale: ({ own, upstream }, { target, amount: scale }) => {
    own.action(target).setEffectiveTimeScale(scale);
    upstream.action(target).setEffectiveTimeScale(scale);
  },
  weight: ({ own, upstream }, { target, span }) => {
    own.action(target).setEffectiveWeight(span);
    upstream.action(target).setEffectiveWeight(span);
  },
  startAt: ({ own, upstream }, { target, span }) => {
    own.action(target).startAt(own.mixer.time + span);
    upstream.action(target).startAt(upstream.mixer.time + span);
  },
  duration: ({ own, upstream }, { target, span }) => {
    own.action(target).setDuration(span);
    upstream.action(target).setDuration(span);
  },
  sync: ({ own, upstream }, { target, other }) => {
    own.action(target).syncWith(own.action(other));
    upstream.action(target).syncWith(upstream.action(other));
  },
  clamp: ({ own, upstream }, { target, flag }) => {
    own.action(target).configure({ clampWhenFinished: flag });
    upstream.action(target).clampWhenFinished = flag;
  },
  slopes: ({ own, upstream }, { target, flag }) => {
    own.action(target).configure({ zeroSlopeAtStart: flag, zeroSlopeAtEnd: !flag });
    const action = upstream.action(target);
    action.zeroSlopeAtStart = flag;
    action.zeroSlopeAtEnd = !flag;
  },
  setTime: ({ own, upstream }, { amount: time }) => {
    own.mixer.setTime(time);
    upstream.mixer.setTime(time);
  },
  stopAll: ({ own, upstream }) => {
    own.mixer.stopAllAction();
    upstream.mixer.stopAllAction();
  },
  uncacheAction: ({ own, upstream }, { target }) => {
    own.mixer.uncacheAction(own.action(target).getClip());
    upstream.mixer.uncacheAction(upstream.action(target).getClip());
  },
  uncacheClip: ({ own, upstream }, { target }) => {
    own.mixer.uncacheClip(own.action(target).getClip());
    upstream.mixer.uncacheClip(upstream.action(target).getClip());
  },
  uncacheRoot: ({ own, upstream }) => {
    own.mixer.uncacheRoot(own.root);
    upstream.mixer.uncacheRoot(upstream.root);
  },
  mixerScale: ({ own, upstream }, { span }) => {
    own.mixer.setTimeScale(span);
    upstream.mixer.timeScale = span;
  },
};

const leavesOf = (value: unknown): readonly unknown[] => {
  if (EffArray.isArray(value)) {
    return EffArray.flatMap(leavesOf)(value);
  }
  return [value];
};

const isSame = (own: unknown, upstream: unknown): boolean => {
  if (Predicate.isNumber(own) && Predicate.isNumber(upstream)) {
    const room = MIXER_PLAN.tolerance * Math.max(Math.abs(upstream), FIRST_SEED);
    return Object.is(own, upstream) || Math.abs(own - upstream) <= room;
  }
  return Number(own) === Number(upstream) || own === upstream;
};

const isSameState = ({ own, upstream }: ScenePair): boolean => {
  const mine = leavesOf(own.read());
  const theirs = leavesOf(upstream.read());
  return (
    mine.length === theirs.length &&
    pipe(
      theirs,
      EffArray.every((value, index) => isSame(mine[index], value)),
    )
  );
};

/** @hime5 effect-three.test.mixer-parity.action-slot */
const actionSlot = constantFrom(...EffRecord.values(ACTION_SLOTS));

/** @hime5 effect-three.test.mixer-parity.operation-history */
const operation = record({
  kind: constantFrom(
    "play",
    "play",
    "forward",
    "forward",
    "forward",
    ...EffRecord.keys(OPERATIONS),
  ),
  target: actionSlot,
  other: actionSlot,
  amount,
  span: positive,
  flag: boolean(),
  loop: constantFrom("once", "repeat", "pingpong"),
  repetitions: integer({ min: 0, max: MIXER_PLAN.repetitions }),
});

oracleProperty({
  id: "effect-three.animation.mixer-plays-like-three",
  owns: [
    "src/animation/mixer.ts#createAnimationMixer",
    "src/animation/action.ts#ClipAction",
    "src/animation/property-mixer.ts#PropertyMixer",
    "src/animation/loop.ts#advanceLoop",
  ],
  law: {
    statement:
      "Playing, fading, warping, looping, stopping and uncaching clips moves every bound property as in three.",
    authority: "three@0.188.0 AnimationMixer, AnimationAction and PropertyMixer",
    limits:
      "Three clips on one root with two to four keys and up to thirty operations; uncached actions are fetched again because three does not rebind stale ones.",
  },
  histories: {
    arbitrary: record({
      clips: tuple(clipPlan, clipPlan, clipPlan),
      operations: array(operation, { minLength: 6, maxLength: MIXER_PLAN.operations }),
    }),
    runs: MIXER_PLAN.runs,
    fixedSeeds: FIXED_SEEDS,
  },
  model: () => true,
  driver: ({ clips, operations }, observe) => {
    const pair = { own: ownScene(clips), upstream: upstreamScene(clips) };
    for (const [index, step] of operations.entries()) {
      const apply = Option.fromUndefinedOr(OPERATIONS[step.kind]);
      if (Option.isSome(apply)) {
        apply.value(pair, step);
      }
      observe(`${index} ${step.kind}`, isSameState(pair));
    }
  },
  check: (_plan, observations: readonly Observation[], expected) =>
    EffArray.findFirst(observations, ({ value }) => value !== expected).pipe(
      Option.flatMap(({ checkpoint, value }) =>
        Option.fromUndefinedOr(differs(checkpoint, "three mixer state", value, expected)),
      ),
      Option.getOrElse(() => pass),
    ),
});
