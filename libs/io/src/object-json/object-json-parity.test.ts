import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import {
  Array as EffArray,
  Effect,
  Option,
  Predicate,
  Record as EffRecord,
  Schema,
  pipe,
} from "effect";
import { double, integer, record } from "fast-check";
import {
  AmbientLight,
  AnimationClip,
  Bone,
  BoxGeometry,
  CapsuleGeometry,
  CircleGeometry,
  Color,
  ConeGeometry,
  CubeTexture,
  CylinderGeometry,
  DataTexture,
  DirectionalLight,
  DodecahedronGeometry,
  Euler,
  ExtrudeGeometry,
  Fog,
  FogExp2,
  Group,
  HemisphereLight,
  IcosahedronGeometry,
  InstancedMesh,
  LOD,
  LatheGeometry,
  Line,
  LineBasicMaterial,
  LineLoop,
  LineSegments,
  LineCurve3,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  NumberKeyframeTrack,
  Object3D,
  ObjectLoader,
  OctahedronGeometry,
  OrthographicCamera,
  Path,
  PerspectiveCamera,
  PlaneGeometry,
  PointLight,
  Points,
  PointsMaterial,
  PolyhedronGeometry,
  QuadraticBezierCurve3,
  RectAreaLight,
  RingGeometry,
  Scene,
  Shape,
  ShapeGeometry,
  SphereGeometry,
  SpotLight,
  Sprite,
  SpriteMaterial,
  TetrahedronGeometry,
  TorusGeometry,
  TorusKnotGeometry,
  TubeGeometry,
  Vector2,
  Vector3,
} from "three";
import type { BufferGeometry, InstancedBufferGeometry } from "three";

import { IoFormatError } from "#/types.ts";

import { objectFromJson, objectToJson } from "./index.ts";

/** @hime5 effect-three.test.object-json.plan */
const PLAN = {
  runs: 120,
  reach: 4,
  choices: 10_000,
  brightest: 16_777_215,
  closeness: 2e-5,
  unit: 1,
  none: 0,
  back: -1,
  half: 0.5,
  twice: 2,
  layers: 5,
  order: 3,
  instances: 3,
  spotAngle: 0.7,
  wide: 40,
} as const;

/** @hime5 effect-three.test.object-json.seed */
const TREE_SEED = 1;

/** @hime5 effect-three.test.object-json.seeds */
const FIXED_SEEDS = [TREE_SEED];

/** @hime5 effect-three.test.object-json.corners */
const CORNERS = {
  places: [
    PLAN.unit,
    PLAN.unit,
    PLAN.unit,
    PLAN.back,
    PLAN.back,
    PLAN.unit,
    PLAN.unit,
    PLAN.back,
    PLAN.back,
  ],
  faces: EffArray.range(PLAN.none, PLAN.twice),
};

/** @hime5 effect-three.test.object-json.shape */
interface TreeShape {
  readonly choice: number;
  readonly reach: number;
  readonly lift: number;
  readonly turn: number;
  readonly hex: number;
}

const outline = (reach: number): Shape => {
  const shape = new Shape();
  shape.moveTo(-reach, -reach);
  shape.lineTo(reach, -reach);
  shape.quadraticCurveTo(reach * PLAN.twice, reach, reach, reach);
  shape.bezierCurveTo(reach, reach, -reach, reach * PLAN.twice, -reach, reach);
  shape.closePath();
  const hole = new Path();
  hole.absarc(PLAN.none, PLAN.none, reach * PLAN.half, PLAN.none, Math.PI * PLAN.twice, true);
  shape.holes.push(hole);
  return shape;
};

