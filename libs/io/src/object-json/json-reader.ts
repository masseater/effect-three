import { Effect, Option, Record as EffRecord, Schema } from "effect";

import { IoFormatError } from "#/types.ts";

export type JsonReader<Made> = (source: unknown) => Effect.Effect<Made, IoFormatError>;

/** @hime5 effect-three.io.object-json.json-reader.named */
const NamedSchema = Schema.Struct({ type: Schema.String });

export const jsonIssue =
  (format: string) =>
  (issue: Readonly<{ message: string }>): IoFormatError =>
    IoFormatError.make({ format, reason: issue.message });

export const readerOf =
  (format: string) =>
  <Fields, Written, Made>(
    schema: Schema.Codec<Fields, Written>,
    make: (fields: Fields) => Made,
  ): JsonReader<Made> =>
  (source) =>
    Schema.decodeUnknownEffect(schema)(source).pipe(
      Effect.mapBoth({ onFailure: jsonIssue(format), onSuccess: make }),
    );

export const readByType =
  <Made>(format: string, readers: Readonly<Record<string, JsonReader<Made>>>): JsonReader<Made> =>
  (source) =>
    Schema.decodeUnknownEffect(NamedSchema)(source).pipe(
      Effect.mapError(jsonIssue(format)),
      Effect.flatMap(({ type }) =>
        Option.match(EffRecord.get(readers, type), {
          onNone: () =>
            Effect.fail(IoFormatError.make({ format, reason: `${type} is not a known type` })),
          onSome: (read) => read(source),
        }),
      ),
    );
