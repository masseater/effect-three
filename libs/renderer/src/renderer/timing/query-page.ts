import { NOTHING, PAIR_SIZE, STEP } from "@effect-three/numbers";
import { Effect, Option } from "effect";

import { combineFlags } from "#/renderer/flag-bits.ts";

/** @hime5 effect-three.renderer.timing.query-page-limits */
const PAGE = { queries: 256, bytesPerQuery: 8, wordRange: 4_294_967_296 } as const;

/** @hime5 effect-three.renderer.timing.query-page-usage */
const USAGE = { mapRead: 1, copySource: 4, copyTarget: 8, queryResolve: 512 } as const;

/** @hime5 effect-three.renderer.timing.map-for-reading */
const MAP_FOR_READING = 1;

/** @hime5 effect-three.renderer.timing.pass-times */
export interface PassTimes {
  readonly begin: number;
  readonly finish: number;
}

const nanosAt = (words: ArrayLike<number>, query: number): Option.Option<number> => {
  const { [query * PAIR_SIZE]: low, [query * PAIR_SIZE + STEP]: high } = words;
  return Option.all([Option.fromUndefinedOr(low), Option.fromUndefinedOr(high)]).pipe(
    Option.map(([small, large]) => large * PAGE.wordRange + small),
  );
};

const copyOut = (device: GPUDevice, querySet: GPUQuerySet, used: number): GPUBuffer => {
  const size = used * PAGE.bytesPerQuery;
  const resolved = device.createBuffer({
    size,
    usage: combineFlags([USAGE.queryResolve, USAGE.copySource]),
  });
  const readable = device.createBuffer({
    size,
    usage: combineFlags([USAGE.copyTarget, USAGE.mapRead]),
  });
  const encoder = device.createCommandEncoder();
  encoder.resolveQuerySet(querySet, NOTHING, used, resolved, NOTHING);
  encoder.copyBufferToBuffer(resolved, NOTHING, readable, NOTHING, size);
  device.queue.submit([encoder.finish()]);
  resolved.destroy();
  return readable;
};

/** @hime5 effect-three.renderer.timing.query-page */
export interface QueryPage {
  readonly isOpen: () => boolean;
  readonly takePass: () => Required<GPURenderPassTimestampWrites>;
  readonly timesAt: (first: number) => Effect.Effect<Option.Option<PassTimes>>;
}

const readWords = (buffer: GPUBuffer): Uint32Array => {
  const words = new Uint32Array(buffer.getMappedRange()).slice(NOTHING);
  buffer.destroy();
  return words;
};

/** @hime5 effect-three.renderer.timing.mapped-copy */
interface MappedCopy {
  readonly ready: Promise<undefined>;
  readonly words: () => Uint32Array;
}

const mapCopy = (buffer: GPUBuffer, release: () => void): MappedCopy => {
  let kept: Option.Option<Uint32Array> = Option.none();
  const read = (): Uint32Array => {
    release();
    return readWords(buffer);
  };
  return {
    ready: buffer.mapAsync(MAP_FOR_READING),
    words: (): Uint32Array => {
      const words = Option.getOrElse(kept, read);
      kept = Option.some(words);
      return words;
    },
  };
};

export const makeQueryPage = (device: GPUDevice): QueryPage => {
  const querySet = device.createQuerySet({ type: "timestamp", count: PAGE.queries });
  let used = NOTHING;
  let copied: Option.Option<MappedCopy> = Option.none();
  const copy = (): MappedCopy =>
    mapCopy(copyOut(device, querySet, used), () => {
      querySet.destroy();
    });
  return {
    isOpen: () => Option.isNone(copied) && used < PAGE.queries,
    takePass: (): Required<GPURenderPassTimestampWrites> => {
      const beginningOfPassWriteIndex = used;
      used += PAIR_SIZE;
      return {
        querySet,
        beginningOfPassWriteIndex,
        endOfPassWriteIndex: beginningOfPassWriteIndex + STEP,
      };
    },
    timesAt: (first): Effect.Effect<Option.Option<PassTimes>> =>
      Effect.suspend(() => {
        const mapped = Option.getOrElse(copied, copy);
        copied = Option.some(mapped);
        return Effect.promise(() => mapped.ready).pipe(
          Effect.map(() => {
            const words = mapped.words();
            return Option.all({
              begin: nanosAt(words, first),
              finish: nanosAt(words, first + STEP),
            });
          }),
          Effect.catchCause(() => Effect.succeedNone),
        );
      }),
  };
};
