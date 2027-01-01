import { isStar } from "../physics/PhysicsEngine.js";

// Every map that goes round a sphere has to be a 2:1 equirectangular image.
// Photographs of a planet or star on black do not work: most of the sphere
// ends up showing the black background.
const MAP_URLS = Object.freeze({
  sun: "/textures/sun.jpg",
  mercury: "/textures/mercury.jpg",
  venus: "/textures/venus.jpg",
  earth: "/textures/earth.jpg",
  earth_clouds: "/textures/earth_clouds.jpg",
  earth_night: "/textures/earth_night.jpg",
  moon: "/textures/moon.jpg",
  mars: "/textures/mars.jpg",
  jupiter: "/textures/jupiter.jpg",
  saturn: "/textures/saturn.jpg",
  saturn_ring: "/textures/saturn_ring.png",
  uranus: "/textures/uranus.jpg",
  neptune: "/textures/neptune.jpg",
  ganymede: "/textures/surfaces/ganymede.jpg",
  galaxy: "/textures/galaxy.jpg",
  "deep-sky": "/textures/sky/deep-sky.jpg",
  asteroid: "/textures/nasa-presets/nasa-asteroid.jpg",
  asteroid_normal: "/textures/nasa-presets/nasa-asteroid_normal.jpg",
  asteroid_roughness: "/textures/nasa-presets/nasa-asteroid_roughness.jpg",
  "rogue-planet": "/textures/nasa-presets/nasa-rogue-planet.jpg",
  planet: "/textures/surfaces/planet.jpg",
  molten: "/textures/surfaces/molten.jpg",
  comet: "/textures/surfaces/comet.jpg",
  star: "/textures/surfaces/star.jpg",
  "red-giant": "/textures/surfaces/red-giant.jpg",
  "red-supergiant": "/textures/surfaces/red-supergiant.jpg",
  "white-dwarf": "/textures/surfaces/white-dwarf.jpg",
  "brown-dwarf": "/textures/surfaces/brown-dwarf.jpg",
  "neutron-star": "/textures/surfaces/neutron-star.jpg",
  magnetar: "/textures/surfaces/magnetar.jpg",
});

const TYPE_MAPS = Object.freeze({
  asteroid: "asteroid",
  planet: "planet",
  "rogue planet": "rogue-planet",
  comet: "comet",
  star: "star",
  "red giant": "red-giant",
  "red supergiant": "red-supergiant",
  "white dwarf": "white-dwarf",
  "brown dwarf": "brown-dwarf",
  "neutron star": "neutron-star",
  magnetar: "magnetar",
});

// Neutral brightness maps that take the star's own color.
const TINTED_MAPS = new Set(["star", "white-dwarf", "neutron-star", "magnetar"]);

// Airless or thin-air worlds whose map doubles as a height hint.
const RELIEF_MAPS = new Set(["mercury", "moon", "mars", "ganymede", "comet"]);

export function textureUrl(name) {
  return MAP_URLS[name] || `/textures/${name}.jpg`;
}

// Data maps hold directions and roughness, not colors.
export function isDataMap(name) {
  return /_(normal|roughness)$/.test(name);
}

export function surfaceMap(body) {
  const own = body.metadata.texture;
  // A star that has aged past its original look uses the map for what it is now.
  const aged =
    isStar(body) && (body.type !== "star" || body.metadata.stellarEvolutionPhase);
  return (!aged && own) || TYPE_MAPS[body.type] || own || null;
}

export function surfaceTint(body, map) {
  if (map === "sun") return "#ffe5bf";
  return TINTED_MAPS.has(map) ? body.metadata.color || "#ffffff" : "#ffffff";
}

export function hasRelief(map) {
  return RELIEF_MAPS.has(map);
}
