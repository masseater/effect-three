import { WHOLE } from "@effect-three/numbers";
import { Option, Predicate, Record as EffRecord } from "effect";

import type { CubeTextureHandle } from "#/types.ts";

import { environmentTexture } from "./material-environment.ts";
import type { EnvironmentMap, EnvironmentTexture } from "./material-environment.ts";

export type { DrawnOutputs } from "./drawn-outputs.ts";
export { createDrawnOutputs } from "./drawn-outputs.ts";
export { createClearing } from "./surface-opening.ts";
export { createRecordingShelf } from "./draw-recordings.ts";
export type { RecordingShelf } from "./draw-recordings.ts";
export { createDrawOrdering } from "./draw-ordering.ts";
export type { DrawOrdering } from "./draw-ordering.ts";
export type { Clearing } from "./surface-opening.ts";

/** @hime5 effect-three.renderer.environment-store.use */
export type EnvironmentUse = "light" | "mirror";

/** @hime5 effect-three.renderer.environment-store.converted */
interface ConvertedCube {
  readonly version: number;
  readonly cube: CubeTextureHandle;
}

/** @hime5 effect-three.renderer.environment-store.store */
export interface EnvironmentStore {
  readonly lookup: (map: EnvironmentMap, use: EnvironmentUse) => Option.Option<CubeTextureHandle>;
  readonly expire: (texture: EnvironmentTexture) => void;
  readonly keep: (map: EnvironmentMap, use: EnvironmentUse, cube: CubeTextureHandle) => void;
}

/** @hime5 effect-three.renderer.environment-store.prefiltered */
const PREFILTERED = new WeakSet<CubeTextureHandle>();

export const markPrefiltered = (cube: CubeTextureHandle): CubeTextureHandle => {
  PREFILTERED.add(cube);
  return cube;
};

const isCubeHandle = (texture: EnvironmentTexture): texture is CubeTextureHandle =>
  texture.kind === "cube" && "faces" in texture;

export const isPrefiltered = (texture: EnvironmentTexture): boolean =>
  isCubeHandle(texture) && PREFILTERED.has(texture);

const versionOf = (texture: EnvironmentTexture): number => {
  if ("version" in texture && Predicate.isNumber(texture.version)) {
    return texture.version;
  }
  return -WHOLE;
};

const isReady = (texture: CubeTextureHandle, use: EnvironmentUse): boolean =>
  use === "mirror" || PREFILTERED.has(texture);

export const createEnvironmentStore = (): EnvironmentStore => {
  const kept: Readonly<Record<EnvironmentUse, WeakMap<EnvironmentTexture, ConvertedCube>>> = {
    light: new WeakMap(),
    mirror: new WeakMap(),
  };
  return {
    lookup: (map, use): Option.Option<CubeTextureHandle> => {
      const texture = environmentTexture(map);
      if (isCubeHandle(texture) && isReady(texture, use)) {
        return Option.some(texture);
      }
      return Option.fromUndefinedOr(kept[use].get(texture)).pipe(
        Option.filter(({ version }) => version === versionOf(texture)),
        Option.map(({ cube }) => cube),
      );
    },
    expire: (texture): void => {
      for (const cubes of EffRecord.values(kept)) {
        const stale = cubes.get(texture);
        if (Predicate.isNotUndefined(stale)) {
          cubes.set(texture, { ...stale, version: Number.NaN });
        }
      }
    },
    keep: (map, use, cube): void => {
      const texture = environmentTexture(map);
      const stale = kept[use].get(texture);
      if (Predicate.isNotUndefined(stale)) {
        stale.cube.dispose();
      }
      kept[use].set(texture, { version: versionOf(texture), cube });
    },
  };
};
