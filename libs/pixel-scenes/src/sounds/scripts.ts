import { TWICE, WHOLE } from "@effect-three/numbers";
import { Array as EffArray, Record as EffRecord } from "effect";

/** @hime5 effect-three.test.sounds.deck */
export interface Deck {
  readonly position: { readonly set: (x: number, y: number, zz: number) => unknown };
  readonly rotateY: (angle: number) => unknown;
  readonly play: (delay?: number) => unknown;
  readonly pause: () => unknown;
  readonly stop: (delay?: number) => unknown;
  readonly disconnect: () => unknown;
  readonly connect: () => unknown;
  readonly setVolume: (volume: number) => unknown;
  readonly setDetune: (cents: number) => unknown;
  readonly setPlaybackRate: (rate: number) => unknown;
  readonly setLoop: (loop: boolean) => unknown;
  readonly setLoopStart: (seconds: number) => unknown;
  readonly setLoopEnd: (seconds: number) => unknown;
  readonly getVolume: () => number;
  readonly getPlaybackRate: () => number;
  readonly getDetune: () => number;
  readonly getLoop: () => boolean;
  readonly isPlaying: boolean;
  readonly hasPlaybackControl: boolean;
}

/** @hime5 effect-three.test.sounds.panned-deck */
interface PannedDeck {
  readonly setRefDistance: (distance: number) => unknown;
  readonly setMaxDistance: (distance: number) => unknown;
  readonly setRolloffFactor: (factor: number) => unknown;
  readonly setDistanceModel: (model: DistanceModelType) => unknown;
  readonly setDirectionalCone: (inner: number, outer: number, gain: number) => unknown;
}

/** @hime5 effect-three.test.sounds.stage */
export interface Stage {
  readonly context: BaseAudioContext;
  readonly deck: Deck;
  readonly panned: PannedDeck;
  readonly ears: Pick<Deck, "position" | "rotateY">;
  readonly setMasterVolume: (volume: number) => unknown;
  readonly setEarFilter: (filter: AudioNode) => unknown;
  readonly removeEarFilter: () => unknown;
  readonly setFilters: (filters: readonly AudioNode[]) => unknown;
  readonly setDuration: (seconds: number) => unknown;
  readonly setNodeSource: (node: AudioNode) => unknown;
}

/** @hime5 effect-three.test.sounds.cue */
interface Cue {
  readonly at: number;
  readonly act: (stage: Stage) => unknown;
}

/** @hime5 effect-three.test.sounds.script */
export interface SoundScript {
  readonly name: string;
  readonly isPanned: boolean;
  readonly cues: readonly Cue[];
}

const lowPass = ({ context }: Stage, frequency: number): BiquadFilterNode => {
  const filter = context.createBiquadFilter();
  filter.type = "lowpass";
  filter.frequency.value = frequency;
  return filter;
};

/** @hime5 effect-three.test.sounds.pitches */
const PITCH = { muffled: 400, dull: 900, tone: 330, fifth: 700 } as const;

const steadyTone = ({ context }: Stage): OscillatorNode => {
  const tone = context.createOscillator();
  tone.frequency.value = PITCH.tone;
  tone.start();
  return tone;
};

/** @hime5 effect-three.test.sounds.spots */
const SPOT = { near: 2, far: 9, left: -4, turned: 1.2 } as const;

/** @hime5 effect-three.test.sounds.levels */
const LEVEL = { soft: 0.3, half: 0.5, fast: 1.5, short: 0.12, from: 0.05 } as const;

/** @hime5 effect-three.test.sounds.cone */
const CONE = { inner: 60, outer: 140, gain: 0.1 } as const;