/** @hime5 effect-three.test.object-json.solids */
const SOLIDS: Readonly<Record<string, (reach: number) => BufferGeometry>> = {
  solidA: (reach) => new BoxGeometry(reach, PLAN.unit, PLAN.unit),
  solidB: (reach) => new CapsuleGeometry(reach, PLAN.unit),
  solidC: (reach) => new CircleGeometry(reach),
  solidD: (reach) => new ConeGeometry(reach, PLAN.unit),
  solidE: (reach) => new CylinderGeometry(reach, PLAN.unit, PLAN.unit),
  solidF: (reach) => new DodecahedronGeometry(reach),
  solidG: (reach) => new ExtrudeGeometry(outline(reach), { depth: reach, bevelEnabled: false }),
  solidH: (reach) => new IcosahedronGeometry(reach, PLAN.unit),
  solidI: (reach) =>
    new LatheGeometry([new Vector2(reach, PLAN.none), new Vector2(PLAN.unit, PLAN.unit)]),
  solidJ: (reach) => new OctahedronGeometry(reach),
  solidK: (reach) => new PlaneGeometry(reach, PLAN.unit),
  solidL: (reach) => new PolyhedronGeometry(CORNERS.places, CORNERS.faces, reach),
  solidM: (reach) => new RingGeometry(reach, reach + PLAN.unit),
  solidN: (reach) => new ShapeGeometry(outline(reach)),
  solidO: (reach) => new SphereGeometry(reach),
  solidP: (reach) => new TetrahedronGeometry(reach),
  solidQ: (reach) => new TorusGeometry(reach),
  solidR: (reach) => new TorusKnotGeometry(reach),
  solidS: (reach) =>
    new TubeGeometry(
      new QuadraticBezierCurve3(
        new Vector3(),
        new Vector3(reach, PLAN.unit, PLAN.none),
        new Vector3(PLAN.none, reach, PLAN.unit),
      ),
    ),
  solidT: (reach) =>
    new TubeGeometry(new LineCurve3(new Vector3(), new Vector3(reach, PLAN.unit, PLAN.none))),
  solidU: (reach) => new BoxGeometry(reach).toNonIndexed(),
};

const solidOf = ({ choice, reach }: TreeShape): BufferGeometry =>
  pipe(
    EffArray.get(EffRecord.values(SOLIDS), choice % EffRecord.size(SOLIDS)),
    Option.match({
      onNone: () => new BoxGeometry(reach),
      onSome: (make) => make(reach),
    }),
  );

const paleTexture = ({ reach }: TreeShape): DataTexture => {
  const texture = new DataTexture(new Uint8Array(PLAN.reach).fill(PLAN.wide), PLAN.unit, PLAN.unit);
  texture.offset.set(reach, PLAN.unit);
  texture.rotation = reach;
  return texture;
};

const skyTexture = (shape: TreeShape): CubeTexture =>
  new CubeTexture(EffArray.makeBy(PLAN.order + PLAN.order, () => paleTexture(shape)));

const aimed = (light: DirectionalLight | SpotLight, { reach }: TreeShape): Object3D => {
  const pair = new Group();
  const aim = new Object3D();
  aim.position.set(reach, PLAN.none, PLAN.unit);
  light.target = aim;
  light.shadow.bias = reach;
  light.shadow.mapSize.set(PLAN.wide, PLAN.wide);
  return pair.add(light, aim);
};

const instanced = (shape: TreeShape): Object3D => {
  const mesh = new InstancedMesh(solidOf(shape), new MeshBasicMaterial(), PLAN.instances);
  const place = new Object3D();
  place.position.set(shape.reach, PLAN.unit, PLAN.none);
  place.updateMatrix();
  mesh.setMatrixAt(PLAN.unit, place.matrix);
  mesh.setColorAt(PLAN.unit, new Color(shape.hex));
  return mesh;
};

const layered = (shape: TreeShape): Object3D => {
  const levels = new LOD();
  levels.addLevel(new Mesh(solidOf(shape), new MeshBasicMaterial()), PLAN.none);
  levels.addLevel(new Group(), shape.reach, PLAN.half);
  return levels;
};

const sprite = ({ hex, reach }: TreeShape): Object3D => {
  const mark = new Sprite(new SpriteMaterial({ color: hex }));
  mark.center.set(reach, PLAN.unit);
  return mark;
};

const wideCamera = ({ reach }: TreeShape): Object3D => {
  const camera = new PerspectiveCamera(PLAN.wide + reach, reach, reach, PLAN.wide);
  camera.setViewOffset(PLAN.wide, PLAN.wide, PLAN.unit, PLAN.none, reach, PLAN.unit);
  return camera;
};

const pictured = (shape: TreeShape): Object3D => {
  const light = new SpotLight(shape.hex, shape.reach, PLAN.wide, PLAN.spotAngle, PLAN.half);
  light.map = paleTexture(shape);
  return aimed(light, shape);
};

