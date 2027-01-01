import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import PhysicsEngine, { BODY_PRESETS, populateSolarSystem } from "../src/physics/PhysicsEngine.js";
import { CHAPTERS, initializeChapter } from "../src/physics/story.js";
import { surfaceMap, textureUrl } from "../src/scene/surfaceTextures.js";

// Types drawn without a surface map.
const UNMAPPED = new Set(["black hole", "wormhole", "dark matter halo"]);

function jpegSize(path) {
  const data = readFileSync(path);
  let at = 2;
  while (at < data.length) {
    const marker = data[at + 1];
    if (marker >= 0xc0 && marker <= 0xc2)
      return [data.readUInt16BE(at + 7), data.readUInt16BE(at + 5)];
    at += 2 + data.readUInt16BE(at + 2);
  }
  throw new Error(`No JPEG size in ${path}`);
}

function assertWrapsSphere(body) {
  const map = surfaceMap(body);
  assert.ok(map, `${body.name} has no surface map`);
  const file = new URL(`../public${textureUrl(map)}`, import.meta.url);
  assert.ok(existsSync(file), `${map} is missing`);
  const [width, height] = jpegSize(file);
  assert.equal(width, height * 2, `${map} is not a 2:1 map`);
}

test("every Solar System body has a map that wraps a sphere", () => {
  const engine = new PhysicsEngine();
  populateSolarSystem(engine);
  engine.bodies.forEach(assertWrapsSphere);
});

test("every body type that can be created has a map that wraps a sphere", () => {
  const engine = new PhysicsEngine();
  for (const type of Object.keys(BODY_PRESETS))
    if (!UNMAPPED.has(type)) assertWrapsSphere(engine.spawnBody(type));
});

test("story chapters only use maps that wrap a sphere", () => {
  const engine = new PhysicsEngine();
  CHAPTERS.forEach((_, chapter) => {
    initializeChapter(engine, chapter);
    engine.bodies.filter((body) => !UNMAPPED.has(body.type) && surfaceMap(body)).forEach(assertWrapsSphere);
  });
});

test("the Sun swaps to the red giant map as it ages", () => {
  const engine = new PhysicsEngine();
  populateSolarSystem(engine);
  const sun = engine.getBody("sun");
  assert.equal(surfaceMap(sun), "sun");
  sun.type = "red giant";
  assert.equal(surfaceMap(sun), "red-giant");
});
