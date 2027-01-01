import test from "node:test";
import assert from "node:assert/strict";
import { PhysicsEngine, Vector3, G, AU_M } from "../src/physics/PhysicsEngine.js";

const quiet = (scenario = "empty") => {
  const e = new PhysicsEngine();
  e.createScenario(scenario);
  e.settings.autoFlares = false;
  return e;
};
const km = (e, a, b) =>
  (e.getBody(a).position.distanceTo(e.getBody(b).position) * AU_M) / 1000;
const orbiter = (r, speedFactor = 1) => {
  const e = quiet();
  e.settings.tides = false;
  const hole = e.spawnBody("black hole", { id: "hole" });
  const probe = e.spawnBody("asteroid", {
    id: "probe",
    position: [r, 0, 0],
    velocity: [0, 0, -speedFactor * Math.sqrt((G * hole.mass) / r)],
  });
  return { e, hole, probe };
};

test("future jumps keep moons with their planets", () => {
  for (const years of [0.02, 1, 1000, 1e6]) {
    const e = quiet("solar");
    e.advanceFuture(years);
    assert.ok(Math.abs(km(e, "earth", "moon") / 384400 - 1) < 0.1, `Moon after ${years}`);
    assert.ok(Math.abs(km(e, "jupiter", "ganymede") / 1070400 - 1) < 0.05, `Ganymede after ${years}`);
  }
});

test("moons follow planets when the Sun sheds its outer layers", () => {
  const e = quiet("solar");
  e.advanceFuture(7e9);
  assert.ok(Math.abs(km(e, "jupiter", "ganymede") / 1070400 - 1) < 0.05);
});

test("close eccentric black hole orbit stays bound and conserves energy", () => {
  const { e, hole, probe } = orbiter(0.05, 0.1);
  const before = e.calculateOrbitalElements(probe, hole);
  assert.ok(before.periapsis < 40 * hole.radius);
  for (let i = 0; i < 100; i++) e.step(undefined, { record: false });
  const after = e.calculateOrbitalElements(probe, hole);
  assert.ok(after.bound);
  assert.ok(Math.abs(after.specificOrbitalEnergy / before.specificOrbitalEnergy - 1) < 0.01);
});

test("plunging orbit is captured rather than ejected", () => {
  const { e } = orbiter(0.05, 0.005);
  for (let i = 0; i < 40; i++) e.step(undefined, { record: false });
  assert.equal(e.getBody("probe"), undefined);
});

test("deep orbits slow the clock instead of exceeding the frame budget", () => {
  const { e, hole } = orbiter(0.0003);
  const evaluations = [];
  const integrate = e.integrate.bind(e);
  e.integrate = (dt) => (evaluations.push(dt), integrate(dt));
  e.update(1 / 60);
  assert.ok(evaluations.length <= e.maxCloseSubsteps * 1.1);
  assert.ok(e.time > 0 && e.droppedTime > 0);
  assert.ok(Math.abs(e.getBody("probe").position.distanceTo(hole.position) / 0.0003 - 1) < 0.01);
});

test("prograde planets spin in the direction they orbit; Venus does not", () => {
  const e = quiet("solar"), sun = e.getBody("sun");
  for (const b of e.bodies.filter((x) => x.type === "planet")) {
    const L = b.position.clone().sub(sun.position).cross(b.velocity.clone().sub(sun.velocity));
    assert.equal(Math.sign(L.y * b.angularVelocity.y), b.id === "venus" ? -1 : 1, b.name);
    assert.ok(e.calculateOrbitalElements(b, sun).inclination < 1);
  }
});

test("wormhole rotates velocity without mirroring it", () => {
  const e = quiet(), [a, b] = e.spawnWormholePair();
  const out = e.transformThroughPortal(new Vector3(1, 2, 3), a, b);
  assert.ok(out.distanceTo(new Vector3(1, 2, 3)) < 1e-12);
});

test("giant branch starts from the star's main-sequence luminosity", () => {
  const e = quiet(), star = e.spawnBody("star", { mass: 5 }), start = 1e10 / 5 ** 2.5;
  const before = e.stellarEvolutionState(star, start * 0.9999);
  const after = e.stellarEvolutionState(star, start * 1.0001);
  assert.ok(Math.abs(after.luminositySolar / before.luminositySolar - 1) < 0.05);
  assert.ok(Math.abs(after.radiusSolar / before.radiusSolar - 1) < 0.05);
});

test('the default Solar System raises no false Roche alarm', () => {
  const engine = new PhysicsEngine();
  engine.createScenario();
  const alarms = [];
  engine.on('*', (event) => {
    if (['rocheLimitBreach', 'tidalStress', 'tidalDisruption'].includes(event.type)) alarms.push(event.type);
  });
  assert.ok(Math.abs(engine.getBody('ganymede').radius * 149597870.7 - 2634.1) < 1);
  for (let i = 0; i < 40; i++) engine.update(1 / 60);
  assert.deepEqual(alarms, []);
});
