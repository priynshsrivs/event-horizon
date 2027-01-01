import React, { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { FLARE_DURATION_MS, flareEnvelope } from "./effectTiming.js";

const noRaycast = () => null;

const noise = `
  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
               mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
  }
`;

const planeVertex = `
  varying vec2 vPlane;
  void main() {
    vPlane = position.xy;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

// Brightest at the limb and exactly zero before the edge of the plane, so the
// glow can never show an outline.
const coronaFragment = `
  varying vec2 vPlane;
  uniform vec3 color;
  uniform float strength, extent, time;
  ${noise}
  void main() {
    float d = length(vPlane) * extent;
    float outside = max(d - 1.0, 0.0);
    vec2 dir = vPlane / max(length(vPlane), 1e-4);
    float rays = noise(dir * 5.0 + time * 0.03) * 0.6 + noise(dir * 13.0 - time * 0.05) * 0.4;
    float inner = exp(-outside * 5.5) * 0.85;
    float outer = exp(-outside * 1.7) * (0.16 + rays * 0.16);
    float fade = 1.0 - smoothstep(0.45, 1.0, d / extent);
    vec3 tint = mix(color, vec3(1.0, 0.93, 0.78), exp(-outside * 9.0) * 0.6);
    gl_FragColor = vec4(tint, (inner + outer) * fade * strength);
  }
`;

/**
 * Soft glow around a star. The plane passes through the star's centre, so the
 * star itself and any planet in front of it cover the glow normally.
 */
export function Corona({ radius, color = "#ffae5c", extent = 3.4, strength = 1, envelope, reduced = false }) {
  const mesh = useRef();
  const uniforms = useMemo(
    () => ({
      color: { value: new THREE.Color(color) },
      strength: { value: envelope ? 0 : strength },
      extent: { value: extent },
      time: { value: 0 },
    }),
    [color, extent, strength, envelope],
  );
  useFrame(({ camera, clock }) => {
    mesh.current?.lookAt(camera.position);
    if (!reduced) uniforms.time.value = clock.elapsedTime;
    if (envelope) uniforms.strength.value = strength * envelope.current;
  });
  return (
    <mesh ref={mesh} scale={radius * extent} raycast={noRaycast} renderOrder={4}>
      <planeGeometry args={[2, 2]} />
      <shaderMaterial
        // Passed to the constructor so the animated uniforms keep their identity.
        args={[{ vertexShader: planeVertex, fragmentShader: coronaFragment, uniforms: uniforms }]}
        transparent
        depthWrite={false}
        side={THREE.DoubleSide}
        blending={THREE.AdditiveBlending}
      />
    </mesh>
  );
}

const limbVertex = `
  varying vec3 vNormalView;
  varying vec3 vView;
  void main() {
    vec4 view = modelViewMatrix * vec4(position, 1.0);
    vNormalView = normalize(normalMatrix * normal);
    vView = normalize(-view.xyz);
    gl_Position = projectionMatrix * view;
  }
`;
const limbFragment = `
  varying vec3 vNormalView;
  varying vec3 vView;
  uniform vec3 color;
  void main() {
    float facing = clamp(dot(normalize(vNormalView), normalize(vView)), 0.0, 1.0);
    gl_FragColor = vec4(color, pow(1.0 - facing, 2.2) * 0.72);
  }
`;

/** Stars look darker and redder towards the edge; this makes them read as round. */
export function LimbDarkening({ radius, color }) {
  const uniforms = useMemo(
    () => ({ color: { value: new THREE.Color(color).multiplyScalar(0.3) } }),
    [color],
  );
  return (
    <mesh raycast={noRaycast} renderOrder={3}>
      <sphereGeometry args={[radius * 1.004, 64, 40]} />
      <shaderMaterial
        // Passed to the constructor so the animated uniforms keep their identity.
        args={[{ vertexShader: limbVertex, fragmentShader: limbFragment, uniforms: uniforms }]}
        transparent
        depthWrite={false}
      />
    </mesh>
  );
}

// `rise` lifts each loop off the surface while its feet stay anchored.
const loopVertex = `
  uniform float radius, rise;
  varying vec2 vUv;
  varying float vFacing;
  void main() {
    vUv = uv;
    float height = length(position) / radius - 1.0;
    vec3 lifted = normalize(position) * radius * (1.0 + height * rise);
    vec4 view = modelViewMatrix * vec4(lifted, 1.0);
    vFacing = abs(dot(normalize(normalMatrix * normal), normalize(-view.xyz)));
    gl_Position = projectionMatrix * view;
  }
`;
const loopFragment = `
  varying vec2 vUv;
  varying float vFacing;
  uniform float strength, time, seed;
  ${noise}
  void main() {
    float flow = noise(vec2(vUv.x * 14.0 - time * 1.6 + seed, seed));
    float feet = 1.0 - sin(vUv.x * 3.14159);
    vec3 tint = mix(vec3(1.0, 0.34, 0.1), vec3(1.0, 0.86, 0.58), clamp(feet * 0.7 + flow * 0.45, 0.0, 1.0));
    gl_FragColor = vec4(tint, pow(vFacing, 1.6) * (0.35 + flow * 0.9) * strength);
  }
`;

const ejectaVertex = `
  attribute vec3 launch;
  attribute float size;
  uniform float radius, progress, pixels;
  varying float vFade;
  void main() {
    float speed = length(launch);
    float travel = 1.02 + speed * progress * 2.1;
    vec4 view = modelViewMatrix * vec4(launch / speed * radius * travel, 1.0);
    gl_Position = projectionMatrix * view;
    gl_PointSize = clamp(size * radius * pixels / -view.z, 1.0, 26.0);
    vFade = 1.0 - smoothstep(0.35, 1.0, progress);
  }
`;
const ejectaFragment = `
  varying float vFade;
  uniform float strength;
  void main() {
    float d = length(gl_PointCoord - 0.5) * 2.0;
    gl_FragColor = vec4(1.0, 0.62, 0.3, pow(max(0.0, 1.0 - d), 2.0) * vFade * strength);
  }
`;

function loopGeometry(radius, index) {
  const spread = 0.22 + (index % 4) * 0.075;
  const height = 0.22 + ((index * 5) % 7) * 0.075;
  const tilt = (index - 3) * 0.1;
  const points = Array.from({ length: 33 }, (_, i) => {
    const t = i / 32;
    const angle = THREE.MathUtils.lerp(-spread, spread, t);
    const r = radius * (0.995 + Math.sin(Math.PI * t) * height);
    return new THREE.Vector3(Math.sin(angle) * r, Math.cos(angle) * r, 0)
      .applyAxisAngle(new THREE.Vector3(1, 0, 0), tilt)
      .applyAxisAngle(new THREE.Vector3(0, 1, 0), index * 0.13);
  });
  return new THREE.TubeGeometry(
    new THREE.CatmullRomCurve3(points), 48, radius * (index % 3 ? 0.011 : 0.018), 8,
  );
}

/** An arcade of magnetic loops with ejecta, anchored to the star's surface. */
export function SolarFlare({ effect, engine, compressed, mapPosition, quality, reduced }) {
  const root = useRef();
  const started = useRef(performance.now());
  const envelope = useRef(0);
  const radius = effect.radius || 0.25;
  const loops = useMemo(
    () => Array.from({ length: quality === "low" ? 4 : 7 }, (_, i) => loopGeometry(radius, i)),
    [radius, quality],
  );
  useEffect(() => () => loops.forEach((geometry) => geometry.dispose()), [loops]);

  const loopUniforms = useMemo(
    () => loops.map((_, i) => ({
      radius: { value: radius }, rise: { value: 0 }, strength: { value: 0 },
      time: { value: 0 }, seed: { value: i * 3.7 },
    })),
    [loops, radius],
  );
  const [launch, size, origin] = useMemo(() => {
    const count = 320;
    const directions = new Float32Array(count * 3), sizes = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      const u = (i + 0.5) / count, angle = i * 2.399963, lean = Math.sqrt(u) * 0.42;
      const speed = 0.12 + ((i * 37) % 101) / 101 * 0.88;
      directions.set([
        Math.sin(lean) * Math.cos(angle) * speed,
        Math.cos(lean) * speed,
        Math.sin(lean) * Math.sin(angle) * speed,
      ], i * 3);
      sizes[i] = 0.02 + ((i * 53) % 97) / 97 * 0.05;
    }
    return [directions, sizes, new Float32Array(count * 3)];
  }, []);
  const ejectaUniforms = useMemo(
    () => ({ radius: { value: radius }, progress: { value: 0 }, pixels: { value: 800 }, strength: { value: 0 } }),
    [radius],
  );

  useFrame(({ gl, camera }) => {
    if (!root.current) return;
    const age = performance.now() - started.current;
    const progress = THREE.MathUtils.clamp(age / FLARE_DURATION_MS, 0, 1);
    envelope.current = reduced ? 0 : flareEnvelope(age);
    root.current.visible = envelope.current > 0;
    const star = engine.getBody(effect.bodyId);
    root.current.position.set(...mapPosition(star?.position || effect.position, compressed));
    const rise = 1 - Math.pow(1 - progress, 3);
    loopUniforms.forEach((uniform) => {
      uniform.rise.value = 0.25 + rise;
      uniform.strength.value = envelope.current * 1.5;
      uniform.time.value = age / 1000;
    });
    ejectaUniforms.progress.value = rise;
    ejectaUniforms.strength.value = envelope.current * 1.3;
    ejectaUniforms.pixels.value = gl.domElement.height * camera.projectionMatrix.elements[5] * 0.5;
  });

  return (
    <group ref={root} visible={false}>
      <group rotation={effect.rotation || [0, 0, 0]}>
        {loops.map((geometry, i) => (
          <mesh key={i} geometry={geometry} raycast={noRaycast} frustumCulled={false} renderOrder={6}>
            <shaderMaterial
        // Passed to the constructor so the animated uniforms keep their identity.
        args={[{ vertexShader: loopVertex, fragmentShader: loopFragment, uniforms: loopUniforms[i] }]}
              transparent
              depthWrite={false}
              blending={THREE.AdditiveBlending}
            />
          </mesh>
        ))}
        {quality !== "low" && (
          <points raycast={noRaycast} frustumCulled={false} renderOrder={6}>
            <bufferGeometry>
              <bufferAttribute attach="attributes-position" args={[origin, 3]} />
              <bufferAttribute attach="attributes-launch" args={[launch, 3]} />
              <bufferAttribute attach="attributes-size" args={[size, 1]} />
            </bufferGeometry>
            <shaderMaterial
        // Passed to the constructor so the animated uniforms keep their identity.
        args={[{ vertexShader: ejectaVertex, fragmentShader: ejectaFragment, uniforms: ejectaUniforms }]}
              transparent
              depthWrite={false}
              blending={THREE.AdditiveBlending}
            />
          </points>
        )}
      </group>
      <Corona radius={radius} color="#ff9a4a" extent={3} strength={0.45} envelope={envelope} reduced={reduced} />
    </group>
  );
}
