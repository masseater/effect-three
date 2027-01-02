import { STEP, VEC3_SIZE } from "@effect-three/numbers";
import { lineBasicMaterial, pointsMaterial } from "@effect-three/shading/materials";
import { createFloat32BufferAttribute } from "@effect-three/spatial/geometry";
import { createLine, createPoints, objectClass } from "@effect-three/spatial/scene";
import { Array as EffArray, Option } from "effect";

import { evaluateKeyframeTrackAt } from "#/animation/index.ts";
import type { animationClip } from "#/animation/index.ts";

import { tintOf } from "./parts.ts";
import type { HelperColor, HelperGeometry, LineHandle, NodeHandle } from "./parts.ts";

type WatchedClip = ReturnType<typeof animationClip>;

type PathTrack = WatchedClip["tracks"][number];

type MarkerHandle = ReturnType<typeof createPoints>;

/** @hime5 effect-three.helpers.animation-path.options */
interface PathOptions {
  readonly color?: HelperColor;
  readonly markerColor?: HelperColor;
  readonly divisions?: number;
  readonly hasMarkers?: boolean;
  readonly markerSize?: number;
}

/** @hime5 effect-three.helpers.animation-path.handle */
interface AnimationPathHelper extends NodeHandle {
  readonly object: NodeHandle;
  readonly line: Option.Option<LineHandle>;
  readonly points: Option.Option<MarkerHandle>;
  readonly setColor: (color: HelperColor) => void;
  readonly setMarkerColor: (color: HelperColor) => void;
}

const pathTrackOf = (clip: WatchedClip, { uuid }: Readonly<NodeHandle>): Option.Option<PathTrack> =>
  EffArray.findFirst(
    clip.tracks,
    ({ name, valueSize }) => name === `${uuid}.position` && valueSize === VEC3_SIZE,
  );

const placeRows = (rows: readonly number[], geometry: HelperGeometry): void => {
  geometry.setAttribute(
    "position",
    createFloat32BufferAttribute(Float32Array.from(rows), VEC3_SIZE),
  );
  geometry.computeBoundingSphere();
};

const sampledRows = (track: PathTrack, duration: number, divisions: number): readonly number[] =>
  EffArray.makeBy(divisions + STEP, (step) =>
    evaluateKeyframeTrackAt(track, (step / divisions) * duration),
  ).flat();

class AnimationPathHelperImpl extends objectClass() implements AnimationPathHelper {
  public readonly object: NodeHandle;
  public readonly line: Option.Option<LineHandle>;
  public readonly points: Option.Option<MarkerHandle>;
  readonly #markerSize: number;

  public constructor(
    track: Option.Option<PathTrack>,
    watched: Readonly<{ clip: WatchedClip; object: NodeHandle }>,
    options: Required<PathOptions>,
  ) {
    super("object", { matrixAutoUpdate: Option.isNone(track) });
    this.object = watched.object;
    this.#markerSize = options.markerSize;
    this.line = track.pipe(
      Option.map((path) => {
        const line = createLine();
        placeRows(sampledRows(path, watched.clip.duration, options.divisions), line.geometry);
        return line;
      }),
    );
    this.points = track.pipe(
      Option.filter(() => options.hasMarkers),
      Option.map(({ values }) => {
        const points = createPoints();
        placeRows(values, points.geometry);
        return points;
      }),
    );
    this.add(...Option.toArray(this.line), ...Option.toArray(this.points));
    this.setColor(options.color);
    this.setMarkerColor(options.markerColor);
  }

  public setColor(color: HelperColor): void {
    if (Option.isSome(this.line)) {
      this.line.value.material = lineBasicMaterial({ color: tintOf(color), toneMapped: false });
    }
  }

  public setMarkerColor(color: HelperColor): void {
    if (Option.isSome(this.points)) {
      this.points.value.material = pointsMaterial({
        color: tintOf(color),
        size: this.#markerSize,
        sizeAttenuation: false,
        toneMapped: false,
      });
    }
  }

  public override updateMatrixWorld(force = false): void {
    this.matrix.identity();
    const parent = this.object.getParent();
    if (Option.isSome(parent)) {
      parent.value.updateWorldMatrix(true, false);
      this.matrix.copy(parent.value.matrixWorld);
    }
    this.matrixWorld.copy(this.matrix);
    for (const child of this.children) {
      child.updateMatrixWorld(force);
    }
  }

  public override dispose(): void {
    super.dispose();
    for (const { geometry } of [...Option.toArray(this.line), ...Option.toArray(this.points)]) {
      geometry.dispose();
    }
  }
}

export const createAnimationPathHelper = (
  clip: WatchedClip,
  object: NodeHandle,
  options: PathOptions = {},
): AnimationPathHelper =>
  new AnimationPathHelperImpl(
    pathTrackOf(clip, object),
    { clip, object },
    {
      color: "#00ff00",
      markerColor: "#ff0000",
      divisions: 100,
      hasMarkers: true,
      markerSize: 5,
      ...options,
    },
  );
