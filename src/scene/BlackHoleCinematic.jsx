import React, { useEffect, useMemo } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";

/*
 * Ray-traced Schwarzschild black hole with a thin equatorial disk.
 * Shader lengths are in Schwarzschild radii (rs = 1). Each pixel's light path is
 * integrated through a = -1.5 h^2 r / |r|^5, the exact null-geodesic shape, so the
 * shadow (2.6 rs), photon ring and lensed far side of the disk are results of the
 * integration, not painted shapes.
 */
const BOUND = 13; // rs, radius of the traced region
const RS_PER_RADIUS = 0.21; // rs in units of the body's display radius

const vertexShader = `
varying vec3 vLocal;
varying vec3 vCamera;
varying float vCentreDepth;
void main() {
  vLocal = position;
  vCamera = (inverse(modelMatrix) * vec4(cameraPosition, 1.0)).xyz;
  vec4 centre = projectionMatrix * modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
  vCentreDepth = centre.z / centre.w * 0.5 + 0.5;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const fragmentShader = `
uniform float uTime;
uniform float uIntensity;
varying vec3 vLocal;
varying vec3 vCamera;
varying float vCentreDepth;

const float INNER = 3.0;   // ISCO
const float OUTER = 12.0;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
// Periodic in x so the disk has no seam where the angle wraps.
float noise(vec2 p, float period) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float x0 = mod(i.x, period), x1 = mod(i.x + 1.0, period);
  return mix(mix(hash(vec2(x0, i.y)), hash(vec2(x1, i.y)), f.x),
             mix(hash(vec2(x0, i.y + 1.0)), hash(vec2(x1, i.y + 1.0)), f.x), f.y);
}
float pattern(float angle, float r, float phase) {
  // Keplerian rotation about +Y; in XZ that is decreasing atan(z, x).
  float turn = (angle + phase * 9.0 * pow(r, -1.5)) / 6.2831853;
  return 0.6 * noise(vec2(turn * 12.0, r * 2.2), 12.0)
       + 0.4 * noise(vec2(turn * 30.0, r * 6.0 + 17.0), 30.0);
}

vec4 disk(vec3 p, vec3 ray) {
  float r = length(p.xz);
  if (r < INNER || r > OUTER) return vec4(0.0);
  float angle = atan(p.z, p.x);
  // Crossfade two phases so differential rotation never winds up into noise.
  float cycle = 24.0, a = mod(uTime, cycle), b = mod(uTime + cycle * 0.5, cycle);
  float weight = abs(2.0 * a / cycle - 1.0);
  float clumps = mix(pattern(angle, r, a), pattern(angle, r, b), weight);

  // Orbital speed seen by a static observer, and the resulting frequency shift.
  float beta = sqrt(0.5 / (r - 1.0));
  vec3 flow = vec3(p.z, 0.0, -p.x) / r;
  float shift = sqrt(1.0 - 1.0 / r) * sqrt(1.0 - beta * beta) / (1.0 + beta * dot(flow, ray));

  // Thin-disk temperature profile, peaking just outside the ISCO.
  float heat = pow(INNER / r, 0.75) * pow(max(1.0 - sqrt(INNER / r), 0.0), 0.25) / 0.488;
  float observed = heat * shift;
  vec3 colour = mix(vec3(0.75, 0.07, 0.008), vec3(1.0, 0.36, 0.06), smoothstep(0.25, 0.65, observed));
  colour = mix(colour, vec3(1.0, 0.86, 0.62), smoothstep(0.65, 1.25, observed));
  // Bolometric brightness scales as the fourth power of observed temperature.
  float light = pow(observed, 4.0) * 2.2 + 0.16 * observed;
  float edge = smoothstep(INNER, INNER + 0.35, r) * (1.0 - smoothstep(OUTER * 0.6, OUTER, r));
  return vec4(colour * light * (0.45 + 1.1 * clumps) * uIntensity, edge * (0.55 + 0.4 * clumps));
}

void main() {
  vec3 ray = normalize(vLocal - vCamera);
  // Start where the ray enters the traced region, or at the camera if inside it.
  float along = dot(vCamera, ray);
  float inside = along * along - dot(vCamera, vCamera) + BOUND * BOUND;
  if (inside <= 0.0) discard;
  vec3 p = vCamera + ray * max(-along - sqrt(inside), 0.0);
  vec3 v = ray;
  vec3 h = cross(p, v);
  float h2 = dot(h, h);

  vec3 colour = vec3(0.0);
  float clear = 1.0;
  for (int i = 0; i < STEPS; i++) {
    float r = length(p);
    if (r < 1.0) { clear = 0.0; break; }
    if (r > BOUND + 0.01 && dot(p, v) > 0.0) break;
    float dt = clamp(0.12 * (r - 0.6), 0.05, 0.9) * STEP_SCALE;
    // Leapfrog along the light path.
    v += -1.5 * h2 * p / pow(r, 5.0) * dt * 0.5;
    vec3 next = p + v * dt;
    float rn = length(next);
    v += -1.5 * h2 * next / pow(max(rn, 0.5), 5.0) * dt * 0.5;
    if (p.y * next.y < 0.0) {
      vec4 hit = disk(mix(p, next, p.y / (p.y - next.y)), normalize(v));
      colour += clear * hit.rgb * hit.a;
      clear *= 1.0 - hit.a;
    }
    p = next;
  }
  float alpha = 1.0 - clear;
  if (alpha < 0.01) discard;
  // Sit just in front of the centre so the background lensing pass leaves these
  // already-bent pixels alone, while nearer bodies still cover them.
  gl_FragDepth = clamp(vCentreDepth - 0.00005, 0.0, 1.0);
  gl_FragColor = vec4(colour, alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const TRACE = {
  low: { STEPS: 70, STEP_SCALE: "1.5" },
  medium: { STEPS: 110, STEP_SCALE: "1.0" },
  high: { STEPS: 170, STEP_SCALE: "0.65" },
};

export default function BlackHoleCinematic({ radius, settings }) {
  const reducedMotion =
    typeof window !== "undefined" &&
    !!window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
  const quality = TRACE[settings.quality] ? settings.quality : "high";
  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader,
        fragmentShader,
        defines: { ...TRACE[quality], BOUND: BOUND.toFixed(1) },
        uniforms: { uTime: { value: 0 }, uIntensity: { value: 1 } },
        transparent: true,
        depthWrite: true,
        // Back faces keep the hole visible when the camera enters the region.
        side: THREE.BackSide,
        // The shader outputs light already weighted by coverage.
        blending: THREE.CustomBlending,
        blendSrc: THREE.OneFactor,
        blendDst: THREE.OneMinusSrcAlphaFactor,
      }),
    [quality],
  );
  useEffect(() => () => material.dispose(), [material]);
  useFrame(({ clock }) => {
    material.uniforms.uTime.value = reducedMotion ? 0 : clock.elapsedTime;
    const proximity = window.__EVENT_HORIZON_BLACK_HOLE_CINEMATIC__?.proximity || 0;
    material.uniforms.uIntensity.value = 1 + proximity * 0.3;
  });
  return (
    <mesh scale={radius * RS_PER_RADIUS} material={material} renderOrder={20}>
      <sphereGeometry args={[BOUND * 1.02, 48, 32]} />
    </mesh>
  );
}
