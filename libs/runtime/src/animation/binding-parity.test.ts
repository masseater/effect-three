import { FLIPPED, NOTHING, WHOLE } from "@effect-three/numbers";
import { createEventDispatcher } from "@effect-three/spatial/events";
import { createBone, createGroup } from "@effect-three/spatial/scene";
import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import { Array as EffArray, Option, Predicate, Record as EffRecord, pipe } from "effect";
import { array, constantFrom, double, integer, record } from "fast-check";
import {
  AnimationClip,
  AnimationMixer,
  AnimationObjectGroup,
  Bone,
  BufferGeometry,
  EventDispatcher,
  Float32BufferAttribute,
  Group,
  MeshBasicMaterial,
  NumberKeyframeTrack,
  PropertyBinding,
  Skeleton,
  SkinnedMesh,
  Texture,
} from "three";
import type { AnimationAction } from "three";

import {
  animationClip,
  createAnimationMixer,
  createAnimationObjectGroup,
  createPropertyBinding,
  numberKeyframeTrack,
} from "./index.ts";

/** @hime5 effect-three.test.binding-parity.sample-table */
const SAMPLE = { n0: 0, n1: 1, n2: 2, n3: 3, n8: 8, n16: 16 } as const;

/** @hime5 effect-three.test.binding-parity.plan */
const BINDING_PLAN = { runs: 200, operations: 20, reach: 2, values: 4, lastMember: 3 } as const;

const MEMBERS = [SAMPLE.n0, SAMPLE.n1, SAMPLE.n2, SAMPLE.n3] as const;

/** @hime5 effect-three.test.binding-parity.spans */
const SPANS = { short: 0.125, middle: 0.25, long: 0.5 } as const;

/** @hime5 effect-three.test.binding-parity.seed */
const FIRST_SEED = 1;

/** @hime5 effect-three.test.binding-parity.seeds */
const FIXED_SEEDS = [FIRST_SEED];

/** @hime5 effect-three.test.binding-parity.paths */
const PATHS = [
  ".material.opacity",
  ".material.color",
  ".material.color[g]",
  ".material.map.offset",
  ".map.offset[y]",
  ".bones[wrist].position",
  ".bones[0].position[z]",
  "wrist.scale",
  "wrist.visible",
  ".morphTargetInfluences",
  ".morphTargetInfluences[1]",
  ".morphTargetInfluences[smile]",
  ".material.missing",
  ".material.__proto__",
  "nobody.position",
] as const;

/** @hime5 effect-three.test.binding-parity.step */
interface GroupStep {
  readonly kind: string;
  readonly member: number;
  readonly span: number;
}

/** @hime5 effect-three.test.binding-parity.own-figure */
interface OwnFigure {
  readonly figure: object;
  readonly read: () => readonly unknown[];
}

/** @hime5 effect-three.test.binding-parity.upstream-figure */
interface UpstreamFigure {
  readonly figure: SkinnedMesh;
  readonly read: () => readonly unknown[];
}

const ownFigure = (): OwnFigure => {
  const wrist = createBone({ name: "wrist" });
  const offset = { x: 0, y: 0 };
  const color = { red: 1, green: 1, blue: 1 };
  const map = Option.some({ offset });
  const material = { blending: "normal", needsUpdate: false, opacity: 1, color, map };
  const morphTargetInfluences = [NOTHING, NOTHING];
  const figure = {
    name: "figure",
    children: [],
    material,
    skeleton: { bones: [wrist] },
    morphTargetInfluences,
    morphTargetDictionary: { frown: 0, smile: 1 },
  };
  const read = (): readonly unknown[] => [
    [material.opacity, color.red, color.green, color.blue],
    [offset.x, offset.y],
    [wrist.position.x, wrist.position.y, wrist.position.zz, Number(!wrist.visible)],
    [wrist.scale.x, wrist.scale.y, wrist.scale.zz],
    morphTargetInfluences,
    material.needsUpdate,
  ];
  return { figure, read };
};

const upstreamMorphs = (): BufferGeometry => {
  const geometry = new BufferGeometry();
  const still = new Float32BufferAttribute([NOTHING, NOTHING, NOTHING], SAMPLE.n3);
  geometry.morphAttributes.position = [still, still];
  return geometry;
};

const upstreamFigure = (): UpstreamFigure => {
  const wrist = Object.assign(new Bone(), { name: "wrist" });
  const map = new Texture();
  const material = new MeshBasicMaterial({ map });
  const morphTargetInfluences = [NOTHING, NOTHING];
  const figure = Object.assign(new SkinnedMesh(upstreamMorphs(), material), {
    skeleton: new Skeleton([wrist]),
    morphTargetInfluences,
    morphTargetDictionary: { frown: 0, smile: 1 },
  });
  const { version } = material;
  const read = (): readonly unknown[] => [
    [material.opacity, ...material.color],
    map.offset.toArray(),
    [...wrist.position, Number(!wrist.visible)],
    wrist.scale.toArray(),
    morphTargetInfluences,
    material.version !== version,
  ];
  return { figure, read };
};

