import { FLIPPED, NOTHING, WHOLE, X_OFFSET } from "@effect-three/numbers";
import {
  Array as EffArray,
  Effect,
  Option,
  Predicate,
  Record as EffRecord,
  Schema,
  String as Str,
  pipe,
} from "effect";

import { animationClip } from "./clips.ts";
import type {
  AnimationBlendMode,
  AnimationClipDescriptor,
  InterpolationMode,
  KeyframeTrackDescriptor,
  KeyframeTrackKind,
} from "./contract.ts";
import { scaleTrack } from "./track-edits.ts";
import { booleanKeyframeTrack, hasTangents, keyframeTrack, stringKeyframeTrack } from "./tracks.ts";

const taggedError = Schema.TaggedError;

export class AnimationFormatError extends taggedError<
  AnimationFormatError,
  { readonly brand: unique symbol }
>()("AnimationFormatError", { reason: Schema.String }) {}

/** @hime5 effect-three.runtime.clip-json.interpolation-codes */
const INTERPOLATION_CODES: Readonly<Record<Exclude<InterpolationMode, "cubic-spline">, number>> = {
  discrete: 2300,
  linear: 2301,
  smooth: 2302,
  bezier: 2303,
};

/** @hime5 effect-three.runtime.clip-json.blend-codes */
const BLEND_CODES = { normal: 2500, additive: 2501 } as const satisfies Readonly<
  Record<AnimationBlendMode, number>
>;

/** @hime5 effect-three.runtime.clip-json.kind-names */
const KIND_NAMES: Readonly<Record<KeyframeTrackKind, readonly [string, ...string[]]>> = {
  number: ["number", "scalar", "double", "float", "integer"],
  vector: ["vector", "vector2", "vector3", "vector4"],
  quaternion: ["quaternion"],
  color: ["color"],
  boolean: ["bool", "boolean"],
  string: ["string"],
};

/** @hime5 effect-three.runtime.clip-json.value-schema */
const KeyValueSchema = Schema.Union([Schema.Finite, Schema.Boolean, Schema.String]);

/** @hime5 effect-three.runtime.clip-json.numbers-schema */
const NumbersSchema = Schema.Array(Schema.Finite);

/** @hime5 effect-three.runtime.clip-json.values-schema */
const KeyValuesSchema = Schema.Array(KeyValueSchema);

/** @hime5 effect-three.runtime.clip-json.key-schema */
const KeySchema = Schema.Struct({
  time: Schema.Finite,
  value: Schema.Union([KeyValueSchema, KeyValuesSchema]).pipe(Schema.optional),
});

/** @hime5 effect-three.runtime.clip-json.tangents-schema */
const TangentsSchema = Schema.Struct({
  inTangents: NumbersSchema.pipe(Schema.optional),
  outTangents: NumbersSchema.pipe(Schema.optional),
});

/** @hime5 effect-three.runtime.clip-json.track-schema */
const TrackJsonSchema = Schema.Struct({
  name: Schema.String,
  type: Schema.String,
  times: NumbersSchema.pipe(Schema.optional),
  values: KeyValuesSchema.pipe(Schema.optional),
  keys: Schema.Array(KeySchema).pipe(Schema.optional),
  interpolation: Schema.optional(Schema.Finite),
  settings: TangentsSchema.pipe(Schema.optional),
});

/** @hime5 effect-three.runtime.clip-json.user-data-schema */
const UserDataSchema = Schema.Record(Schema.String, Schema.Unknown).pipe(Schema.fromJsonString);

/** @hime5 effect-three.runtime.clip-json.clip-schema */
const ClipJsonSchema = Schema.Struct({
  name: Schema.optional(Schema.String),
  duration: Schema.optional(Schema.Finite),
  fps: Schema.optional(Schema.Finite),
  uuid: Schema.optional(Schema.String),
  blendMode: Schema.optional(Schema.Finite),
  userData: UserDataSchema.pipe(Schema.optional),
  tracks: Schema.Array(TrackJsonSchema),
});

type TrackJson = typeof TrackJsonSchema.Type;

type ClipJson = typeof ClipJsonSchema.Type;

type KeyValue = typeof KeyValueSchema.Type;

const decodeClipJson = Schema.decodeUnknownEffect(ClipJsonSchema);

const encodeClipJson = Schema.encodeEffect(ClipJsonSchema);

const kindOf = (typeName: string): Option.Option<KeyframeTrackKind> =>
  EffArray.findFirst(EffRecord.keys(KIND_NAMES), (kind) =>
    EffArray.contains(KIND_NAMES[kind], Str.toLowerCase(typeName)),
  );

const interpolationOf = (code: Option.Option<number>): InterpolationMode =>
  EffArray.findFirst(EffRecord.toEntries(INTERPOLATION_CODES), ([, known]) =>
    Option.contains(code, known),
  ).pipe(
    Option.map(([mode]) => mode),
    Option.getOrElse((): InterpolationMode => "linear"),
  );

