import { Effect, Schema } from "effect";

import { materialFromJson } from "#/scene-json/index.ts";

import type { LoaderOf } from "./contract.ts";
import type { LoadingManager } from "./manager.ts";
import { createParsedLoader } from "./parsed-loader.ts";

type LoadedMaterial = Effect.Success<ReturnType<typeof materialFromJson>>;

type KnownTextures = NonNullable<Parameters<typeof materialFromJson>[1]>;

/** @hime5 effect-three.io.loading.material-text */
const MaterialTextSchema = Schema.fromJsonString(Schema.Unknown);

export const createMaterialLoader = (
  textures: KnownTextures = {},
  manager?: LoadingManager,
): LoaderOf<string, LoadedMaterial> =>
  createParsedLoader(
    "the material could not be parsed",
    (text) =>
      Schema.decodeEffect(MaterialTextSchema)(text).pipe(
        Effect.flatMap((json) => materialFromJson(json, textures)),
      ),
    manager,
  );