const leavesOf = (value: unknown): readonly unknown[] => {
  if (EffArray.isArray(value)) {
    return EffArray.flatMap(leavesOf)(value);
  }
  if (Predicate.isObjectKeyword(value)) {
    return EffArray.flatMap(leavesOf)(EffRecord.values({ ...value }));
  }
  return [value];
};

const isSame = (own: unknown, upstream: unknown): boolean => {
  const mine = leavesOf(own);
  const theirs = leavesOf(upstream);
  return (
    mine.length === theirs.length &&
    pipe(
      theirs,
      EffArray.every((value, index) => mine[index] === value),
    )
  );
};

/** @hime5 effect-three.test.binding-parity.accessor */
interface BufferAccessor {
  readonly getValue: (buffer: Float64Array, offset: number) => void;
  readonly setValue: (buffer: Float64Array, offset: number) => void;
}

const isAccessor = (value: unknown): value is BufferAccessor =>
  Predicate.hasProperty(value, "getValue") && Predicate.hasProperty(value, "setValue");

const numbersOf = (values: Iterable<unknown>): readonly number[] =>
  EffArray.map(Number)([...values]);

const readUpstream = (binding: BufferAccessor): readonly number[] => {
  const read = new Float64Array(SAMPLE.n16).fill(Number.NaN);
  binding.getValue(read, NOTHING);
  return pipe(numbersOf(read), EffArray.filter(Number.isFinite));
};

const ownTrace = (path: string, values: readonly number[]): readonly unknown[] => {
  const { figure, read } = ownFigure();
  const binding = createPropertyBinding(figure, path);
  const before = numbersOf(binding.getValue());
  binding.setValue(values);
  return [before, EffArray.length(before), read()];
};

const upstreamTrace = (path: string, values: readonly number[]): readonly unknown[] => {
  const { figure, read } = upstreamFigure();
  const binding: unknown = new PropertyBinding(figure, path);
  if (!isAccessor(binding)) {
    return [];
  }
  const before = readUpstream(binding);
  binding.setValue(new Float64Array(values), NOTHING);
  return [before, EffArray.length(before), read()];
};

const writesSame = (path: string, values: readonly number[]): boolean =>
  isSame(ownTrace(path, values), upstreamTrace(path, values));

/** @hime5 effect-three.test.binding-parity.own-group-scene */
interface OwnGroupScene {
  readonly members: readonly object[];
  readonly places: () => readonly number[];
  readonly group: Readonly<
    Pick<ReturnType<typeof createAnimationObjectGroup>, "add" | "remove" | "stats" | "uncache">
  >;
  readonly mixer: ReturnType<typeof createAnimationMixer>;
  readonly action: ReturnType<ReturnType<typeof createAnimationMixer>["clipAction"]>;
}

/** @hime5 effect-three.test.binding-parity.upstream-group-scene */
interface UpstreamGroupScene {
  readonly members: readonly Group[];
  readonly places: () => readonly number[];
  readonly group: AnimationObjectGroup;
  readonly mixer: AnimationMixer;
  readonly action: AnimationAction;
}

/** @hime5 effect-three.test.binding-parity.group-scenes */
interface GroupScenes {
  readonly own: OwnGroupScene;
  readonly upstream: UpstreamGroupScene;
}

const ownGroupScene = (): OwnGroupScene => {
  const members = EffArray.map((place: number) =>
    createGroup({ position: { x: place, y: 0, zz: 0 } }),
  )(MEMBERS);
  const group = createAnimationObjectGroup(...members.slice(NOTHING, SAMPLE.n2));
  const mixer = createAnimationMixer(group);
  const track = numberKeyframeTrack(".position[x]", [NOTHING, WHOLE], {
    values: [SAMPLE.n0, SAMPLE.n8],
  });
  return {
    members,
    places: () => EffArray.map(({ position }: (typeof members)[number]) => position.x)(members),
    group,
    mixer,
    action: mixer.clipAction(animationClip("move", [track])),
  };
};

const placedGroup = (place: number): Group => {
  const member = new Group();
  member.position.setX(place);
  return member;
};

const upstreamGroupScene = (): UpstreamGroupScene => {
  const members = EffArray.map(placedGroup)(MEMBERS);
  const group = new AnimationObjectGroup(...members.slice(NOTHING, SAMPLE.n2));
  const mixer = new AnimationMixer(group);
  const track = new NumberKeyframeTrack(".position[x]", [NOTHING, WHOLE], [SAMPLE.n0, SAMPLE.n8]);
  return {
    members,
    places: () => EffArray.map(({ position }: Group) => position.x)(members),
    group,
    mixer,
    action: mixer.clipAction(new AnimationClip("move", FLIPPED, [track])),
  };
};

const pick = <TItem>(items: readonly TItem[], index: number): readonly TItem[] =>
  items.slice(index, index + FIRST_SEED);

