import { NO_ITEMS } from "@effect-three/numbers";
import { Array as EffArray, Option } from "effect";

import type { FrameCopyTexture } from "./scene-input/index.ts";

/** @hime5 effect-three.renderer.viewport-textures.kind */
export type ViewportTextureKind = "color" | "depth" | "back" | "front";

const mippedKindOf = (raw: unknown): Option.Option<ViewportTextureKind> => {
  if (raw === "tsl_viewport_back_texture") {
    return Option.some("back");
  }
  if (raw === "tsl_viewport_front_texture") {
    return Option.some("front");
  }
  return Option.none();
};

export const viewportKindOf = (raw: unknown): Option.Option<ViewportTextureKind> => {
  if (raw === "tsl_viewport_texture") {
    return Option.some("color");
  }
  if (raw === "tsl_viewport_depth_texture") {
    return Option.some("depth");
  }
  return mippedKindOf(raw);
};

export const frameCopyKind = ({
  kind,
}: FrameCopyTexture): Extract<ViewportTextureKind, "color" | "depth"> => {
  if (kind === "depth") {
    return "depth";
  }
  return "color";
};

/** @hime5 effect-three.renderer.viewport-textures.live */
const LIVE_KINDS: readonly ViewportTextureKind[] = ["color", "depth"];

export const isMippedKind = (kind: ViewportTextureKind): boolean =>
  kind === "back" || kind === "front";

const neededKinds = (
  userTextures: readonly Readonly<{ name: string }>[],
): ReadonlySet<ViewportTextureKind> => {
  const kinds = new Set<ViewportTextureKind>();
  for (const { name } of userTextures) {
    const kind = viewportKindOf(name);
    if (Option.isSome(kind)) {
      kinds.add(kind.value);
    }
  }
  return kinds;
};

export const readsViewport = (userTextures: readonly Readonly<{ name: string }>[]): boolean =>
  neededKinds(userTextures).size > NO_ITEMS;

export class ViewportSnapshots {
  readonly #taken = new Set<ViewportTextureKind>();

  #fresh(kinds: Iterable<ViewportTextureKind>): readonly ViewportTextureKind[] {
    const fresh: ViewportTextureKind[] = [];
    for (const kind of kinds) {
      if (!this.#taken.has(kind)) {
        fresh.push(kind);
      }
    }
    return fresh;
  }

  public stale(): readonly ViewportTextureKind[] {
    return this.#fresh(LIVE_KINDS);
  }

  public missing(
    userTextures: readonly Readonly<{ name: string }>[],
  ): readonly ViewportTextureKind[] {
    const wanted = this.#fresh(neededKinds(userTextures));
    const stale = this.stale();
    if (EffArray.intersection(wanted, stale).length === NO_ITEMS) {
      return wanted;
    }
    return EffArray.union(wanted, stale);
  }

  public take(kinds: readonly ViewportTextureKind[]): void {
    for (const kind of kinds) {
      this.#taken.add(kind);
    }
  }

  public markDrawn(depthWrite: boolean): void {
    this.#taken.delete("color");
    if (depthWrite) {
      this.#taken.delete("depth");
    }
  }
}