const flattenKeys = (
  json: TrackJson,
): Readonly<{ times: readonly number[]; values: readonly KeyValue[] }> => {
  const { times, values, keys } = json;
  if (Predicate.isNotUndefined(times)) {
    return { times, values: values ?? [] };
  }
  const present = EffArray.getSomes(
    EffArray.map(({ time, value }: typeof KeySchema.Type) =>
      Option.fromUndefinedOr(value).pipe(
        Option.map((found) => ({ time, parts: EffArray.ensure(found) })),
      ),
    )(keys ?? []),
  );
  return {
    times: EffArray.map(({ time }: Readonly<{ time: number }>) => time)(present),
    values: EffArray.flatMap(({ parts }: Readonly<{ parts: readonly KeyValue[] }>) => parts)(
      present,
    ),
  };
};

const buildTrack = (kind: KeyframeTrackKind, json: TrackJson): KeyframeTrackDescriptor => {
  const { times, values } = flattenKeys(json);
  const { inTangents = [], outTangents = [] } = json.settings ?? {};
  if (kind === "string") {
    return stringKeyframeTrack(json.name, times, EffArray.map(String)(values));
  }
  if (kind === "boolean") {
    return booleanKeyframeTrack(json.name, times, EffArray.map(Boolean)(values));
  }
  return keyframeTrack(kind, json.name, {
    times,
    values: EffArray.map(Number)(values),
    interpolation: interpolationOf(Option.fromUndefinedOr(json.interpolation)),
    inTangents,
    outTangents,
  });
};

const parseTrack = (
  json: TrackJson,
): Effect.Effect<KeyframeTrackDescriptor, AnimationFormatError> =>
  Option.match(kindOf(json.type), {
    onNone: () =>
      Effect.fail(AnimationFormatError.make({ reason: `unsupported track type: ${json.type}` })),
    onSome: (kind) => Effect.succeed(buildTrack(kind, json)),
  });

const blendModeOf = (code: Option.Option<number>): AnimationBlendMode => {
  if (Option.contains(code, BLEND_CODES.additive)) {
    return "additive";
  }
  return "normal";
};

const frameTimeOf = (fps = WHOLE): number => {
  if (fps === NOTHING) {
    return WHOLE;
  }
  return WHOLE / fps;
};

export const parseClipJson = Effect.fn(function* parseClipJson(json: unknown) {
  const clip: ClipJson = yield* decodeClipJson(json).pipe(
    Effect.mapError((issue) => AnimationFormatError.make({ reason: issue.message })),
  );
  const tracks = yield* Effect.forEach(clip.tracks, parseTrack, { concurrency: 1 });
  const frameTime = frameTimeOf(clip.fps);
  return animationClip(
    clip.name ?? "",
    EffArray.map((track: KeyframeTrackDescriptor) => scaleTrack(track, frameTime))(tracks),
    {
      duration: clip.duration ?? FLIPPED,
      blendMode: blendModeOf(Option.fromUndefinedOr(clip.blendMode)),
      uuid: clip.uuid ?? "",
      userData: clip.userData ?? {},
    },
  );
});

const trackValues = (track: KeyframeTrackDescriptor): readonly KeyValue[] => {
  if (track.kind === "string") {
    return track.stringValues;
  }
  if (track.kind === "boolean") {
    return EffArray.map(Boolean)(track.values);
  }
  return track.values;
};

const interpolationJson = (track: KeyframeTrackDescriptor): Pick<TrackJson, "interpolation"> =>
  pipe(
    EffRecord.toEntries(INTERPOLATION_CODES),
    EffArray.findFirst(
      ([mode]) =>
        mode === track.interpolation &&
        mode !== "linear" &&
        track.kind !== "boolean" &&
        track.kind !== "string",
    ),
    Option.match({
      onNone: () => ({}),
      onSome: ([, interpolation]) => ({ interpolation }),
    }),
  );

const tangentsJson = (track: KeyframeTrackDescriptor): Pick<TrackJson, "settings"> => {
  if (hasTangents(track)) {
    return { settings: { inTangents: track.inTangents, outTangents: track.outTangents } };
  }
  return {};
};

const trackToJson = (track: KeyframeTrackDescriptor): TrackJson => ({
  name: track.name,
  times: track.times,
  values: trackValues(track),
  ...interpolationJson(track),
  ...tangentsJson(track),
  type: KIND_NAMES[track.kind][X_OFFSET],
});

export const clipToJson = (
  clip: AnimationClipDescriptor,
): Effect.Effect<typeof ClipJsonSchema.Encoded, AnimationFormatError> =>
  encodeClipJson({
    name: clip.name,
    duration: clip.duration,
    tracks: EffArray.map(trackToJson)(clip.tracks),
    uuid: clip.uuid,
    blendMode: BLEND_CODES[clip.blendMode],
    userData: clip.userData,
  }).pipe(Effect.mapError((issue) => AnimationFormatError.make({ reason: issue.message })));
