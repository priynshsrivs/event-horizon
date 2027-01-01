import React, { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import {
  SUPERNOVA_BREAKOUT_MS,
  SUPERNOVA_DURATION_MS,
  supernovaFlash,
  supernovaRadius,
} from "./effectTiming.js";

const noRaycast = () => null;
const QUALITY = {
  low: { steps: 16, sparks: 140, streaks: 60 },
  medium: { steps: 30, sparks: 600, streaks: 220 },
  high: { steps: 44, sparks: 1100, streaks: 360 },
};

// Tileable 3D noise, built once. One texture read replaces dozens of hash calls
// per ray step, which is what keeps the cloud affordable.
let noiseTexture = null;
function getNoise() {
  if (noiseTexture) return noiseTexture;
  const size = 48;
  const data = new Uint8Array(size ** 3);
  let seed = 7;
  const random = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  const sum = new Float32Array(size ** 3);
  for (const [cells, weight] of [[6, 0.56], [12, 0.29], [24, 0.15]]) {
    const lattice = Float32Array.from({ length: cells ** 3 }, random);
    const low = new Uint8Array(size), high = new Uint8Array(size), mix = new Float32Array(size);
    for (let i = 0; i < size; i++) {
      const at = (i / size) * cells, f = at % 1;
      low[i] = Math.floor(at);
      high[i] = (low[i] + 1) % cells;
      mix[i] = f * f * (3 - 2 * f);
    }
    const row = (y, z, x) => {
      const o = (z * cells + y) * cells;
      return lattice[o + low[x]] + (lattice[o + high[x]] - lattice[o + low[x]]) * mix[x];
    };
    for (let z = 0, i = 0; z < size; z++)
      for (let y = 0; y < size; y++)
        for (let x = 0; x < size; x++, i++) {
          const a = row(low[y], low[z], x), b = row(high[y], low[z], x);
          const c = row(low[y], high[z], x), d = row(high[y], high[z], x);
          const near = a + (b - a) * mix[y], far = c + (d - c) * mix[y];
          sum[i] += (near + (far - near) * mix[z]) * weight;
        }
  }
  // Averaging octaves squeezes the range; stretch it back out.
  for (let i = 0; i < sum.length; i++)
    data[i] = 255 * THREE.MathUtils.clamp((sum[i] - 0.5) * 1.7 + 0.5, 0, 1);
  noiseTexture = new THREE.Data3DTexture(data, size, size, size);
  noiseTexture.format = THREE.RedFormat;
  noiseTexture.minFilter = noiseTexture.magFilter = THREE.LinearFilter;
  noiseTexture.wrapS = noiseTexture.wrapT = noiseTexture.wrapR = THREE.RepeatWrapping;
  noiseTexture.unpackAlignment = 1;
  noiseTexture.needsUpdate = true;
  return noiseTexture;
}

// Compresses brightness, not each channel, so gas keeps its colour and only the
// hottest parts go white.
const COMPRESS = `
  vec3 compress(vec3 light) {
    float level = max(light.r, max(light.g, light.b));
    vec3 mapped = light * (1.0 - exp(-level)) / max(level, 1e-4);
    return mix(mapped, vec3(1.0), smoothstep(2.0, 7.0, level) * 0.8);
  }
`;
const OUTPUT = "#include <colorspace_fragment>";

// The dying star: its surface churns, splits and turns white before breakout.
const surfaceVertex = `
  precision highp sampler3D;
  uniform sampler3D noiseMap;
  uniform float stress, time;
  varying vec3 vDir, vNormalView, vView;
  void main() {
    vDir = normalize(position);
    float bulge = texture(noiseMap, vDir * 0.24 + time * 0.05).r - 0.5;
    vec4 view = modelViewMatrix * vec4(position * (1.0 + bulge * 0.22 * stress), 1.0);
    vNormalView = normalize(normalMatrix * normal);
    vView = normalize(-view.xyz);
    gl_Position = projectionMatrix * view;
  }
`;
const surfaceFragment = `
  precision highp sampler3D;
  uniform sampler3D noiseMap;
  uniform vec3 color;
  uniform float stress, time, fade;
  varying vec3 vDir, vNormalView, vView;
  ${COMPRESS}
  void main() {
    float cells = texture(noiseMap, vDir * 0.8 + time * 0.07).r;
    float fine = texture(noiseMap, vDir * 2.3 - time * 0.11).r;
    float crack = 1.0 - abs(2.0 * mix(cells, fine, 0.35) - 1.0);
    crack = pow(crack, mix(26.0, 5.0, stress));
    float facing = clamp(dot(normalize(vNormalView), normalize(vView)), 0.0, 1.0);
    vec3 base = mix(color, vec3(1.0, 0.7, 0.36), stress) * (0.35 + 0.9 * cells) * mix(0.35, 1.0, facing);
    vec3 hot = mix(vec3(1.0, 0.62, 0.25), vec3(0.92, 0.96, 1.0), stress);
    vec3 light = base * (1.0 + stress) + hot * crack * (0.15 + stress * 2.4) + hot * pow(stress, 5.0) * 1.6;
    gl_FragColor = vec4(compress(light * 1.4), fade);
    ${OUTPUT}
  }
`;

const cloudVertex = `
  varying vec3 vLocal, vCamera;
  void main() {
    vLocal = position;
    vCamera = (inverse(modelMatrix) * vec4(cameraPosition, 1.0)).xyz;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;
// Ray-marches the debris inside a unit sphere. The pattern is fixed in this
// sphere's space, so scaling the mesh expands every filament with the blast.
const cloudFragment = `
  precision highp sampler3D;
  uniform sampler3D noiseMap;
  uniform float heat, fade, time, seed;
  varying vec3 vLocal, vCamera;
  ${COMPRESS}
  // Turned off the noise grid's axes, which would otherwise square the outline.
  const mat3 TURN = mat3(0.36, 0.48, -0.8, -0.8, 0.6, 0.0, 0.48, 0.64, 0.6);

  void main() {
    vec3 ray = normalize(vLocal - vCamera);
    float along = dot(vCamera, ray);
    float inside = along * along - dot(vCamera, vCamera) + 1.0;
    if (inside <= 0.0 || fade <= 0.0) discard;
    float start = max(-along - sqrt(inside), 0.0);
    float stride = (-along + sqrt(inside) - start) / float(STEPS);
    // Offsetting each pixel's first step hides the banding of a coarse march.
    float jitter = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
    vec3 p = vCamera + ray * (start + stride * (0.25 + jitter * 0.5));
    vec3 light = vec3(0.0);
    float clear = 1.0;
    for (int i = 0; i < STEPS; i++) {
      float r = length(p);
      vec3 dir = p / max(r, 1e-3);
      // Fast and slow fingers of gas give the cloud its ragged outline.
      float lobes = texture(noiseMap, TURN * dir * 0.16 + seed * 2.3).r;
      float fingers = texture(noiseMap, TURN * dir * 0.7 + seed * 1.7).r;
      float q = r / (0.56 + 0.16 * lobes + 0.26 * fingers * fingers);
      if (q < 1.1) {
        float n = texture(noiseMap, TURN * p * 0.62 + seed + time * 0.006).r;
        float m = texture(noiseMap, p * 1.9 + n * 0.3 - seed).r;
        // Two sharp ridge patterns: broad sheets and the fine threads in them.
        float sheet = pow(1.0 - abs(2.0 * n - 1.0), 7.0);
        float thread = pow(1.0 - abs(2.0 * m - 1.0), 9.0);
        float shell = exp(-pow((q - 0.82) / 0.15, 2.0));
        float rim = exp(-pow((q - 1.0) / 0.045, 2.0)) * smoothstep(0.35, 0.75, n + fingers * 0.3);
        float core = exp(-q * q * 9.0);
        float web = sheet * 0.28 + thread * 0.45 + sheet * thread * 7.0;
        float gas = (shell + 0.16 * (1.0 - smoothstep(0.55, 0.95, q))) * (web + heat * 0.5);
        // Hydrogen red and sulphur orange threads, an oxygen teal edge, and a
        // pale blue centre lit by the new remnant.
        vec3 tint = mix(vec3(1.0, 0.1, 0.06), vec3(1.0, 0.5, 0.14), smoothstep(0.3, 0.8, lobes * 0.5 + thread * 0.7));
        tint = mix(tint, vec3(0.2, 0.6, 0.72), smoothstep(0.62, 0.8, texture(noiseMap, p * 0.45 - seed).r) * 0.75);
        tint = mix(tint, vec3(1.0, 0.86, 0.66), clamp(heat * 1.1 - q * 0.3, 0.0, 1.0));
        vec3 glow = tint * gas * 3.6
          + vec3(0.12, 0.6, 0.76) * rim * 0.9
          + mix(vec3(0.24, 0.38, 0.9), vec3(1.0, 0.9, 0.75), heat) * core * (0.5 + heat * 5.0);
        light += clear * glow * (1.0 + heat * 1.6) * stride;
        clear *= exp(-(gas * 3.0 + shell * 0.9) * stride);
      }
      p += ray * stride;
    }
    gl_FragColor = vec4(compress(light * 1.5) * fade, (1.0 - clear) * 0.85 * fade);
    ${OUTPUT}
  }
`;

const planeVertex = `
  varying vec2 vPlane;
  void main() {
    vPlane = position.xy;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;
const flashFragment = `
  varying vec2 vPlane;
  uniform float flash;
  void main() {
    float d = length(vPlane);
    float edge = pow(max(1.0 - d, 0.0), 2.0);
    float glow = 0.014 / (d * d + 0.01) * edge + exp(-d * 9.0) * 0.6 * edge;
    vec2 a = abs(vPlane);
    float spikes = exp(-a.y * 130.0) * exp(-a.x * 3.4) + exp(-a.x * 170.0) * exp(-a.y * 6.5) * 0.6;
    vec3 tint = mix(vec3(1.0, 0.55, 0.24), vec3(0.86, 0.93, 1.0), clamp(flash * 1.5 - d * 0.8, 0.0, 1.0));
    vec3 light = tint * (glow + spikes * edge) * flash * 1.7;
    gl_FragColor = vec4(1.0 - exp(-light), 1.0);
    ${OUTPUT}
  }
`;
// A thin hollow sphere of light looks brightest where the line of sight grazes it.
const blastFragment = `
  precision highp sampler3D;
  uniform sampler3D noiseMap;
  varying vec2 vPlane;
  uniform float strength;
  void main() {
    float d = length(vPlane) / 0.96;
    vec2 dir = vPlane / max(length(vPlane), 1e-4);
    float broken = texture(noiseMap, vec3(dir * 0.55, 0.3)).r;
    broken = smoothstep(0.25, 0.8, broken);
    float rim = pow(clamp(d, 0.0, 1.0), 26.0) * (1.0 - smoothstep(0.985, 1.03, d));
    float veil = pow(clamp(d, 0.0, 1.0), 3.0) * (1.0 - smoothstep(0.97, 1.0, d)) * 0.09;
    gl_FragColor = vec4(mix(vec3(0.42, 0.78, 0.95), vec3(1.0, 0.94, 0.85), rim), (rim * (0.15 + broken) + veil) * strength);
    ${OUTPUT}
  }
`;

// Sparks (points) and streaks (lines) share one motion law on the GPU.
const debrisVertex = `
  attribute vec3 launch;
  attribute vec2 trait; // size or 0, tail (0 head, 1 tail end)
  uniform float age, span, pixels, reach;
  varying float vLife, vHue;
  void main() {
    float speed = length(launch);
    float t = max(age * (1.0 - trait.y * 0.2), 0.0) / span;
    vec3 p = launch / speed * (0.7 + reach * speed * pow(t, 0.5));
    vec4 view = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * view;
    gl_PointSize = clamp(trait.x * length(modelMatrix[0].xyz) * pixels / -view.z, 1.0, 22.0);
    vHue = clamp(speed - t * 0.9, 0.0, 1.0);
    vLife = (1.0 - smoothstep(0.1, 0.35 + speed * 0.5, t)) * (1.0 - trait.y);
  }
`;
const debrisFragment = `
  varying float vLife, vHue;
  uniform float strength;
  void main() {
    float shape = 1.0;
    #ifdef SPARK
      shape = pow(max(0.0, 1.0 - length(gl_PointCoord - 0.5) * 2.0), 2.0);
    #endif
    gl_FragColor = vec4(mix(vec3(1.0, 0.38, 0.13), vec3(1.0, 0.92, 0.78), vHue), shape * vLife * strength);
    ${OUTPUT}
  }
`;

function debrisAttributes(count, tails) {
  const per = tails ? 2 : 1;
  const launch = new Float32Array(count * per * 3), trait = new Float32Array(count * per * 2);
  for (let i = 0; i < count; i++) {
    const y = 1 - (2 * (i + 0.5)) / count, angle = i * 2.399963, s = Math.sqrt(1 - y * y);
    const scatter = ((i * 73) % 101) / 101, speed = 0.35 + 0.65 * scatter ** 1.6;
    for (let k = 0; k < per; k++) {
      launch.set([
        s * Math.cos(angle) * speed, y * speed, s * Math.sin(angle) * speed,
      ], (i * per + k) * 3);
      trait.set([tails ? 0 : 0.03 + (((i * 31) % 67) / 67) * 0.09, k], (i * per + k) * 2);
    }
  }
  return { launch, trait, origin: new Float32Array(count * per * 3) };
}

const shared = { transparent: true, depthWrite: false };
const additive = { ...shared, blending: THREE.AdditiveBlending };

/**
 * A core-collapse supernova. All lengths are in star radii; the root group is
 * scaled by the star's display radius.
 */
export default function Supernova({ effect, engine, compressed, mapPosition, quality, reduced, lightBase }) {
  const root = useRef(), surface = useRef(), cloud = useRef(), flash = useRef(), blast = useRef(), light = useRef();
  const level = QUALITY[quality] || QUALITY.medium;

  const materials = useMemo(() => {
    const noiseMap = { value: getNoise() };
    return {
      surface: new THREE.ShaderMaterial({
        vertexShader: surfaceVertex, fragmentShader: surfaceFragment, transparent: true,
        uniforms: {
          noiseMap, color: { value: new THREE.Color(effect.color || "#fa583c") },
          stress: { value: 0 }, time: { value: 0 }, fade: { value: 1 },
        },
      }),
      cloud: new THREE.ShaderMaterial({
        vertexShader: cloudVertex, fragmentShader: cloudFragment, ...shared,
        defines: { STEPS: level.steps },
        uniforms: {
          noiseMap, heat: { value: 0 }, fade: { value: 0 }, time: { value: 0 },
          seed: { value: (effect.id * 0.377) % 1 },
        },
        // Back faces keep the cloud visible when the camera is inside it.
        side: THREE.BackSide,
        blending: THREE.CustomBlending,
        blendSrc: THREE.OneFactor,
        blendDst: THREE.OneMinusSrcAlphaFactor,
      }),
      flash: new THREE.ShaderMaterial({
        vertexShader: planeVertex, fragmentShader: flashFragment, ...additive,
        uniforms: { flash: { value: 0 } },
      }),
      blast: new THREE.ShaderMaterial({
        vertexShader: planeVertex, fragmentShader: blastFragment, ...additive,
        uniforms: { noiseMap, strength: { value: 0 } },
      }),
      ...Object.fromEntries(["sparks", "streaks"].map((name) => [name, new THREE.ShaderMaterial({
        vertexShader: debrisVertex, fragmentShader: debrisFragment, ...additive,
        defines: name === "sparks" ? { SPARK: 1 } : {},
        uniforms: {
          age: { value: 0 }, pixels: { value: 800 }, strength: { value: 0 },
          span: { value: (SUPERNOVA_DURATION_MS - SUPERNOVA_BREAKOUT_MS) / 1000 },
          reach: { value: name === "sparks" ? 5.2 : 6.4 },
        },
      })])),
    };
  }, [effect.id, effect.color, level]);
  useEffect(() => () => Object.values(materials).forEach((m) => m.dispose()), [materials]);

  const sparks = useMemo(() => debrisAttributes(level.sparks, false), [level]);
  const streaks = useMemo(() => debrisAttributes(level.streaks, true), [level]);

  useFrame(({ gl, camera }) => {
    if (!root.current) return;
    const age = Date.now() - effect.at;
    const since = Math.max(0, age - SUPERNOVA_BREAKOUT_MS);
    const seconds = since / 1000;
    const remnant = engine.getBody(effect.remnantId);
    root.current.position.set(...mapPosition(remnant?.position || effect.position, compressed));
    root.current.visible = age < SUPERNOVA_DURATION_MS;

    const ending = 1 - THREE.MathUtils.smoothstep(age, SUPERNOVA_DURATION_MS * 0.62, SUPERNOVA_DURATION_MS - 100);
    if (reduced) {
      // No flash or motion: the finished cloud simply fades in and out.
      surface.current.visible = flash.current.visible = blast.current.visible = false;
      cloud.current.scale.setScalar(4.2);
      materials.cloud.uniforms.heat.value = 0.06;
      materials.cloud.uniforms.fade.value = THREE.MathUtils.smoothstep(age, 0, 1800) * ending;
      light.current.intensity = lightBase * ending;
      return;
    }

    const stress = THREE.MathUtils.clamp(age / SUPERNOVA_BREAKOUT_MS, 0, 1);
    // The envelope sags as its core falls away, then is thrown outwards.
    const sag = 1 - 0.14 * THREE.MathUtils.smoothstep(stress, 0.35, 0.92);
    surface.current.visible = seconds < 0.3;
    materials.surface.depthWrite = since === 0;
    surface.current.scale.setScalar((effect.starRadius / effect.radius) * (sag + seconds * 2.4));
    materials.surface.uniforms.stress.value = stress * stress;
    materials.surface.uniforms.time.value = age / 1000;
    materials.surface.uniforms.fade.value = 1 - THREE.MathUtils.smoothstep(seconds, 0, 0.3);

    // Hidden parts stay in the scene at a tiny size, so their shaders compile
    // during the build-up and not at the moment of the flash.
    const started = since > 0;
    cloud.current.scale.setScalar(started ? supernovaRadius(age) * 1.2 : 1e-3);
    materials.cloud.uniforms.heat.value = Math.exp(-seconds / 1.5);
    materials.cloud.uniforms.fade.value = started ? THREE.MathUtils.smoothstep(seconds, 0, 0.3) * ending : 0.001;
    materials.cloud.uniforms.time.value = seconds;

    const brightness = supernovaFlash(age);
    flash.current.quaternion.copy(camera.quaternion);
    flash.current.scale.setScalar(9);
    materials.flash.uniforms.flash.value = brightness;

    blast.current.quaternion.copy(camera.quaternion);
    blast.current.scale.setScalar(started ? 1 + 8 * (1 - Math.exp(-seconds / 1.3)) : 1e-3);
    materials.blast.uniforms.strength.value = started ? 0.95 * Math.exp(-seconds / 0.95) * (1 - THREE.MathUtils.smoothstep(seconds, 2.5, 4.5)) : 0;

    const pixels = gl.domElement.height * camera.projectionMatrix.elements[5] * 0.5;
    for (const name of ["sparks", "streaks"]) {
      const u = materials[name].uniforms;
      u.age.value = seconds;
      u.pixels.value = pixels;
      u.strength.value = started ? (name === "sparks" ? 1 : 0.6) : 0;
    }
    light.current.intensity = lightBase * (1 - stress * 0.2 + brightness * 5) * ending;
  });

  return (
    <group ref={root} scale={effect.radius}>
      <mesh ref={surface} material={materials.surface} raycast={noRaycast} renderOrder={3}>
        <sphereGeometry args={[1, 64, 40]} />
      </mesh>
      <mesh ref={cloud} material={materials.cloud} raycast={noRaycast} frustumCulled={false} renderOrder={5}>
        <sphereGeometry args={[1.02, 48, 32]} />
      </mesh>
      {!reduced && (
        <>
          {[["sparks", sparks], ["streaks", streaks]].map(([name, data]) => {
            const geometry = (
              <bufferGeometry>
                <bufferAttribute attach="attributes-position" args={[data.origin, 3]} />
                <bufferAttribute attach="attributes-launch" args={[data.launch, 3]} />
                <bufferAttribute attach="attributes-trait" args={[data.trait, 2]} />
              </bufferGeometry>
            );
            const props = { material: materials[name], raycast: noRaycast, frustumCulled: false, renderOrder: 6 };
            return name === "sparks"
              ? <points key={name} {...props}>{geometry}</points>
              : <lineSegments key={name} {...props}>{geometry}</lineSegments>;
          })}
        </>
      )}
      <mesh ref={blast} material={materials.blast} raycast={noRaycast} frustumCulled={false} renderOrder={7}>
        <planeGeometry args={[2, 2]} />
      </mesh>
      <mesh ref={flash} material={materials.flash} raycast={noRaycast} frustumCulled={false} renderOrder={8}>
        <planeGeometry args={[2, 2]} />
      </mesh>
      <pointLight ref={light} color="#ffe2bd" intensity={lightBase} decay={0.3} distance={100} />
    </group>
  );
}
