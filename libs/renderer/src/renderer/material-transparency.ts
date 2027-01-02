import { NOTHING } from "@effect-three/numbers";
import { Option } from "effect";

import type { MaterialDescriptor } from "#/types.ts";

export const isTransmissive = ({ kind, transmission, hooks }: MaterialDescriptor): boolean =>
  kind === "physical" && (transmission > NOTHING || Option.isSome(hooks.transmissionNode));

export const isOpaqueMaterial = ({
  transparent,
  blending,
  alphaToCoverage,
}: MaterialDescriptor): boolean => !transparent && blending === "normal" && !alphaToCoverage;