/** @hime5 effect-three.test.object-json.nodes */
const NODES: Readonly<Record<string, (shape: TreeShape) => Object3D>> = {
  nodeA: () => new Bone(),
  nodeB: ({ hex, reach }) => new AmbientLight(hex, reach),
  nodeC: (shape) => aimed(new DirectionalLight(shape.hex, shape.reach), shape),
  nodeD: ({ hex, reach }) => new HemisphereLight(hex, PLAN.none, reach),
  nodeE: ({ reach }) => new PointLight(PLAN.none, reach, reach, reach),
  nodeF: ({ hex, reach }) => new RectAreaLight(hex, PLAN.unit, reach, reach),
  nodeG: pictured,
  nodeH: instanced,
  nodeI: layered,
  nodeJ: sprite,
  nodeK: wideCamera,
  nodeL: ({ reach }) =>
    new OrthographicCamera(-reach, reach, PLAN.unit, PLAN.back, PLAN.none, reach),
  nodeM: (shape) => new Line(solidOf(shape), new LineBasicMaterial({ color: shape.hex })),
  nodeN: (shape) => new LineLoop(solidOf(shape), new LineBasicMaterial()),
  nodeO: (shape) => new LineSegments(solidOf(shape), new LineBasicMaterial()),
  nodeP: (shape) => new Points(solidOf(shape), new PointsMaterial({ size: shape.reach })),
  nodeQ: (shape) =>
    new Mesh(solidOf(shape), [
      new MeshStandardMaterial({ map: paleTexture(shape) }),
      new MeshBasicMaterial(),
    ]),
};

const placed = (shape: TreeShape): Object3D => {
  const node = pipe(
    EffArray.get(EffRecord.values(NODES), shape.choice % EffRecord.size(NODES)),
    Option.match({ onNone: () => new Object3D(), onSome: (make) => make(shape) }),
  );
  node.position.set(shape.lift, PLAN.unit, shape.reach);
  node.setRotationFromEuler(new Euler(shape.turn, shape.reach, PLAN.unit, "ZYX"));
  node.scale.setScalar(shape.reach);
  return node;
};

const marked = (shape: TreeShape): Object3D => {
  const node = placed(shape);
  node.name = `node-${shape.choice}`;
  node.userData = { reach: shape.reach };
  node.castShadow = shape.choice % PLAN.twice === PLAN.none;
  node.visible = shape.choice % PLAN.order === PLAN.none;
  node.renderOrder = shape.choice % PLAN.layers;
  node.layers.set(shape.choice % PLAN.layers);
  if (node.castShadow) {
    node.pivot = new Vector3(shape.reach, PLAN.none, PLAN.unit);
  }
  return node;
};

const swing = (): AnimationClip =>
  new AnimationClip("swing", PLAN.unit, [
    new NumberKeyframeTrack(".visible", CORNERS.faces, CORNERS.faces),
  ]);

const surrounded = (shape: TreeShape): Scene => {
  const scene = new Scene();
  scene.add(marked(shape));
  scene.fog = new Fog(shape.hex, PLAN.unit, shape.reach);
  scene.background = new Color(shape.hex);
  scene.environment = skyTexture(shape);
  scene.backgroundRotation.set(PLAN.none, shape.turn, PLAN.unit);
  Object.assign(scene, {
    backgroundBlurriness: shape.turn,
    backgroundIntensity: shape.reach,
    environmentIntensity: shape.reach,
  });
  scene.environmentRotation.set(shape.turn, PLAN.none, PLAN.unit);
  return scene;
};

const sceneOf = (shape: TreeShape): Scene => {
  const scene = surrounded(shape);
  if (shape.choice % PLAN.twice === PLAN.none) {
    scene.fog = new FogExp2(shape.hex, shape.reach);
    scene.background = paleTexture(shape);
  }
  scene.animations = [swing()];
  scene.updateMatrixWorld();
  return scene;
};

/** @hime5 effect-three.test.object-json.skipped-keys */
const SKIPPED_KEYS = new Set(["geometries", "shapes", "uuid", "image", "usage"]);

/** @hime5 effect-three.test.object-json.bag */
const Bag = Schema.Record(Schema.String, Schema.Unknown);

/** @hime5 effect-three.test.object-json.file-text */
const FileText = Schema.fromJsonString(Bag);

const isBag = Schema.is(Bag);

const isClose = (mine: unknown, theirs: unknown): boolean =>
  Predicate.isNumber(mine) &&
  Predicate.isNumber(theirs) &&
  Math.abs(mine - theirs) <= PLAN.closeness * Math.max(PLAN.unit, Math.abs(theirs));

