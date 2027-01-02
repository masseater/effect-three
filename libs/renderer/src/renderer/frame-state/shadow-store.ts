import { createShadowMap } from "@effect-three/shading/lights";
import { Option, Predicate } from "effect";

import { createRenderTarget } from "#/renderer/targets/index.ts";
import type { LightDescriptor, RenderTargetHandle } from "#/types.ts";

type ShadowMap = ReturnType<typeof createShadowMap>;

/** @hime5 effect-three.renderer.shadow-store.target */
export interface ShadowTarget {
  readonly renderTarget: RenderTargetHandle;
  readonly isFresh: boolean;
}

/** @hime5 effect-three.renderer.shadow-store.api */
export interface ShadowTargetStore {
  readonly mapForSlot: (slot: number, light: LightDescriptor) => ShadowMap;
  readonly targetFor: (map: ShadowMap) => ShadowTarget;
  readonly releaseDisposed: () => void;
}

/** @hime5 effect-three.renderer.shadow-store.depth-descriptor */
type DepthDescriptor = Option.Option.Value<RenderTargetHandle["depthTexture"]>;

const isSampledAlike = (
  { format, magFilter, compareFunction }: DepthDescriptor,
  depthTexture: ShadowMap["depthTexture"],
): boolean =>
  format === depthTexture.format &&
  magFilter === depthTexture.magFilter &&
  Option.getOrUndefined(compareFunction) === depthTexture.compareFunction;

const matchesTarget = (target: RenderTargetHandle, map: ShadowMap): boolean => {
  const { depthTexture } = map;
  return (
    !target.disposed &&
    target.width === depthTexture.width &&
    target.height === depthTexture.height &&
    Option.exists(target.depthTexture, (made) => isSampledAlike(made, depthTexture))
  );
};

const shapeFor = (kind: LightDescriptor["kind"]): ShadowMap["shape"] => {
  if (kind === "point") {
    return "cube";
  }
  return "flat";
};

const createDepthTarget = ({ depthTexture }: ShadowMap): RenderTargetHandle =>
  createRenderTarget({
    id: `${depthTexture.id}-target`,
    width: depthTexture.width,
    height: depthTexture.height,
    colorCount: 0,
    hasDepth: true,
    depthTexture,
  });

export const createShadowTargetStore = (): ShadowTargetStore => {
  const slots = new Map<string, ShadowMap>();
  const targets = new Map<ShadowMap, RenderTargetHandle>();
  return {
    mapForSlot: (slot, { id, kind }): ShadowMap => {
      const shape = shapeFor(kind);
      return slots.getOrInsertComputed(`${String(slot)}:${shape}:${id}`, () =>
        createShadowMap(id, shape),
      );
    },
    targetFor: (map): ShadowTarget => {
      const existing = targets.get(map);
      if (Predicate.isNotUndefined(existing)) {
        if (matchesTarget(existing, map)) {
          return { renderTarget: existing, isFresh: false };
        }
        existing.dispose();
      }
      const renderTarget = createDepthTarget(map);
      targets.set(map, renderTarget);
      return { renderTarget, isFresh: true };
    },
    releaseDisposed: (): void => {
      for (const [map, target] of targets) {
        if (map.depthTexture.disposed) {
          target.dispose();
          targets.delete(map);
        }
      }
    },
  };
};