/** @hime5 effect-three.test.sounds.flat-scripts */
const FLAT_CUES: Readonly<Record<string, readonly Cue[]>> = {
  "plays, pauses and goes on": [
    { at: 0, act: ({ deck }) => deck.play() },
    { at: 0.1, act: ({ deck }) => deck.pause() },
    { at: 0.2, act: ({ deck }) => deck.play() },
    { at: 0.3, act: ({ deck }) => deck.stop() },
    { at: 0.4, act: ({ deck }) => deck.play(LEVEL.from) },
  ],
  "bends the speed and the pitch": [
    { at: 0, act: ({ deck }) => deck.setPlaybackRate(LEVEL.fast) },
    { at: 0, act: ({ deck }) => deck.play() },
    { at: 0.1, act: ({ deck }) => deck.setDetune(PITCH.fifth) },
    { at: 0.2, act: ({ deck }) => deck.pause() },
    { at: 0.25, act: ({ deck }) => deck.setPlaybackRate(LEVEL.half) },
    { at: 0.3, act: ({ deck }) => deck.play() },
  ],
  "loops a part and pauses in it": [
    { at: 0, act: ({ deck }) => deck.setLoop(true) },
    { at: 0, act: ({ deck }) => deck.setLoopStart(LEVEL.from) },
    { at: 0, act: ({ deck }) => deck.setLoopEnd(LEVEL.short) },
    { at: 0, act: ({ deck }) => deck.play() },
    { at: 0.7, act: ({ deck }) => deck.pause() },
    { at: 0.75, act: ({ deck }) => deck.play() },
    { at: 0.9, act: ({ deck }) => deck.setLoop(false) },
  ],
  "starts from an offset for a while": [
    { at: 0, act: ({ deck }) => Object.assign(deck, { offset: LEVEL.short }) },
    { at: 0, act: ({ setDuration }) => setDuration(LEVEL.short) },
    { at: 0, act: ({ deck }) => deck.play() },
    { at: 0.5, act: ({ deck }) => deck.play() },
  ],
  "changes the volumes": [
    { at: 0, act: ({ deck }) => deck.setVolume(LEVEL.soft) },
    { at: 0, act: ({ deck }) => deck.play() },
    { at: 0.2, act: ({ setMasterVolume }) => setMasterVolume(LEVEL.half) },
    { at: 0.3, act: ({ deck }) => deck.setVolume(WHOLE) },
  ],
  "passes filters": [
    { at: 0, act: (stage) => stage.setFilters([lowPass(stage, PITCH.dull)]) },
    { at: 0, act: ({ deck }) => deck.play() },
    { at: 0.15, act: (stage) => stage.setEarFilter(lowPass(stage, PITCH.muffled)) },
    {
      at: 0.25,
      act: (stage) =>
        stage.setFilters([lowPass(stage, PITCH.dull), lowPass(stage, PITCH.dull * TWICE)]),
    },
    { at: 0.35, act: ({ removeEarFilter }) => removeEarFilter() },
    { at: 0.4, act: ({ setFilters }) => setFilters([]) },
    { at: 0.5, act: ({ deck }) => deck.disconnect() },
    { at: 0.6, act: ({ deck }) => deck.connect() },
  ],
  "takes a node as its source": [
    {
      at: 0,
      act: (stage) => stage.setNodeSource(steadyTone(stage)),
    },
    { at: 0.1, act: ({ deck }) => deck.play() },
    { at: 0.2, act: ({ deck }) => deck.setLoop(true) },
    { at: 0.3, act: ({ deck }) => deck.setPlaybackRate(TWICE) },
  ],
};

/** @hime5 effect-three.test.sounds.panned-cues */
const PANNED_CUES: Readonly<Record<string, readonly Cue[]>> = {
  "moves around the ears": [
    { at: 0, act: ({ deck }) => deck.position.set(SPOT.left, WHOLE, -SPOT.near) },
    { at: 0, act: ({ deck }) => deck.play() },
    { at: 0.2, act: ({ deck }) => deck.position.set(SPOT.near, WHOLE, -SPOT.near) },
    { at: 0.4, act: ({ ears }) => ears.rotateY(SPOT.turned) },
    { at: 0.5, act: ({ ears }) => ears.position.set(WHOLE, WHOLE, SPOT.near) },
  ],
  "fades with distance": [
    { at: 0, act: ({ panned }) => panned.setDistanceModel("linear") },
    { at: 0, act: ({ panned }) => panned.setMaxDistance(SPOT.far * TWICE) },
    { at: 0, act: ({ panned }) => panned.setRefDistance(SPOT.near) },
    { at: 0, act: ({ panned }) => panned.setRolloffFactor(LEVEL.half) },
    { at: 0, act: ({ deck }) => deck.play() },
    { at: 0.1, act: ({ deck }) => deck.position.set(WHOLE, WHOLE, -SPOT.far) },
    { at: 0.3, act: ({ panned }) => panned.setDistanceModel("exponential") },
  ],
  "turns its cone away": [
    { at: 0, act: ({ panned }) => panned.setDirectionalCone(CONE.inner, CONE.outer, CONE.gain) },
    { at: 0, act: ({ deck }) => deck.position.set(WHOLE, WHOLE, -SPOT.near) },
    { at: 0, act: ({ deck }) => deck.play() },
    { at: 0.2, act: ({ deck }) => deck.rotateY(SPOT.turned * TWICE) },
    { at: 0.5, act: ({ deck }) => deck.disconnect() },
    { at: 0.6, act: ({ deck }) => deck.connect() },
  ],
};

const scriptsOf = (
  table: Readonly<Record<string, readonly Cue[]>>,
  isPanned: boolean,
): readonly SoundScript[] =>
  EffArray.map(EffRecord.toEntries(table), ([name, cues]) => ({ name, isPanned, cues }));

export const soundScripts = (): readonly SoundScript[] => [
  ...scriptsOf(FLAT_CUES, false),
  ...scriptsOf(PANNED_CUES, true),
];