const gapOf = (path: string, mine: unknown, theirs: unknown): readonly string[] => {
  if (mine === theirs || isClose(mine, theirs)) {
    return [];
  }
  if (isBag(mine) && isBag(theirs)) {
    const names = EffArray.union(EffRecord.keys(mine), EffRecord.keys(theirs));
    return pipe(
      names,
      EffArray.filter((name) => !SKIPPED_KEYS.has(name)),
      EffArray.flatMap((name) => gapOf(`${path}.${name}`, mine[name], theirs[name])),
    );
  }
  if (EffArray.isArray(mine) && EffArray.isArray(theirs)) {
    return pipe(
      EffArray.range(PLAN.none, Math.max(mine.length, theirs.length)),
      EffArray.flatMap((slot) => gapOf(`${path}.${slot}`, mine[slot], theirs[slot])),
    );
  }
  return [`${path}: ${String(mine)} instead of ${String(theirs)}`];
};

const noPicture = (url: string): Effect.Effect<never, IoFormatError> =>
  Effect.fail(IoFormatError.make({ format: "picture", reason: url }));

const roundTrip = Effect.fn(function* roundTrip(shape: TreeShape) {
  const theirs = yield* Schema.encodeUnknownEffect(FileText)(sceneOf(shape).toJSON());
  const source = yield* Schema.decodeEffect(FileText)(theirs);
  const { object, animations } = yield* objectFromJson(source, noPicture);
  const written = yield* objectToJson(object, { animations });
  const text = yield* Schema.encodeUnknownEffect(FileText)(written);
  const mine = yield* Schema.decodeEffect(FileText)(text);
  return { source, mine };
});

/** @hime5 effect-three.test.object-json.solid-list */
const SolidList = Schema.Struct({
  geometries: Schema.Array(Bag),
  shapes: Schema.Array(Bag).pipe(Schema.optionalKey),
});

const placesIn = Effect.fn(function* placesIn(file: unknown) {
  const { geometries, shapes = [] } = yield* Schema.decodeUnknownEffect(SolidList)(file);
  const loader = new ObjectLoader();
  const solids = loader.parseGeometries([...geometries], loader.parseShapes([...shapes]));
  return EffArray.map((solid: BufferGeometry | InstancedBufferGeometry) =>
    EffArray.fromIterable(solid.getAttribute("position").array),
  )(EffRecord.values(solids));
});

const keysGap = (shape: TreeShape): Effect.Effect<string, Error> =>
  roundTrip(shape).pipe(
    Effect.map(({ mine, source }) => EffArray.join("; ")(gapOf("file", mine, source))),
  );

const geometryGap = Effect.fn(function* geometryGap(shape: TreeShape) {
  const { mine, source } = yield* roundTrip(shape);
  if (!("geometries" in source)) {
    return "";
  }
  const reread = yield* placesIn(mine);
  const original = yield* placesIn(source);
  return EffArray.join("; ")(gapOf("places", reread, original));
});

oracleProperty({
  id: "effect-three.io.object-json-matches-three",
  owns: ["src/object-json/object-reader.ts#objectFromJson"],
  law: {
    statement: "A scene file read and written again keeps every key and number three wrote.",
    authority: "three@0.188.0 Object3D.toJSON and ObjectLoader",
    limits:
      "Objects without skins or batches; solids come back as plain attributes, pictures as texels.",
  },
  histories: {
    arbitrary: record({
      choice: integer({ min: 0, max: PLAN.choices }),
      reach: double({ min: PLAN.half, max: PLAN.reach, noNaN: true }),
      lift: double({ min: -PLAN.reach, max: PLAN.reach, noNaN: true }),
      turn: double({ min: PLAN.back, max: PLAN.unit, noNaN: true }),
      hex: integer({ min: 0, max: PLAN.brightest }),
    }),
    runs: PLAN.runs,
    fixedSeeds: FIXED_SEEDS,
  },
  model: () => "",
  driver: (shape, observe) =>
    Effect.runPromise(
      Effect.all({ keys: keysGap(shape), places: geometryGap(shape) }, { concurrency: 1 }).pipe(
        Effect.tap(({ keys, places }) =>
          Effect.sync(() => {
            observe("keys", keys);
            observe("places", places);
          }),
        ),
        Effect.asVoid,
      ),
    ),
  check: (_shape, observations: readonly Observation[], expected) =>
    EffArray.findFirst(observations, ({ value }) => value !== expected).pipe(
      Option.flatMap(({ checkpoint, value }) =>
        Option.fromUndefinedOr(differs(checkpoint, "three scene file", value, expected)),
      ),
      Option.getOrElse(() => pass),
    ),
});
