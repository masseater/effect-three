import { NOTHING, STEP } from "@effect-three/numbers";
import { Option, String as Str, pipe } from "effect";

/** @hime5 effect-three.runtime.track-path.pattern */
const TRACK_PATTERN =
  /^(?:[^[\].:/]+[/:])*(?<node>[^[\]:/]+)?(?:\.(?<part>[^[\].:/]+)(?:\[(?<partIndex>.+)\])?)?\.(?<property>[^[\].:/]+)(?:\[(?<index>.+)\])?$/u;

/** @hime5 effect-three.runtime.track-path.reserved */
const RESERVED = /[[\].:/]/gu;

/** @hime5 effect-three.runtime.track-path.spaces */
const SPACES = /\s/gu;

/** @hime5 effect-three.runtime.track-path.sub-objects */
const SUB_OBJECTS: ReadonlySet<string> = new Set(["material", "materials", "bones", "map"]);

/** @hime5 effect-three.runtime.track-path.parsed */
export interface TrackPath {
  readonly node: string;
  readonly part: string;
  readonly partIndex: string;
  readonly property: string;
  readonly index: string;
}

export const sanitizeNodeName = (name: string): string =>
  pipe(name, Str.replaceAll(SPACES, "_"), Str.replaceAll(RESERVED, ""));

const splitSubObject = (path: TrackPath): TrackPath => {
  const { node } = path;
  return pipe(
    node,
    Str.lastIndexOf("."),
    Option.map((dot) => ({
      node: Str.slice(NOTHING, dot)(node),
      part: Str.slice(dot + STEP)(node),
    })),
    Option.filter(({ part }) => SUB_OBJECTS.has(part)),
    Option.match({ onNone: () => path, onSome: (split) => ({ ...path, ...split }) }),
  );
};

export const parseTrackPath = (trackName: string): Option.Option<TrackPath> =>
  Str.match(TRACK_PATTERN)(trackName).pipe(
    Option.flatMap(({ groups }) => Option.fromUndefinedOr(groups)),
    Option.map((groups) =>
      splitSubObject({
        node: groups["node"] ?? "",
        part: groups["part"] ?? "",
        partIndex: groups["partIndex"] ?? "",
        property: groups["property"] ?? "",
        index: groups["index"] ?? "",
      }),
    ),
  );
