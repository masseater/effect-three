import { NOTHING, NO_ITEMS, WHOLE } from "@effect-three/numbers";
import { Array as EffArray, Option, flow } from "effect";

import type { TslHookInput } from "#/renderer/contract.ts";
import type { MrtAttachmentSpec, MrtHandle, RenderTargetHandle } from "#/types.ts";

/** @hime5 effect-three.renderer.drawn-outputs.plan */
export interface OutputPlan {
  readonly names: readonly string[];
  readonly nodes: Readonly<Record<string, TslHookInput>>;
}

type OutputColor = MrtHandle["clearColors"][string];

/** @hime5 renderer.renderer.frame-state.drawn-outputs.drawn-target */
type DrawnTarget = Option.Option<Pick<RenderTargetHandle, "attachments">>;

/** @hime5 effect-three.renderer.drawn-outputs.controls */
export interface DrawnOutputs {
  readonly current: () => Option.Option<MrtHandle>;
  readonly use: (mrt: Option.Option<MrtHandle>) => void;
  readonly plan: (target: DrawnTarget) => OutputPlan;
  readonly attachments: (target: DrawnTarget) => readonly MrtAttachmentSpec[];
  readonly clearColors: (target: DrawnTarget, main: OutputColor) => readonly OutputColor[];
}

/** @hime5 effect-three.renderer.drawn-outputs.plain */
export const PLAIN_OUTPUT: OutputPlan = { names: ["output"], nodes: {} };

/** @hime5 effect-three.renderer.drawn-outputs.untouched */
const UNTOUCHED_COLOR: OutputColor = [NOTHING, NOTHING, NOTHING, WHOLE];

const attachmentsOf = (target: DrawnTarget): readonly MrtAttachmentSpec[] =>
  Option.match(target, { onNone: () => [], onSome: ({ attachments }) => attachments });

const nameOf = ({ name }: MrtAttachmentSpec): string => name;

const namesOf = flow(attachmentsOf, EffArray.map(nameOf));

const defaultBlend = (name: string): "material" | "none" => {
  if (name === "output") {
    return "material";
  }
  return "none";
};

const blendedBy =
  ({ blendModes }: MrtHandle) =>
  (spec: MrtAttachmentSpec): MrtAttachmentSpec => ({
    name: spec.name,
    format: spec.format,
    blendMode: blendModes[spec.name] ?? defaultBlend(spec.name),
  });

export const createDrawnOutputs = (): DrawnOutputs => {
  let held: Option.Option<MrtHandle> = Option.none();
  return {
    current: () => held,
    use: (mrt): void => {
      held = mrt;
    },
    plan: (target): OutputPlan => {
      const names = namesOf(target);
      if (names.length === NO_ITEMS) {
        return PLAIN_OUTPUT;
      }
      return Option.match(held, {
        onNone: () => ({ names, nodes: {} }),
        onSome: ({ attachments }) => ({ names, nodes: attachments }),
      });
    },
    attachments: (target): readonly MrtAttachmentSpec[] =>
      Option.match(held, {
        onNone: () => attachmentsOf(target),
        onSome: (mrt) => target.pipe(attachmentsOf, EffArray.map(blendedBy(mrt))),
      }),
    clearColors: (target, main): readonly OutputColor[] => {
      const given = Option.match(held, {
        onNone: (): MrtHandle["clearColors"] => ({}),
        onSome: ({ clearColors }) => clearColors,
      });
      const [first, ...rest] = namesOf(target);
      return [
        given[first ?? ""] ?? main,
        ...EffArray.map((name: string) => given[name] ?? UNTOUCHED_COLOR)(rest),
      ];
    },
  };
};
