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

export class QueryPage {
  readonly #device: GPUDevice;
  readonly #querySet: GPUQuerySet;
  #used = NOTHING;
  #mapping: Option.Option<Readonly<{ buffer: GPUBuffer; ready: Promise<undefined> }>> =
    Option.none();
  #times: Option.Option<Uint32Array> = Option.none();

  public constructor(device: GPUDevice) {
    this.#device = device;
    this.#querySet = device.createQuerySet({ type: "timestamp", count: PAGE.queries });
  }

  public isOpen(): boolean {
    return Option.isNone(this.#mapping) && this.#used < PAGE.queries;
  }

  public takePass(): Required<GPURenderPassTimestampWrites> {
    const beginningOfPassWriteIndex = this.#used;
    this.#used += PAIR_SIZE;
    return {
      querySet: this.#querySet,
      beginningOfPassWriteIndex,
      endOfPassWriteIndex: beginningOfPassWriteIndex + STEP,
    };
  }

  #map(): Readonly<{ buffer: GPUBuffer; ready: Promise<undefined> }> {
    if (Option.isSome(this.#mapping)) {
      return this.#mapping.value;
    }
    const buffer = copyOut(this.#device, this.#querySet, this.#used);
    const mapping = { buffer, ready: buffer.mapAsync(MAP_FOR_READING) };
    this.#mapping = Option.some(mapping);
    return mapping;
  }

  #read(buffer: GPUBuffer): Uint32Array {
    if (Option.isSome(this.#times)) {
      return this.#times.value;
    }
    const times = new Uint32Array(buffer.getMappedRange()).slice(NOTHING);
    this.#times = Option.some(times);
    buffer.destroy();
    this.#querySet.destroy();
    return times;
  }

  public readonly timesAt = (first: number): Effect.Effect<Option.Option<PassTimes>> =>
    Effect.suspend(() => {
      const { buffer, ready } = this.#map();
      return Effect.promise(() => ready).pipe(
        Effect.map(() => {
          const words = this.#read(buffer);
          return Option.all({ begin: nanosAt(words, first), finish: nanosAt(words, first + STEP) });
        }),
        Effect.catchCause(() => Effect.succeedNone),
      );
    });
}
