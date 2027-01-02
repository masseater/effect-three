import { Schema } from "effect";

const taggedError = Schema.TaggedError;

export class LoadError extends taggedError<LoadError, { readonly brand: unique symbol }>()(
  "LoadError",
  { url: Schema.String, reason: Schema.String, cause: Schema.Defect() },
) {}
