import { Option, Record as EffRecord } from "effect";

import type { AttributeNumberKind, BufferUsage } from "./contract.ts";

/** @hime5 effect-three.buffers.usage-codes */
const USAGE_CODES: Readonly<Record<BufferUsage, number>> = {
  "stream-draw": 35_040,
  "stream-read": 35_041,
  "stream-copy": 35_042,
  "static-draw": 35_044,
  "static-read": 35_045,
  "static-copy": 35_046,
  "dynamic-draw": 35_048,
  "dynamic-read": 35_049,
  "dynamic-copy": 35_050,
};

/** @hime5 effect-three.buffers.number-kind-codes */
const NUMBER_KIND_CODES: Readonly<Record<AttributeNumberKind, number>> = { int: 1013, float: 1015 };

const nameOfCode = <TName extends string>(
  codes: Readonly<Record<TName, number>>,
  code: number,
): Option.Option<TName> =>
  EffRecord.findFirst(codes, (known) => known === code).pipe(Option.map(([name]) => name));

export const usageCodeOf = (usage: BufferUsage): number => USAGE_CODES[usage];

export const usageOfCode = (code: number): Option.Option<BufferUsage> =>
  nameOfCode(USAGE_CODES, code);

export const numberKindCodeOf = (kind: AttributeNumberKind): number => NUMBER_KIND_CODES[kind];

export const numberKindOfCode = (code: number): Option.Option<AttributeNumberKind> =>
  nameOfCode(NUMBER_KIND_CODES, code);
