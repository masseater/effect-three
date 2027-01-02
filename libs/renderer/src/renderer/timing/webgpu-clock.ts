import { NOTHING, NO_ITEMS } from "@effect-three/numbers";
import { Array as EffArray, Effect, Option, Order, pipe } from "effect";

import { NANOS_PER_MILLI } from "./gpu-clock.ts";
import type { GpuClock, GpuSpan } from "./gpu-clock.ts";
import { makeQueryPage } from "./query-page.ts";
import type { PassTimes, QueryPage } from "./query-page.ts";

/** @hime5 effect-three.renderer.timing.pass-reading */
type PassReading = Effect.Effect<Option.Option<PassTimes>>;

/** @hime5 effect-three.renderer.timing.webgpu-clock */
export interface WebGpuClock extends GpuClock {
  readonly nextPass: () => Option.Option<GPURenderPassTimestampWrites>;
}

/** @hime5 effect-three.renderer.timing.no-time */
const UNTIMED: GpuSpan = { start: Option.none(), end: Option.none(), delta: NOTHING };

const spanOf = (times: readonly PassTimes[]): GpuSpan => {
  if (!EffArray.isReadonlyArrayNonEmpty(times)) {
    return UNTIMED;
  }
  const start =
    pipe(
      times,
      EffArray.map(({ begin }) => begin),
      EffArray.min(Order.Number),
    ) / NANOS_PER_MILLI;
  const end =
    pipe(
      times,
      EffArray.map(({ finish }) => finish),
      EffArray.max(Order.Number),
    ) / NANOS_PER_MILLI;
  return { start: Option.some(start), end: Option.some(end), delta: end - start };
};

const readPasses = (passes: readonly PassReading[]): Effect.Effect<Option.Option<GpuSpan>> =>
  Effect.all(passes, { concurrency: 1 }).pipe(
    Effect.map((times) => Option.all(times).pipe(Option.map(spanOf))),
  );

export const makeWebGpuClock = (device: GPUDevice): WebGpuClock => {
  const open = new Set<PassReading[]>();
  let page: Option.Option<QueryPage> = Option.none();
  const openPage = (): QueryPage => {
    const chosen = page.pipe(
      Option.filter((held) => held.isOpen()),
      Option.getOrElse(() => makeQueryPage(device)),
    );
    page = Option.some(chosen);
    return chosen;
  };
  return {
    isRunning: () => open.size > NO_ITEMS,
    nextPass: (): Option.Option<GPURenderPassTimestampWrites> => {
      if (open.size === NO_ITEMS) {
        return Option.none();
      }
      const chosen = openPage();
      const writes = chosen.takePass();
      for (const passes of open) {
        passes.push(chosen.timesAt(writes.beginningOfPassWriteIndex));
      }
      return Option.some(writes);
    },
    open: (): ReturnType<GpuClock["open"]> => {
      const passes: PassReading[] = [];
      open.add(passes);
      return (): ReturnType<ReturnType<GpuClock["open"]>> => {
        open.delete(passes);
        return readPasses(passes);
      };
    },
  };
};
