import { NOTHING, PAIR_SIZE, STEP } from "@effect-three/numbers";
import {
  createAudio,
  createAudioAnalyser,
  createAudioListener,
  createPositionalAudio,
  getAudioContext,
  setAudioContext,
} from "@effect-three/runtime/audio";
import { createObject3D } from "@effect-three/spatial/scene";
import { Array as EffArray, Effect, Option } from "effect";
import {
  Audio,
  AudioAnalyser,
  AudioContext as UpstreamAudioContext,
  AudioListener,
  Object3D,
  PositionalAudio,
} from "three";

import type { SoundScript, Stage } from "./scripts.ts";

/** @hime5 effect-three.test.sounds.tape */
const TAPE = { rate: 22_050, seconds: 1.2, noteSeconds: 0.5, fadePerSample: 0.0002 } as const;

/** @hime5 effect-three.test.sounds.note */
const NOTE = { low: 0.03, high: 0.19, share: 0.4 } as const;

/** @hime5 effect-three.test.sounds.fft-size */
const FFT_SIZE = 256;

/** @hime5 effect-three.test.sounds.tick */
const TICK_MS = 40;

/** @hime5 effect-three.test.sounds.grid */
const GRID_FRAMES = 128;

/** @hime5 effect-three.test.sounds.rig */
interface Rig {
  readonly stage: Stage;
  readonly updateWorld: () => void;
  readonly read: () => readonly number[];
}

/** @hime5 effect-three.test.sounds.recording */
export interface Recording {
  readonly samples: readonly Float32Array[];
  readonly states: readonly (readonly number[])[];
}

const note = (context: BaseAudioContext): AudioBuffer => {
  const length = TAPE.rate * TAPE.noteSeconds;
  const buffer = context.createBuffer(STEP, length, TAPE.rate);
  const samples = Float32Array.from(
    { length },
    (_empty, index) =>
      NOTE.share *
      (Math.sin(index * NOTE.low) + Math.sin(index * NOTE.high)) *
      Math.exp(-index * TAPE.fadePerSample),
  );
  buffer.copyToChannel(samples, NOTHING);
  return buffer;
};

const stateOf = ({ deck }: Stage): readonly number[] => [
  Number(deck.isPlaying),
  Number(deck.hasPlaybackControl),
  Number(deck.getLoop()),
  deck.getVolume(),
  deck.getPlaybackRate(),
  deck.getDetune(),
];

const isLiveContext = (context: BaseAudioContext): context is AudioContext =>
  context.sampleRate > NOTHING;

const chosen = <TSound>(isPanned: boolean, panned: TSound, flat: TSound): TSound => {
  if (isPanned) {
    return panned;
  }
  return flat;
};

/** @hime5 effect-three.test.sounds.ears */
interface Ears extends Pick<Stage["ears"], "position" | "rotateY"> {
  readonly getMasterVolume: () => number;
  readonly setMasterVolume: (volume: number) => unknown;
  readonly setFilter: (filter: AudioNode) => unknown;
  readonly removeFilter: () => unknown;
}

/** @hime5 effect-three.test.sounds.parts */
interface RigParts extends Pick<
  Stage,
  "context" | "deck" | "panned" | "setFilters" | "setDuration" | "setNodeSource"
> {
  readonly listener: Ears;
  readonly world: { readonly updateMatrixWorld: () => void };
  readonly analyser: { readonly getAverageFrequency: () => number };
}

const assemble = ({ listener, world, analyser, ...rest }: RigParts): Rig => {
  const stage: Stage = {
    ...rest,
    ears: listener,
    setMasterVolume: (volume) => listener.setMasterVolume(volume),
    setEarFilter: (filter) => listener.setFilter(filter),
    removeEarFilter: () => listener.removeFilter(),
  };
  return {
    stage,
    updateWorld: (): void => {
      world.updateMatrixWorld();
    },
    read: () => [...stateOf(stage), listener.getMasterVolume(), analyser.getAverageFrequency()],
  };
};

