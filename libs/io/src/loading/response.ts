import { NO_ITEMS } from "@effect-three/numbers";
import { Effect, Option, Predicate, Schema, String as EffString } from "effect";

import { IoFormatError } from "#/types.ts";

/** @hime5 effect-three.io.loading.file-kinds */
export interface FileKinds {
  readonly text: string;
  readonly arraybuffer: ArrayBuffer;
  readonly blob: Blob;
  readonly document: Document;
  readonly json: unknown;
}

export interface ResponseReader<TFile> {
  readonly read: (bytes: Uint8Array<ArrayBuffer>, mimeType: string) => Effect.Effect<TFile, Error>;
  readonly holds: Predicate.Refinement<unknown, TFile>;
}

/** @hime5 effect-three.io.loading.charset */
const CHARSET = /charset="?(?<label>[^;"\s]*)"?/iu;

const charsetOf = (mimeType: string): string =>
  EffString.match(CHARSET)(mimeType).pipe(
    Option.flatMap(({ groups }) => Option.fromUndefinedOr(groups)),
    Option.flatMap(({ label }) => Option.fromUndefinedOr(label)),
    Option.filter((label) => label.length > NO_ITEMS),
    Option.getOrElse(() => "utf8"),
  );

const isMarkupKind = (mimeType: string): mimeType is DOMParserSupportedType =>
  ["text/html", "text/xml", "application/xml", "application/xhtml+xml", "image/svg+xml"].includes(
    mimeType,
  );

const markupKind = (mimeType: string): DOMParserSupportedType => {
  if (isMarkupKind(mimeType)) {
    return mimeType;
  }
  return "text/xml";
};

const decodeText = (
  bytes: Uint8Array<ArrayBuffer>,
  mimeType: string,
): Effect.Effect<string, Error> =>
  Effect.try({
    try: () => new TextDecoder(charsetOf(mimeType)).decode(bytes),
    catch: (cause) => IoFormatError.make({ format: mimeType, reason: String(cause) }),
  });

/** @hime5 effect-three.io.loading.json-file */
const JsonFileSchema = Schema.fromJsonString(Schema.Unknown);

/** @hime5 effect-three.io.loading.response-readers */
const RESPONSE_READERS: {
  readonly [TKind in keyof FileKinds]: ResponseReader<FileKinds[TKind]>;
} = {
  text: { read: decodeText, holds: Predicate.isString },
  arraybuffer: {
    read: (bytes) => Effect.succeed(bytes.buffer),
    holds: (file) => file instanceof ArrayBuffer,
  },
  blob: {
    read: (bytes) => Effect.sync(() => new Blob([bytes])),
    holds: (file) => file instanceof Blob,
  },
  document: {
    read: (bytes, mimeType) =>
      decodeText(bytes, "").pipe(
        Effect.map((text) => new DOMParser().parseFromString(text, markupKind(mimeType))),
      ),
    holds: (file) => file instanceof Document,
  },
  json: {
    read: (bytes) =>
      decodeText(bytes, "").pipe(Effect.flatMap(Schema.decodeEffect(JsonFileSchema))),
    holds: Predicate.isUnknown,
  },
};

export const responseReader = <TKind extends keyof FileKinds>(
  kind: TKind,
): ResponseReader<FileKinds[TKind]> => RESPONSE_READERS[kind];