/** @hime5 effect-three.test.binding-parity.group-steps */
const GROUP_STEPS: Readonly<Record<string, (scenes: GroupScenes, step: GroupStep) => void>> = {
  add: ({ own, upstream }, { member }) => {
    own.group.add(...pick(own.members, member));
    upstream.group.add(...pick(upstream.members, member));
  },
  remove: ({ own, upstream }, { member }) => {
    own.group.remove(...pick(own.members, member));
    upstream.group.remove(...pick(upstream.members, member));
  },
  uncache: ({ own, upstream }, { member }) => {
    own.group.uncache(...pick(own.members, member));
    upstream.group.uncache(...pick(upstream.members, member));
  },
  play: ({ own, upstream }) => {
    own.action.play();
    upstream.action.play();
  },
  stop: ({ own, upstream }) => {
    own.action.stop();
    upstream.action.stop();
  },
  update: ({ own, upstream }, { span }) => {
    own.mixer.update(span);
    upstream.mixer.update(span);
  },
};

const isGroupSame = ({ own, upstream }: GroupScenes): boolean =>
  isSame(own.places(), upstream.places()) &&
  Predicate.hasProperty(upstream.group, "stats") &&
  isSame(own.group.stats, upstream.group.stats);

/** @hime5 effect-three.test.binding-parity.ping */
interface Ping {
  readonly type: "ping";
  readonly value: number;
}

/** @hime5 effect-three.test.binding-parity.listened */
interface Listened {
  readonly heard: () => readonly number[];
  readonly follow: (step: GroupStep) => void;
}

/** @hime5 effect-three.test.binding-parity.ping-target */
interface PingTarget {
  readonly addEventListener: (type: "ping", listener: (event: Ping) => void) => void;
  readonly hasEventListener: (type: "ping", listener: (event: Ping) => void) => boolean;
  readonly removeEventListener: (type: "ping", listener: (event: Ping) => void) => void;
  readonly dispatchEvent: (event: Ping) => void;
}

const listenTo = (target: PingTarget): Listened => {
  const heard: number[] = [];
  const listeners = EffArray.map((id: number) => ({ value }: Ping): void => {
    heard.push(id, value);
  })(MEMBERS);
  return {
    heard: () => heard,
    follow: ({ kind, member, span }): void => {
      for (const listener of pick(listeners, member)) {
        if (kind === "add" || kind === "play") {
          target.addEventListener("ping", listener);
        }
        if (kind === "remove" || kind === "uncache") {
          target.removeEventListener("ping", listener);
        }
        heard.push(Number(target.hasEventListener("ping", listener)));
      }
      target.dispatchEvent({ type: "ping", value: span });
    },
  };
};

const hearsSame = (steps: readonly GroupStep[]): boolean => {
  const own = listenTo(createEventDispatcher<Ping, string>("target"));
  const upstream = listenTo(new EventDispatcher<{ ping: { value: number } }>());
  for (const step of steps) {
    own.follow(step);
    upstream.follow(step);
  }
  return isSame(own.heard(), upstream.heard());
};

/** @hime5 effect-three.test.binding-parity.coordinate */
const coordinate = double({ min: -BINDING_PLAN.reach, max: BINDING_PLAN.reach, noNaN: true });

/** @hime5 effect-three.test.binding-parity.group-step-plan */
const groupStep = record({
  kind: constantFrom("update", "update", "play", ...EffRecord.keys(GROUP_STEPS)),
  member: integer({ min: 0, max: BINDING_PLAN.lastMember }),
  span: constantFrom(...EffRecord.values(SPANS)),
});

oracleProperty({
  id: "effect-three.animation.bindings-match-three",
  owns: [
    "src/animation/property-binding.ts#createPropertyBinding",
    "src/animation/object-group.ts#createAnimationObjectGroup",
  ],
  law: {
    statement:
      "Track paths read and write the same properties as in three, for one object and for a group.",
    authority: "three@0.188.0 PropertyBinding, AnimationObjectGroup and EventDispatcher",
    limits: "One skinned figure and up to four group members.",
  },
  histories: {
    arbitrary: record({
      path: constantFrom(...PATHS),
      values: array(coordinate, {
        minLength: BINDING_PLAN.values,
        maxLength: BINDING_PLAN.values,
      }),
      steps: array(groupStep, { minLength: 2, maxLength: BINDING_PLAN.operations }),
    }),
    runs: BINDING_PLAN.runs,
    fixedSeeds: FIXED_SEEDS,
  },
  model: () => true,
  driver: ({ path, values, steps }, observe) => {
    observe(path, writesSame(path, values));
    const scene = { own: ownGroupScene(), upstream: upstreamGroupScene() };
    for (const [index, step] of steps.entries()) {
      const apply = Option.fromUndefinedOr(GROUP_STEPS[step.kind]);
      if (Option.isSome(apply)) {
        apply.value(scene, step);
      }
      observe(`${index} ${step.kind}`, isGroupSame(scene));
    }
    observe("events", hearsSame(steps));
  },
  check: (_plan, observations: readonly Observation[], expected) =>
    EffArray.findFirst(observations, ({ value }) => value !== expected).pipe(
      Option.flatMap(({ checkpoint, value }) =>
        Option.fromUndefinedOr(differs(checkpoint, "three binding", value, expected)),
      ),
      Option.getOrElse(() => pass),
    ),
});
