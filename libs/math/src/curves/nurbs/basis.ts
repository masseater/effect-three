import { LAST_OFFSET, NOTHING, STEP, TWICE, WHOLE } from "@effect-three/numbers";
import { Array as EffArray } from "effect";

/** @hime5 effect-three.curves.nurbs.knot-axis */
export interface KnotAxis {
  readonly degree: number;
  readonly knots: readonly number[];
}

/** @hime5 effect-three.curves.nurbs.basis-slot */
interface BasisSlot {
  readonly lower: number;
  readonly upper: number;
  readonly start: number;
  readonly end: number;
  readonly nextStart: number;
  readonly nextEnd: number;
}

export const findSpan = ({ degree, knots }: KnotAxis, param: number): number => {
  const last = knots.length - degree - LAST_OFFSET;
  if (param >= (knots[last] ?? NOTHING)) {
    return last - LAST_OFFSET;
  }
  let span = degree;
  while ((knots[span + STEP] ?? param + STEP) <= param) {
    span += STEP;
  }
  return span;
};

const shareOf = (value: number, part: number, full: number): number => {
  if (value === NOTHING) {
    return NOTHING;
  }
  return (value * part) / full;
};

const raiseDegree = (
  { degree, knots }: KnotAxis,
  span: number,
  rise: Readonly<{ lower: readonly number[]; blend: (slot: BasisSlot) => number }>,
): readonly number[] =>
  EffArray.makeBy(degree + STEP, (slot) => {
    const start = span - degree + slot;
    return rise.blend({
      lower: rise.lower[slot - STEP] ?? NOTHING,
      upper: rise.lower[slot] ?? NOTHING,
      start: knots[start] ?? NOTHING,
      end: knots[start + degree] ?? NOTHING,
      nextStart: knots[start + STEP] ?? NOTHING,
      nextEnd: knots[start + degree + STEP] ?? NOTHING,
    });
  });

export const calcBasisFunctions = (
  { degree, knots }: KnotAxis,
  param: number,
  span: number,
): readonly number[] => {
  let basis: readonly number[] = [WHOLE];
  for (let level = 1; level <= degree; level += STEP) {
    basis = raiseDegree({ degree: level, knots }, span, {
      lower: basis,
      blend: ({ end, lower, nextEnd, nextStart, start, upper }) =>
        shareOf(lower, param - start, end - start) +
        shareOf(upper, nextEnd - param, nextEnd - nextStart),
    });
  }
  return basis;
};

const derivativeRow = (
  axis: KnotAxis,
  param: number,
  at: Readonly<{ span: number; order: number }>,
): readonly number[] => {
  if (at.order > axis.degree) {
    return EffArray.replicate(NOTHING, axis.degree + STEP);
  }
  const base = axis.degree - at.order;
  let row = calcBasisFunctions({ degree: base, knots: axis.knots }, param, at.span);
  for (let level = base + STEP; level <= axis.degree; level += STEP) {
    row = raiseDegree({ degree: level, knots: axis.knots }, at.span, {
      lower: row,
      blend: ({ end, lower, nextEnd, nextStart, start, upper }) =>
        shareOf(lower, level, end - start) - shareOf(upper, level, nextEnd - nextStart),
    });
  }
  return row;
};

export const calcBasisFunctionDerivatives = (
  axis: KnotAxis,
  param: number,
  { order, span }: Readonly<{ span: number; order: number }>,
): readonly (readonly number[])[] =>
  EffArray.makeBy(order + STEP, (level) => derivativeRow(axis, param, { span, order: level }));

const factorial = (top: number): number => {
  let product = WHOLE;
  for (let factor = TWICE; factor <= top; factor += STEP) {
    product *= factor;
  }
  return product;
};

export const calcKoverI = (total: number, chosen: number): number =>
  factorial(total) / (factorial(chosen) * factorial(total - chosen));
