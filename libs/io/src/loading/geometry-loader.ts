import { parseGeometryJson } from "@effect-three/spatial/geometry";
import { Effect, Schema } from "effect";

import type { LoaderOf } from "./contract.ts";
import type { LoadingManager } from "./manager.ts";
import { createParsedLoader } from "./parsed-loader.ts";

type LoadedGeometry = Effect.Success<ReturnType<typeof parseGeometryJson>>;

/** @hime5 effect-three.io.loading.geometry-text */
const GeometryTextSchema = Schema.fromJsonString(Schema.Unknown);

const parseGeometryText = (text: string): Effect.Effect<LoadedGeometry, Error> =>
  Schema.decodeEffect(GeometryTextSchema)(text).pipe(Effect.flatMap(parseGeometryJson));

export const createBufferGeometryLoader = (
  manager?: LoadingManager,
): LoaderOf<string, LoadedGeometry> =>
  createParsedLoader("the geometry could not be parsed", parseGeometryText, manager);
