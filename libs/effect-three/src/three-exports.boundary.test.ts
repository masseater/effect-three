import { layer as nodeFsLayer } from "@effect/platform-node-shared/NodeFileSystem";
import { layer as nodePathLayer } from "@effect/platform-node-shared/NodePath";
import {
  Array as EffArray,
  Effect,
  FileSystem,
  Layer,
  ManagedRuntime,
  Order,
  Path,
  Predicate,
  Record as EffRecord,
  Schema,
  String as Str,
} from "effect";
import type { PlatformError } from "effect";
import { parse } from "vite-plus";
import { describe, expect, it } from "vite-plus/test";

/** @hime5 effect-three.test.three-exports.entry */
const EntrySchema = Schema.Struct({
  ported: Schema.Record(Schema.String, Schema.String),
  missing: Schema.Array(Schema.String),
});

/** @hime5 effect-three.test.three-exports.ledger */
const LedgerSchema = Schema.fromJsonString(Schema.Record(Schema.String, EntrySchema));

/** @hime5 effect-three.test.three-exports.manifest */
const ManifestSchema = Schema.fromJsonString(
  Schema.Struct({ exports: Schema.Record(Schema.String, Schema.String) }),
);

type Ledger = typeof LedgerSchema.Type;
/** @hime5 effect-three.test.three-exports.table */
type ExportTable = Readonly<Record<string, readonly string[]>>;

/** @hime5 effect-three.test.three-exports.files */
type Files = FileSystem.FileSystem | Path.Path;

/** @hime5 effect-three.test.three-exports.runtime */
const RUNTIME = ManagedRuntime.make(Layer.mergeAll(nodeFsLayer, nodePathLayer));

/** @hime5 effect-three.test.three-exports.bundles */
const BUNDLES = {
  three: "build/three.module.js",
  webgpu: "build/three.webgpu.js",
  tsl: "build/three.tsl.js",
} as const;

/** @hime5 effect-three.test.three-exports.addons */
const ADDONS = { prefix: "three/addons/", directory: "examples/jsm", barrel: "Addons.js" } as const;

const sortNames = (names: Iterable<string>): readonly string[] =>
  EffArray.sortBy<readonly string[]>(Order.String)(EffArray.dedupe([...names]));

const readExportEntries = Effect.fn(function* readExportEntries(file: string) {
  const fs = yield* FileSystem.FileSystem;
  const source = yield* fs.readFileString(file);
  const { module } = yield* Effect.promise(() => parse(file, source));
  const entries: (typeof module.staticExports)[number]["entries"][number][] = [];
  for (const statement of module.staticExports) {
    entries.push(...statement.entries);
  }
  return entries;
});

const exportedNames = Effect.fn(function* read(
  file: string,
): Effect.fn.Return<readonly string[], PlatformError.PlatformError, Files> {
  const path = yield* Path.Path;
  const names: string[] = [];
  for (const { exportName, moduleRequest } of yield* readExportEntries(file)) {
    if (exportName.kind !== "None") {
      names.push(exportName.name ?? "default");
    } else if (Predicate.isNotNull(moduleRequest) && Str.startsWith(".")(moduleRequest.value)) {
      const target = path.resolve(path.dirname(file), moduleRequest.value);
      names.push(...(yield* exportedNames(target)));
    }
  }
  return sortNames(names);
});

const isAddonSource = (file: string): boolean =>
  Str.endsWith(".js")(file) && !Str.startsWith("libs/")(file) && file !== ADDONS.barrel;

const readBundleExports = Effect.fn(function* readBundleExports(root: string) {
  const path = yield* Path.Path;
  const three = yield* exportedNames(path.join(root, BUNDLES.three));
  const webgpu = yield* exportedNames(path.join(root, BUNDLES.webgpu));
  const tsl = yield* exportedNames(path.join(root, BUNDLES.tsl));
  const core = new Set(three);
  return {
    three,
    "three/webgpu": EffArray.filter<string>((name) => !core.has(name))(webgpu),
    "three/tsl": tsl,
  };
});

const readAddonExports = Effect.fn(function* readAddonExports(addons: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const found: Record<string, readonly string[]> = {};
  const files = yield* fs.readDirectory(addons, { recursive: true });
  for (const file of EffArray.filter<string>(isAddonSource)(files)) {
    const names = yield* exportedNames(path.join(addons, file));
    if (EffArray.isReadonlyArrayNonEmpty(names)) {
      found[`${ADDONS.prefix}${file}`] = names;
    }
  }
  return found;
});

const readUpstreamExports = Effect.fn(function* readUpstreamExports() {
  const path = yield* Path.Path;
  const root = path.resolve(import.meta.dirname, "../node_modules/three");
  const bundles = yield* readBundleExports(root);
  const addons = yield* readAddonExports(path.join(root, ADDONS.directory));
  return { ...bundles, ...addons };
});

const readLedger = Effect.fn(function* readLedger() {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const raw = yield* fs.readFileString(path.join(import.meta.dirname, "three-exports.json"));
  return yield* Schema.decodeEffect(LedgerSchema)(raw);
});

const recordedNames = (ledger: Ledger): ExportTable => {
  const recorded: Record<string, readonly string[]> = {};
  for (const [entry, { ported, missing }] of EffRecord.toEntries(ledger)) {
    recorded[entry] = sortNames([...EffRecord.keys(ported), ...missing]);
  }
  return recorded;
};

const readSubpaths = Effect.fn(function* readSubpaths(root: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const raw = yield* fs.readFileString(path.join(root, "package.json"));
  const manifest = yield* Schema.decodeEffect(ManifestSchema)(raw);
  return manifest.exports;
});

const isOwnExport = Effect.fn(function* isOwnExport(target: string) {
  const path = yield* Path.Path;
  const root = path.join(import.meta.dirname, "..");
  const subpaths = yield* readSubpaths(root);
  const [subpath, place = ""] = Str.split("#")(target);
  const [wanted] = Str.split(".")(place);
  const names = yield* exportedNames(path.join(root, subpaths[subpath] ?? subpath));
  return EffArray.every(Str.split(",")(wanted), (name) => EffArray.contains(name)(names));
});

const findDanglingTargets = Effect.fn(function* findDanglingTargets(ledger: Ledger) {
  const dangling: string[] = [];
  for (const { ported } of EffRecord.values(ledger)) {
    for (const target of EffRecord.values(ported)) {
      const known = yield* isOwnExport(target);
      if (!known) {
        dangling.push(target);
      }
    }
  }
  return dangling;
});

describe("three-exports.json covers every export of three", () => {
  it("names exactly the exports that the three package has", () =>
    RUNTIME.runPromise(
      Effect.gen(function* check() {
        const upstream = yield* readUpstreamExports();
        const ledger = yield* readLedger();

        expect(recordedNames(ledger)).toStrictEqual(upstream);
      }),
    ));

  it("points each ported name at an export of this package", () =>
    RUNTIME.runPromise(
      Effect.gen(function* check() {
        const ledger = yield* readLedger();
        const dangling = yield* findDanglingTargets(ledger);

        expect(dangling).toStrictEqual([]);
      }),
    ));
});
