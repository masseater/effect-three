import { NOTHING } from "@effect-three/numbers";
import { Array as EffArray, Option, pipe } from "effect";

import type {
  DrawRecord,
  MutableNodeProbe,
  MutableVisitContext,
  SceneDrawItem,
} from "#/renderer/scene-input/index.ts";

import { asNumberOr } from "./visit-group.ts";

export { asNumberOr, enterGroup, isOnLayers } from "./visit-group.ts";

/** @hime5 effect-three.renderer.recorded-draws.source */
export interface DrawSource {
  readonly node: MutableNodeProbe;
  readonly ctx: MutableVisitContext;
}

/** @hime5 effect-three.renderer.recorded-draws.recorder */
interface DrawRecorder {
  readonly sources: (bundle: DrawSource) => readonly DrawSource[];
  readonly draw: (source: DrawSource) => readonly SceneDrawItem[];
}

const inBundle =
  (bundle: object) =>
  (item: SceneDrawItem): SceneDrawItem => ({ ...item, bundle });

const record = ({ node: bundle, ctx }: DrawSource, { sources, draw }: DrawRecorder): DrawRecord => {
  const held = sources({ node: bundle, ctx: { ...ctx, frustum: Option.none() } });
  const reread = (): readonly SceneDrawItem[] =>
    pipe(held, EffArray.flatMap(draw), EffArray.map(inBundle(bundle)));
  return { version: asNumberOr(bundle.version, NOTHING), draws: reread(), reread };
};

export const recordedDraws =
  (recorder: DrawRecorder) =>
  ({ node, ctx }: DrawSource): Option.Option<readonly SceneDrawItem[]> => {
    if (node.isBundleGroup !== true) {
      return Option.none();
    }
    const reuse = ({
      recall,
      keep,
    }: Option.Option.Value<typeof ctx.recordings>): readonly SceneDrawItem[] => {
      const known = recall(node).pipe(Option.filter(({ version }) => version === node.version));
      if (Option.isNone(known)) {
        const fresh = record({ node, ctx }, recorder);
        keep(node, fresh);
        return fresh.draws;
      }
      if (node.isStatic === true) {
        return known.value.draws;
      }
      return known.value.reread();
    };
    return ctx.recordings.pipe(Option.map(reuse));
  };
