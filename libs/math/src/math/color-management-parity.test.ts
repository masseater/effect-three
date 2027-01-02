import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import { Array as EffArray, Option, Record as EffRecord, pipe } from "effect";
import { boolean, constantFrom, double, record } from "fast-check";
import { Color, ColorManagement, Vector3 } from "three";
import { DisplayP3ColorSpaceImpl } from "three/addons/math/ColorSpaces.js";

import { createColorManagement } from "./index.ts";

type OwnColor = Parameters<ReturnType<typeof createColorManagement>["convert"]>[0];

type OwnSpaces = Parameters<ReturnType<typeof createColorManagement>["define"]>[0];

/** @hime5 effect-three.test.color-management.plan */
const COLOR_PLAN = { tolerance: 1e-9, runs: 300, darkest: -0.5, brightest: 4 } as const;

/** @hime5 effect-three.test.color-management.seed */
const COLOR_SEED = 1;

/** @hime5 effect-three.test.color-management.seeds */
const FIXED_SEEDS = [COLOR_SEED];

/** @hime5 effect-three.test.color-management.wide-gamut */
const WIDE_GAMUT: OwnSpaces[string] = {
  primaries: {
    red: { x: 0.68, y: 0.32 },
    green: { x: 0.265, y: 0.69 },
    blue: { x: 0.15, y: 0.06 },
  },
  whitePoint: { x: 0.3127, y: 0.329 },
  transfer: "srgb",
  toXyz: {
    red: { red: 0.4865709, green: 0.2656677, blue: 0.1982173 },
    green: { red: 0.2289746, green: 0.6917385, blue: 0.0792869 },
    blue: { red: 0, green: 0.0451134, blue: 1.0439444 },
  },
  fromXyz: {
    red: { red: 2.4934969, green: -0.9313836, blue: -0.4027108 },
    green: { red: -0.829489, green: 1.7626641, blue: 0.0236247 },
    blue: { red: 0.0358458, green: -0.0761724, blue: 0.9568845 },
  },
  luminanceCoefficients: { red: 0.2289, green: 0.6917, blue: 0.0793 },
  toneMappingMode: "extended",
};

/** @hime5 effect-three.test.color-management.compared */
interface ComparedChannels {
  readonly own: readonly number[];
  readonly upstream: readonly number[];
}

const channels = ({ red, green, blue }: OwnColor): readonly number[] => [red, green, blue];

/** @hime5 effect-three.test.color-management.names */
const UPSTREAM_NAMES: Readonly<Record<string, string>> = {
  "linear-srgb": "srgb-linear",
  srgb: "srgb",
  "display-p3": "display-p3",
};

const upstreamName = (space: string): string => UPSTREAM_NAMES[space] ?? "";

const upstreamConvert = (
  { red, green, blue }: OwnColor,
  source: string,
  target: string,
): readonly number[] =>
  ColorManagement.convert(
    new Color(red, green, blue),
    upstreamName(source),
    upstreamName(target),
  ).toArray();

const startUpstream = (enabled: boolean): void => {
  ColorManagement.define({
    "display-p3": {
      ...DisplayP3ColorSpaceImpl,
      outputColorSpaceConfig: {
        drawingBufferColorSpace: "display-p3",
        toneMappingMode: "extended",
      },
    },
  });
  ColorManagement.enabled = enabled;
};

const isClose = ({ own, upstream }: ComparedChannels): boolean =>
  own.length === upstream.length &&
  pipe(
    own,
    EffArray.every(
      (value, index) =>
        Math.abs(value - (upstream[index] ?? Number.NaN)) <=
        COLOR_PLAN.tolerance * Math.max(Math.abs(value), COLOR_SEED),
    ),
  );

/** @hime5 effect-three.test.color-management.channel */
const channel = double({ min: COLOR_PLAN.darkest, max: COLOR_PLAN.brightest, noNaN: true });

/** @hime5 effect-three.test.color-management.space */
const spaceName = constantFrom("linear-srgb", "srgb", "display-p3", "");

oracleProperty({
  id: "effect-three.math.color-management-matches-three",
  owns: ["src/math/color-management.ts#createColorManagement"],
  law: {
    statement: "Colours move between spaces and the spaces report the same settings as three.",
    authority: "three@0.188.0 ColorManagement with the Display P3 addon",
    limits: "The two built-in spaces, one defined wide-gamut space, and no space.",
  },
  histories: {
    arbitrary: record({
      value: record({ red: channel, green: channel, blue: channel }),
      source: spaceName,
      target: spaceName,
      enabled: boolean(),
    }),
    runs: COLOR_PLAN.runs,
    fixedSeeds: FIXED_SEEDS,
  },
  model: () => true,
  driver: ({ value, source, target, enabled }, observe) => {
    const own = createColorManagement();
    own.define({ "display-p3": WIDE_GAMUT });
    own.enabled = enabled;
    startUpstream(enabled);
    const pairs: Readonly<Record<string, ComparedChannels>> = {
      convert: {
        own: channels(own.convert(value, source, target)),
        upstream: upstreamConvert(value, source, target),
      },
      "from working": {
        own: channels(own.workingToColorSpace(value, target)),
        upstream: upstreamConvert(value, "linear-srgb", target),
      },
      "to working": {
        own: channels(own.colorSpaceToWorking(value, source)),
        upstream: upstreamConvert(value, source, "linear-srgb"),
      },
      luminance: {
        own: pipe(
          own.getLuminanceCoefficients("display-p3"),
          Option.match({ onNone: () => [], onSome: channels }),
        ),
        upstream: ColorManagement.getLuminanceCoefficients(new Vector3(), "display-p3").toArray(),
      },
    };
    for (const [name, pair] of EffRecord.toEntries(pairs)) {
      observe(name, isClose(pair));
    }
    observe(
      "transfer",
      own.getTransfer(source) === ColorManagement.getTransfer(upstreamName(source)),
    );
    observe(
      "tone mode",
      own.getToneMappingMode("display-p3") === ColorManagement.getToneMappingMode("display-p3"),
    );
  },
  check: (_history, observations: readonly Observation[], expected) =>
    EffArray.findFirst(observations, ({ value }) => value !== expected).pipe(
      Option.flatMap(({ checkpoint, value }) =>
        Option.fromUndefinedOr(differs(checkpoint, "three colour management", value, expected)),
      ),
      Option.getOrElse(() => pass),
    ),
});