const upstreamRig = (context: BaseAudioContext, { isPanned }: SoundScript): Rig => {
  if (isLiveContext(context)) {
    UpstreamAudioContext.setContext(context);
  }
  const listener = new AudioListener();
  const panned = new PositionalAudio(listener);
  const sound = chosen<Audio<AudioNode>>(isPanned, panned, new Audio(listener));
  sound.setBuffer(note(context));
  return assemble({
    context,
    listener,
    panned,
    deck: sound,
    world: new Object3D().add(listener, sound),
    analyser: new AudioAnalyser(sound, FFT_SIZE),
    setFilters: (filters) => sound.setFilters([...filters]),
    setDuration: (duration) => Object.assign(sound, { duration }),
    setNodeSource: (node) => sound.setNodeSource(node),
  });
};

const portRig = Effect.fn(function* portRig(
  context: BaseAudioContext,
  { isPanned }: SoundScript,
): Effect.fn.Return<Rig> {
  yield* setAudioContext(context);
  const shared = yield* getAudioContext;
  const listener = createAudioListener(shared);
  const panned = createPositionalAudio(listener);
  const sound = chosen<ReturnType<typeof createAudio>>(isPanned, panned, createAudio(listener));
  sound.setBuffer(note(context));
  return assemble({
    context,
    listener,
    panned,
    deck: sound,
    world: createObject3D().add(listener).add(sound),
    analyser: createAudioAnalyser(sound, FFT_SIZE),
    setFilters: (filters) => sound.setFilters(filters),
    setDuration: (seconds) => Object.assign(sound, { duration: Option.some(seconds) }),
    setNodeSource: (node) => sound.setNodeSource(node),
  });
});

const actAt = (rig: Rig, { cues }: SoundScript, at: number): readonly number[] => {
  for (const cue of cues) {
    if (cue.at === at) {
      cue.act(rig.stage);
    }
  }
  rig.updateWorld();
  return rig.read();
};

const gridTime = (at: number): number =>
  (Math.ceil((at * TAPE.rate) / GRID_FRAMES) * GRID_FRAMES) / TAPE.rate;

/** @hime5 effect-three.test.sounds.session */
interface Session {
  readonly script: SoundScript;
  readonly advance: (milliseconds: number) => void;
}

const record = Effect.fn(function* record(
  { script, advance }: Session,
  context: OfflineAudioContext,
  rig: Rig,
): Effect.fn.Return<Recording> {
  const cueAt = Effect.fn(function* cueAt(at: number) {
    yield* Effect.promise(() => context.suspend(gridTime(at)));
    advance(TICK_MS);
    const state = actAt(rig, script, at);
    yield* Effect.promise(() => context.resume());
    return state;
  });
  const times = EffArray.dedupe(
    EffArray.map(({ at }: SoundScript["cues"][number]) => at)(script.cues),
  );
  const [states, buffer] = yield* Effect.all(
    [
      Effect.forEach(times, cueAt, { concurrency: "unbounded" }),
      Effect.promise(() => context.startRendering()),
    ],
    { concurrency: "unbounded" },
  );
  const samples = EffArray.makeBy(buffer.numberOfChannels, (channel) =>
    buffer.getChannelData(channel),
  );
  return { samples, states };
});

const openTape = (): OfflineAudioContext =>
  new OfflineAudioContext(PAIR_SIZE, TAPE.rate * TAPE.seconds, TAPE.rate);

export const recordBoth = Effect.fn(function* recordBoth(
  session: Session,
): Effect.fn.Return<Readonly<{ upstream: Recording; port: Recording }>> {
  const { script } = session;
  const first = openTape();
  const upstream = yield* record(session, first, upstreamRig(first, script));
  const second = openTape();
  const rig = yield* portRig(second, script);
  const port = yield* record(session, second, rig);
  return { upstream, port };
});
