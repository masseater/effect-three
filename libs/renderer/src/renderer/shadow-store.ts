import { createShadowMap } from "@effect-three/shading/lights";
import { Option, Predicate } from "effect";

import type { RenderTargetHandle } from "#/types.ts";

import { createRenderTarget } from "./targets.ts";

type ShadowMap = ReturnType<typeof createShadowMap>;

/** @hime5 effect-three.renderer.shadow-store.target */
export interface ShadowTarget {
  readonly renderTarget: RenderTargetHandle;
  readonly isFresh: boolean;
}

/** @hime5 effect-three.renderer.shadow-store.api */
export interface ShadowTargetStore {
  readonly mapForSlot: (slot: number, lightId: string) => ShadowMap;
  readonly targetFor: (map: ShadowMap) => ShadowTarget;
  readonly releaseDisposed: () => void;
}

const matchesTarget = (target: RenderTargetHandle, map: ShadowMap): boolean => {
  const { depthTexture } = map;
  return (
    !target.disposed &&
    target.width === depthTexture.width &&
    target.height === depthTexture.height &&
    Option.exists(
      target.depthTexture,
      (desc) => desc.format === depthTexture.format && desc.magFilter === depthTexture.magFilter,
    )
  );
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
    mapForSlot: (slot, lightId): ShadowMap =>
      slots.getOrInsertComputed(`${String(slot)}:${lightId}`, () => createShadowMap(lightId)),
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
