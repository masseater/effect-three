import { Option } from "effect";

import type { DrawRecord, DrawRecordings } from "#/renderer/scene-input/index.ts";

/** @hime5 effect-three.renderer.draw-recordings.shelf */
export interface RecordingShelf {
  readonly of: (surface: Option.Option<object>, view: object) => DrawRecordings;
}

/** @hime5 effect-three.renderer.draw-recordings.records-of-view */
type RecordsOfView = WeakMap<object, DrawRecord>;

export const createRecordingShelf = (): RecordingShelf => {
  const screen = {};
  const surfaces = new WeakMap<object, WeakMap<object, RecordsOfView>>();
  return {
    of: (surface, view): DrawRecordings => {
      const key = Option.getOrElse(surface, () => screen);
      const views = surfaces.getOrInsertComputed(key, () => new WeakMap<object, RecordsOfView>());
      const records = views.getOrInsertComputed(view, () => new WeakMap<object, DrawRecord>());
      return {
        recall: (bundle): Option.Option<DrawRecord> => Option.fromUndefinedOr(records.get(bundle)),
        keep: (bundle, record): void => {
          records.set(bundle, record);
        },
      };
    },
  };
};
