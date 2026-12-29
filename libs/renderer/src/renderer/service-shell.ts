import { ONE, ZERO } from "@effect-three/core/numbers";
import { Effect, Ref } from "effect";
import type { Fiber } from "effect";

import type { BackendKind, RenderBundleDescriptor, RenderStats, ToneMappingKind } from "#/types.ts";

import { countBundleTriangles } from "./commands.ts";
import type {
  ComputeDispatchInput,
  GpuRendererService,
  PixelReadRegion,
  SceneRenderInput,
} from "./scene-types.ts";
import { countBundleInstances } from "./scene-utils.ts";
import { applyToneMapping } from "./tone-mapping.ts";

/** @hime5 effect-three.renderer.service-shell.frame-counts */
interface FrameDrawCounts {
  readonly drawCalls: number;
  readonly triangles: number;
}

/** @hime5 effect-three.renderer.service-shell.ops */
interface BackendOps {
  readonly backend: BackendKind;
  readonly toneMapping: ToneMappingKind;
  readonly toneMappingExposure: number;
  readonly renderScene: (input: SceneRenderInput) => Effect.Effect<FrameDrawCounts>;
  readonly readPixels: (region?: PixelReadRegion) => Effect.Effect<Uint8Array>;
  readonly dispatchCompute: (input: ComputeDispatchInput) => Effect.Effect<void>;
  readonly compileAsync: (shaderSource: string) => Effect.Effect<Fiber.Fiber<number>>;
}

export const noopDispatchCompute = (_input: ComputeDispatchInput): Effect.Effect<void> =>
  Effect.void;

export const makeBackendService = (ops: BackendOps): Effect.Effect<GpuRendererService> =>
  Effect.gen(function* initShell() {
    const statsRef = yield* Ref.make<RenderStats>({
      frame: ZERO,
      drawCalls: ZERO,
      triangles: ZERO,
      instances: ZERO,
      backend: ops.backend,
    });
    return {
      backend: ops.backend,
      renderBundle: (bundle: RenderBundleDescriptor): Effect.Effect<RenderStats> =>
        Ref.updateAndGet(statsRef, (prev) => ({
          frame: prev.frame + ONE,
          drawCalls: bundle.commands.length,
          triangles: countBundleTriangles(bundle),
          instances: countBundleInstances(bundle),
          backend: ops.backend,
        })),
      renderScene: (input: SceneRenderInput): Effect.Effect<RenderStats> =>
        ops.renderScene(input).pipe(
          Effect.flatMap((res) =>
            Ref.updateAndGet(statsRef, (prev) => ({
              frame: prev.frame + ONE,
              drawCalls: res.drawCalls,
              triangles: res.triangles,
              instances: res.drawCalls,
              backend: ops.backend,
            })),
          ),
        ),
      readPixels: ops.readPixels,
      dispatchCompute: ops.dispatchCompute,
      compileAsync: ops.compileAsync,
      toneMapPixel: (
        red: number,
        green: number,
        blue: number,
      ): readonly [number, number, number] => {
        const mapped = applyToneMapping(
          ops.toneMapping,
          { red, green, blue },
          ops.toneMappingExposure,
        );
        return [mapped.red, mapped.green, mapped.blue];
      },
      getStats: Ref.get(statsRef),
    };
  });
