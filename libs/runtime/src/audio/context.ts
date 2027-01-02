import { Effect, Option, Ref } from "effect";

/** @hime5 effect-three.runtime.audio.context */
export interface SoundContext extends BaseAudioContext {}

/** @hime5 effect-three.runtime.audio.shared-context */
const SHARED_CONTEXT = Ref.makeUnsafe(Option.none<SoundContext>());

/** @hime5 effect-three.runtime.audio.open-context */
const openContext = Effect.sync(() => new AudioContext());

/** @hime5 effect-three.runtime.audio.get-context */
export const getAudioContext: Effect.Effect<SoundContext> = Effect.gen(function* getContext() {
  const shared = yield* Ref.get(SHARED_CONTEXT);
  if (Option.isSome(shared)) {
    return shared.value;
  }
  const opened = yield* openContext;
  yield* Ref.set(SHARED_CONTEXT, Option.some(opened));
  return opened;
});

export const setAudioContext = (context: SoundContext): Effect.Effect<void> =>
  Ref.set(SHARED_CONTEXT, Option.some(context));
