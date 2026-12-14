"use client";

import * as React from "react";
import type * as T from "three";

// A realistic 3D city: a downtown of towers thinning out to low-rise blocks,
// parks, streets with lane markings, traffic (cars, autos, scooters, buses)
// with head- and taillights, and streetlights.
//   night: lit windows that switch on and off, sodium street light pools,
//          aviation lights, stars, moon and bloom.
//   day:   glass and concrete facades, sun shadows, sky haze.
// Interaction is calm: the camera drifts with the mouse, a click on the city
// flies there, and typing anywhere livens the traffic. three.js loads lazily;
// without WebGL nothing is drawn and the page keeps its CSS background.

export type CityVariant = "night" | "day";
type Quality = "high" | "low";

const STEP = 2.3; // block pitch
const ROAD = 0.62; // road width (centred on k * STEP)
const WALK = 0.1; // sidewalk width
const INNER = STEP - ROAD - 2 * WALK; // buildable width of a block

const Q = {
  high: { outer: 17, cars: 300, lamps: 11, dpr: 1.5, fps: 60, shadow: 2048 },
  low: { outer: 14, cars: 170, lamps: 8, dpr: 1, fps: 30, shadow: 1024 },
} as const;

const LOOK = {
  night: { top: 0x02040b, horizon: 0x1b2238, glow: 0x5a3a24, fog: 0.018, exposure: 1.05 },
  day: { top: 0x5d8fc9, horizon: 0xd9e2ea, glow: 0xffffff, fog: 0.03, exposure: 1.0 },
} as const;

const CONCRETE = [0xcfc7b9, 0xbdb4a4, 0xaeb2b8, 0x9da2a9, 0xd9d2c4, 0xc4b8a2, 0x92989f, 0xb7a58c, 0xa89784];
const GLASS = [0x7f9bb2, 0x6a8296, 0x93a9bb, 0x5b6e7e, 0x87a0a8];
const CAR_DAY = [0xf5f5f5, 0xc9ccd1, 0x1d1f24, 0x8a8f96, 0xb3261e, 0x2b4c7e, 0xe8e2d0, 0x3d6b4a];
const INTERACTIVE = "a,button,input,textarea,select,label,summary,[role=button],[role=menu],[role=dialog],.surface,.bento-tile,[data-login-card],[data-no-pulse],.zf";

// Same city every visit.
function rng(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function canvasTexture(THREE: typeof T, size: number, draw: (g: CanvasRenderingContext2D, s: number) => void, srgb = true) {
  const c = document.createElement("canvas");
  c.width = c.height = size;
  draw(c.getContext("2d")!, size);
  const tex = new THREE.CanvasTexture(c);
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// One block tile: road edges (half a road on each side), sidewalk, lot.
function streetTile(THREE: typeof T, night: boolean, maxAniso: number) {
  const tex = canvasTexture(THREE, 512, (g, s) => {
    const px = s / STEP;
    const half = (ROAD / 2) * px;
    const walk = WALK * px;
    g.fillStyle = night ? "#0b0c10" : "#3a3d43"; // asphalt
    g.fillRect(0, 0, s, s);
    // asphalt grain
    for (let i = 0; i < 2500; i++) {
      g.fillStyle = night ? `rgba(255,255,255,${Math.random() * 0.025})` : `rgba(255,255,255,${Math.random() * 0.05})`;
      g.fillRect(Math.random() * s, Math.random() * s, 2, 2);
    }
    g.fillStyle = night ? "#17181d" : "#a9a69f"; // sidewalk
    g.fillRect(half, half, s - 2 * half, s - 2 * half);
    g.fillStyle = night ? "#101116" : "#c2bdb3"; // lot / plaza
    g.fillRect(half + walk, half + walk, s - 2 * (half + walk), s - 2 * (half + walk));
    // centre lines (dashed) on the tile edges = road centres
    g.fillStyle = night ? "#3b3a2c" : "#e9e4c8";
    for (let x = half + 8; x < s - half - 8; x += 26) {
      g.fillRect(x, 0, 14, 2);
      g.fillRect(x, s - 2, 14, 2);
      g.fillRect(0, x, 2, 14);
      g.fillRect(s - 2, x, 2, 14);
    }
    // stop lines + zebra crossings near each intersection
    g.fillStyle = night ? "#2a2a26" : "#e6e6e0";
    for (let k = 0; k < 6; k++) {
      const o = 4 + k * 8;
      g.fillRect(o, half + 2, 5, 12); // left road, crossing at top
      g.fillRect(o, s - half - 14, 5, 12);
      g.fillRect(s - o - 5, half + 2, 5, 12);
      g.fillRect(s - o - 5, s - half - 14, 5, 12);
      g.fillRect(half + 2, o, 12, 5);
      g.fillRect(s - half - 14, o, 12, 5);
      g.fillRect(half + 2, s - o - 5, 12, 5);
      g.fillRect(s - half - 14, s - o - 5, 12, 5);
    }
  });
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = maxAniso;
  return tex;
}

function glowTexture(THREE: typeof T) {
  return canvasTexture(
    THREE,
    128,
    (g, s) => {
      const r = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
      r.addColorStop(0, "rgba(255,255,255,1)");
      r.addColorStop(0.35, "rgba(255,255,255,0.35)");
      r.addColorStop(1, "rgba(255,255,255,0)");
      g.fillStyle = r;
      g.fillRect(0, 0, s, s);
    },
    false,
  );
}

// Buildings: windows are drawn in the shader from world position, so every
// building has real-size floors and windows whatever its shape.
function buildingMaterial(THREE: typeof T, night: boolean, uniforms: { uTime: { value: number } }) {
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.85, metalness: 0.02, envMapIntensity: night ? 0.12 : 0.22 });
  mat.customProgramCacheKey = () => `zenflo-buildings-${night ? "n" : "d"}`;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uniforms.uTime;
    shader.uniforms.uNight = { value: night ? 1 : 0 };
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nattribute float aSeed;\nvarying vec3 vWPos;\nvarying vec3 vWNorm;\nvarying float vSeed;")
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        vec4 zWp = modelMatrix * instanceMatrix * vec4(transformed, 1.0);
        vWPos = zWp.xyz;
        vWNorm = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * objectNormal);
        vSeed = aSeed;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        uniform float uTime;
        uniform float uNight;
        varying vec3 vWPos;
        varying vec3 vWNorm;
        varying float vSeed;
        float zHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        vec3 zWindows(out vec2 id) {
          float wall = 1.0 - step(0.5, abs(vWNorm.y));
          float horiz = abs(vWNorm.x) > 0.5 ? vWPos.z : vWPos.x;
          float style = fract(vSeed * 7.13);
          float floorH = 0.16;
          float winW = mix(0.12, 0.2, style);
          vec2 cell = vec2(horiz / winW, vWPos.y / floorH);
          id = floor(cell);
          vec2 f = fract(cell);
          float ground = 1.0 - step(floorH * 1.2, vWPos.y);
          float curtain = step(0.72, style);
          float wx = mix(0.24, 0.05, curtain);
          float wy = mix(0.26, 0.1, curtain);
          float m = step(wx, f.x) * step(f.x, 1.0 - wx) * step(wy, f.y) * step(f.y, 1.0 - wy);
          float shop = step(0.04, f.x) * step(f.x, 0.96) * step(0.12, f.y) * step(f.y, 0.8);
          m = mix(m, shop, ground);
          // Far away, windows get smaller than a pixel: fade to their average
          // coverage instead of sparkling.
          float fw = max(fwidth(cell.x), fwidth(cell.y));
          float aa = smoothstep(0.3, 0.9, fw);
          m = mix(m, (1.0 - 2.0 * wx) * (1.0 - 2.0 * wy), aa);
          m *= wall * step(0.0, vSeed);
          return vec3(m, ground, aa);
        }`,
      )
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
        vec2 zId;
        vec3 zW = zWindows(zId);
        float zR = zHash(zId + vSeed * 31.7);
        diffuseColor.rgb *= mix(0.5, 1.0, smoothstep(0.0, 0.9, vWPos.y));
        diffuseColor.rgb *= mix(1.0, 0.22, uNight);
        vec3 zGlassDay = mix(vec3(0.14, 0.19, 0.25), vec3(0.36, 0.45, 0.53), zR);
        diffuseColor.rgb = mix(diffuseColor.rgb, zGlassDay, zW.x * (1.0 - uNight) * 0.9);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.025, 0.03, 0.045), zW.x * uNight);
        if (abs(vWNorm.y) > 0.5) diffuseColor.rgb *= 0.78;`,
      )
      .replace(
        "#include <roughnessmap_fragment>",
        `#include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor, 0.12, zW.x);`,
      )
      .replace(
        "#include <metalnessmap_fragment>",
        `#include <metalnessmap_fragment>
        metalnessFactor = mix(metalnessFactor, 0.55, zW.x * (1.0 - uNight));`,
      )
      .replace(
        "#include <emissivemap_fragment>",
        `#include <emissivemap_fragment>
        float zSlot = floor(uTime * 0.03 + zR * 50.0);
        float zOn = step(mix(0.7, 0.5, zW.y), zHash(zId * 1.37 + vSeed + zSlot * 0.0131));
        zOn = mix(zOn, 0.3, zW.z);
        vec3 zWarm = mix(vec3(1.0, 0.66, 0.36), vec3(1.0, 0.84, 0.6), zHash(zId + 3.1));
        vec3 zCool = vec3(0.6, 0.78, 1.0);
        vec3 zCol = mix(zWarm, zCool, step(0.8, zHash(zId * 2.3 + vSeed)));
        float zBright = (0.3 + 0.7 * zHash(zId + 9.2)) * (1.0 - zW.y * 0.45);
        totalEmissiveRadiance += zW.x * zOn * zCol * zBright * uNight * 2.0;`,
      );
  };
  return mat;
}

function skyMaterial(THREE: typeof T, v: CityVariant) {
  const L = LOOK[v];
  return new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: { uTop: { value: new THREE.Color(L.top) }, uHorizon: { value: new THREE.Color(L.horizon) }, uGlow: { value: new THREE.Color(L.glow) } },
    vertexShader: "varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    fragmentShader: `uniform vec3 uTop; uniform vec3 uHorizon; uniform vec3 uGlow; varying vec3 vDir;
      void main(){
        float h = clamp(vDir.y, 0.0, 1.0);
        vec3 c = mix(uHorizon, uTop, pow(h, 0.5));
        c = mix(c, uGlow, pow(1.0 - h, 10.0) * 0.35);
        gl_FragColor = vec4(c, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}

export function CityScene({ variant = "night", quality = "high", className }: { variant?: CityVariant; quality?: Quality; className?: string }) {
  const host = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    const el = host.current;
    if (!el) return;
    let disposed = false;
    let cleanup = () => {};

    (async () => {
      const night = variant === "night";
      const cfg = Q[quality];
      const look = LOOK[variant];
      const THREE = await import("three");
      const [{ RoomEnvironment }, post] = await Promise.all([
        import("three/examples/jsm/environments/RoomEnvironment.js"),
        night
          ? Promise.all([
              import("three/examples/jsm/postprocessing/EffectComposer.js"),
              import("three/examples/jsm/postprocessing/RenderPass.js"),
              import("three/examples/jsm/postprocessing/UnrealBloomPass.js"),
              import("three/examples/jsm/postprocessing/OutputPass.js"),
            ])
          : Promise.resolve(null),
      ]);
      if (disposed) return;

      let renderer: T.WebGLRenderer;
      try {
        renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: quality === "high" ? "high-performance" : "low-power" });
      } catch {
        return; // no WebGL
      }
      const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, cfg.dpr));
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = look.exposure;
      if (!night) {
        renderer.shadowMap.enabled = true;
        renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      }
      renderer.domElement.style.cssText = "width:100%;height:100%;display:block;opacity:0;transition:opacity 1.4s ease";
      el.appendChild(renderer.domElement);
      const maxAniso = renderer.capabilities.getMaxAnisotropy();
      const rand = rng(20261211);
      const disposables: { dispose: () => void }[] = [];
      const keep = <X extends { dispose: () => void }>(x: X) => (disposables.push(x), x);

      const scene = new THREE.Scene();
      scene.fog = new THREE.FogExp2(look.horizon, look.fog);
      const pmrem = keep(new THREE.PMREMGenerator(renderer));
      const room = new RoomEnvironment();
      const env = keep(pmrem.fromScene(room, 0.04).texture);
      room.dispose();
      if (!night) scene.environment = env;
      const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 400);

      // ----- Sky -----
      const sky = new THREE.Mesh(keep(new THREE.SphereGeometry(300, 32, 16)), keep(skyMaterial(THREE, variant)));
      sky.renderOrder = -1;
      scene.add(sky);
      const glowTex = keep(glowTexture(THREE));
      if (night) {
        const starPos: number[] = [];
        for (let i = 0; i < 1400; i++) {
          const th = rand() * Math.PI * 2;
          const y = 0.12 + rand() * 0.88;
          const r = Math.sqrt(1 - y * y);
          starPos.push(Math.cos(th) * r * 280, y * 280, Math.sin(th) * r * 280);
        }
        const starGeo = keep(new THREE.BufferGeometry());
        starGeo.setAttribute("position", new THREE.Float32BufferAttribute(starPos, 3));
        scene.add(new THREE.Points(starGeo, keep(new THREE.PointsMaterial({ color: 0xcfd8ff, size: 1.3, sizeAttenuation: false, transparent: true, opacity: 0.75, fog: false }))));
        const moon = new THREE.Sprite(keep(new THREE.SpriteMaterial({ map: glowTex, color: 0xe8eeff, fog: false, depthWrite: false, toneMapped: false })));
        moon.position.set(-120, 120, -200);
        moon.scale.setScalar(26);
        scene.add(moon);
        const disc = new THREE.Mesh(keep(new THREE.CircleGeometry(3.2, 48)), keep(new THREE.MeshBasicMaterial({ color: 0xf4f6ff, fog: false, toneMapped: false })));
        disc.position.copy(moon.position);
        disc.lookAt(0, 0, 0);
        scene.add(disc);
      }

      // ----- Lights -----
      let sun: T.DirectionalLight | null = null;
      if (night) {
        scene.add(new THREE.HemisphereLight(0x2a3a66, 0x4a2a12, 0.7));
        const moonLight = new THREE.DirectionalLight(0x9fb4ff, 0.35);
        moonLight.position.set(-30, 40, -50);
        scene.add(moonLight);
      } else {
        scene.add(new THREE.HemisphereLight(0xcfe0ff, 0x8a8070, 0.9));
        sun = new THREE.DirectionalLight(0xfff1dc, 3.6);
        sun.castShadow = true;
        sun.shadow.mapSize.set(cfg.shadow, cfg.shadow);
        const ext = 9 * STEP;
        Object.assign(sun.shadow.camera, { left: -ext, right: ext, top: ext, bottom: -ext, near: 5, far: 120 });
        sun.shadow.camera.updateProjectionMatrix();
        sun.shadow.bias = -0.0005;
        sun.shadow.normalBias = 0.02;
        scene.add(sun, sun.target);
      }

      // ----- Ground: streets -----
      const span = 2 * cfg.outer * STEP;
      const tile = keep(streetTile(THREE, night, maxAniso));
      tile.repeat.set(2 * cfg.outer, 2 * cfg.outer);
      const ground = new THREE.Mesh(keep(new THREE.PlaneGeometry(span, span)), keep(new THREE.MeshStandardMaterial({ map: tile, roughness: night ? 0.7 : 0.95, envMapIntensity: 0.05 })));
      ground.rotation.x = -Math.PI / 2;
      ground.receiveShadow = !night;
      scene.add(ground);
      const beyond = new THREE.Mesh(keep(new THREE.PlaneGeometry(800, 800)), keep(new THREE.MeshStandardMaterial({ color: night ? 0x08090c : 0x9a9890, roughness: 1 })));
      beyond.rotation.x = -Math.PI / 2;
      beyond.position.y = -0.01;
      scene.add(beyond);

      // ----- City layout -----
      type Box = { x: number; y: number; z: number; w: number; h: number; d: number; color: number; seed: number };
      const boxes: Box[] = [];
      const tops: T.Vector3[] = []; // aviation lights
      const parks: { x: number; z: number }[] = [];
      const radiusMax = cfg.outer * STEP * 0.98;

      for (let i = -cfg.outer; i < cfg.outer; i++)
        for (let j = -cfg.outer; j < cfg.outer; j++) {
          const cx = (i + 0.5) * STEP;
          const cz = (j + 0.5) * STEP;
          const dist = Math.hypot(cx - 2, cz + 1);
          if (dist > radiusMax) continue;
          if (dist > 5 && rand() < 0.05) {
            parks.push({ x: cx, z: cz });
            continue;
          }
          if (dist > radiusMax * 0.75 && rand() < 0.25) continue; // empty lots far out
          const scale = 0.45 + 7.5 * Math.exp(-((dist / 9) ** 2)) + 1.2 * Math.exp(-(((dist - 20) / 6) ** 2));
          // Split the block into 1, 2 or 4 lots.
          const r = rand();
          const lots: { x: number; z: number; w: number; d: number }[] = [];
          const gap = 0.06;
          if (scale > 3.5 && r < 0.45) lots.push({ x: cx, z: cz, w: INNER, d: INNER });
          else if (r < 0.72) {
            const a = INNER * (0.35 + rand() * 0.3);
            const alongX = rand() < 0.5;
            const b = INNER - a - gap;
            if (alongX) {
              lots.push({ x: cx - INNER / 2 + a / 2, z: cz, w: a, d: INNER }, { x: cx + INNER / 2 - b / 2, z: cz, w: b, d: INNER });
            } else {
              lots.push({ x: cx, z: cz - INNER / 2 + a / 2, w: INNER, d: a }, { x: cx, z: cz + INNER / 2 - b / 2, w: INNER, d: b });
            }
          } else {
            const q = (INNER - gap) / 2;
            for (const sx of [-1, 1]) for (const sz of [-1, 1]) lots.push({ x: cx + (sx * (q + gap)) / 2, z: cz + (sz * (q + gap)) / 2, w: q, d: q });
          }

          for (const lot of lots) {
            if (rand() < 0.06) continue; // open plot
            const inset = rand() * 0.08;
            const w = lot.w - inset;
            const d = lot.d - inset;
            const small = lots.length === 4 ? 0.6 : lots.length === 2 ? 0.85 : 1;
            const h = Math.max(0.22, scale * small * (0.3 + 0.7 * rand() ** 1.7));
            const tall = h > 2.8;
            const color = (tall && rand() < 0.65 ? GLASS : CONCRETE)[Math.floor(rand() * (tall ? GLASS.length : CONCRETE.length))];
            const seed = rand();
            boxes.push({ x: lot.x, y: 0, z: lot.z, w, h, d, color, seed });
            let top = h;
            if (h > 3.2 && rand() < 0.6) {
              // Setback tier
              const k = 0.55 + rand() * 0.2;
              const h2 = h * (0.15 + rand() * 0.2);
              boxes.push({ x: lot.x, y: h, z: lot.z, w: w * k, h: h2, d: d * k, color, seed });
              top = h + h2;
            }
            if (top > 5.5 && rand() < 0.5) {
              const sp = 0.5 + rand() * 1.1;
              boxes.push({ x: lot.x, y: top, z: lot.z, w: 0.035, h: sp, d: 0.035, color: 0x8a8f96, seed: -1 });
              top += sp;
            }
            if (top > 4) tops.push(new THREE.Vector3(lot.x, top + 0.03, lot.z));
            if (h < 3 && rand() < 0.55) {
              const n = 1 + Math.floor(rand() * 3);
              for (let u = 0; u < n; u++) {
                const s = 0.07 + rand() * 0.14;
                boxes.push({
                  x: lot.x + (rand() - 0.5) * (w - s) * 0.8,
                  y: h,
                  z: lot.z + (rand() - 0.5) * (d - s) * 0.8,
                  w: s,
                  h: 0.04 + rand() * 0.08,
                  d: s * (0.6 + rand() * 0.6),
                  color: 0x6b7078,
                  seed: -1,
                });
              }
            }
          }
        }

      const unit = keep(new THREE.BoxGeometry(1, 1, 1));
      unit.translate(0, 0.5, 0);
      const bGeo = keep(unit.clone());
      const seeds = new Float32Array(boxes.length);
      const uniforms = { uTime: { value: 0 } };
      const buildings = new THREE.InstancedMesh(bGeo, keep(buildingMaterial(THREE, night, uniforms)), boxes.length);
      const m4 = new THREE.Matrix4();
      const q = new THREE.Quaternion();
      const p = new THREE.Vector3();
      const s = new THREE.Vector3();
      const color = new THREE.Color();
      boxes.forEach((b, i) => {
        buildings.setMatrixAt(i, m4.compose(p.set(b.x, b.y, b.z), q.identity(), s.set(b.w, b.h, b.d)));
        buildings.setColorAt(i, color.setHex(b.color));
        seeds[i] = b.seed;
      });
      bGeo.setAttribute("aSeed", new THREE.InstancedBufferAttribute(seeds, 1));
      buildings.castShadow = buildings.receiveShadow = !night;
      scene.add(buildings);

      // ----- Parks -----
      if (parks.length) {
        const lawn = new THREE.InstancedMesh(keep(new THREE.PlaneGeometry(INNER + 0.1, INNER + 0.1).rotateX(-Math.PI / 2)), keep(new THREE.MeshStandardMaterial({ color: night ? 0x0a120b : 0x6f9a5b, roughness: 1 })), parks.length);
        parks.forEach((pk, i) => lawn.setMatrixAt(i, m4.compose(p.set(pk.x, 0.004, pk.z), q.identity(), s.set(1, 1, 1))));
        lawn.receiveShadow = !night;
        scene.add(lawn);
        const trees = parks.flatMap((pk) => Array.from({ length: 10 + Math.floor(rand() * 10) }, () => ({ x: pk.x + (rand() - 0.5) * INNER * 0.9, z: pk.z + (rand() - 0.5) * INNER * 0.9, r: 0.08 + rand() * 0.09 })));
        const crown = new THREE.InstancedMesh(keep(new THREE.IcosahedronGeometry(1, 1)), keep(new THREE.MeshStandardMaterial({ roughness: 1, flatShading: true })), trees.length);
        trees.forEach((t, i) => {
          crown.setMatrixAt(i, m4.compose(p.set(t.x, t.r * 1.4, t.z), q.identity(), s.set(t.r, t.r * 1.15, t.r)));
          crown.setColorAt(i, color.setHex(night ? 0x0b160d : [0x3f6b34, 0x4d7a3c, 0x365c2d, 0x5a8644][Math.floor(rand() * 4)]));
        });
        crown.castShadow = !night;
        scene.add(crown);
      }

      // ----- Streetlights (night) -----
      let aviation: T.InstancedMesh | null = null;
      let aviationMat: T.MeshBasicMaterial | null = null;
      if (night) {
        const lampPos: T.Vector3[] = [];
        const off = ROAD / 2 + 0.03;
        for (let a = -cfg.lamps; a <= cfg.lamps; a++)
          for (let b = -cfg.lamps; b <= cfg.lamps; b++) {
            const x = a * STEP;
            const z = b * STEP;
            for (const [dx, dz] of [
              [off, off],
              [-off, -off],
            ])
              lampPos.push(new THREE.Vector3(x + dx, 0.24, z + dz));
            lampPos.push(new THREE.Vector3(x + STEP / 2, 0.24, z + off), new THREE.Vector3(x + off, 0.24, z + STEP / 2));
          }
        const lampHeads = new THREE.InstancedMesh(keep(new THREE.SphereGeometry(0.022, 8, 6)), keep(new THREE.MeshBasicMaterial({ color: 0xffc480, toneMapped: false })), lampPos.length);
        const pools = new THREE.InstancedMesh(
          keep(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2)),
          keep(new THREE.MeshBasicMaterial({ map: glowTex, color: 0xff9440, transparent: true, opacity: 0.16, blending: THREE.AdditiveBlending, depthWrite: false })),
          lampPos.length,
        );
        lampPos.forEach((lp, i) => {
          lampHeads.setMatrixAt(i, m4.compose(lp, q.identity(), s.set(1, 1, 1)));
          pools.setMatrixAt(i, m4.compose(p.set(lp.x, 0.005, lp.z), q.identity(), s.set(0.7, 1, 0.7)));
        });
        scene.add(pools, lampHeads);

        aviationMat = keep(new THREE.MeshBasicMaterial({ color: 0xff2020, toneMapped: false }));
        aviation = new THREE.InstancedMesh(keep(new THREE.SphereGeometry(0.03, 8, 6)), aviationMat, Math.max(1, tops.length));
        tops.forEach((t, i) => aviation!.setMatrixAt(i, m4.compose(t, q.identity(), s.set(1, 1, 1))));
        aviation.count = tops.length;
        scene.add(aviation);
      }

      // ----- Traffic -----
      type Car = { alongX: boolean; road: number; pos: number; dir: number; speed: number; len: number; wid: number; hgt: number };
      const kinds = [
        { len: 0.2, wid: 0.09, hgt: 0.07, p: 0.5, speed: 1 }, // car
        { len: 0.13, wid: 0.08, hgt: 0.085, p: 0.2, speed: 0.75 }, // auto / e-3W
        { len: 0.1, wid: 0.035, hgt: 0.06, p: 0.22, speed: 0.95 }, // scooter / e-2W
        { len: 0.48, wid: 0.11, hgt: 0.13, p: 0.08, speed: 0.7 }, // bus / truck
      ];
      const extent = cfg.outer * STEP;
      const fleet: Car[] = Array.from({ length: cfg.cars }, () => {
        let r = rand();
        const kind = kinds.find((k) => (r -= k.p) < 0) ?? kinds[0];
        const dir = rand() < 0.5 ? 1 : -1;
        // Busier downtown: pick roads near the centre more often.
        const kRoad = Math.round((rand() + rand() + rand() - 1.5) * cfg.outer * 0.9);
        const lane = rand() < 0.6 ? 0.085 : 0.2;
        return {
          alongX: rand() < 0.5,
          road: kRoad * STEP - dir * lane, // keep left
          pos: (rand() * 2 - 1) * extent,
          dir,
          speed: (0.7 + rand() * 0.7) * kind.speed,
          len: kind.len,
          wid: kind.wid,
          hgt: kind.hgt,
        };
      });
      const bodies = new THREE.InstancedMesh(unit, keep(new THREE.MeshStandardMaterial({ roughness: 0.35, metalness: 0.4 })), fleet.length);
      bodies.castShadow = !night;
      fleet.forEach((_, i) => bodies.setColorAt(i, color.setHex(night ? [0x15171c, 0x22252b, 0x30333a][i % 3] : CAR_DAY[Math.floor(rand() * CAR_DAY.length)])));
      const lightGeo = keep(new THREE.BoxGeometry(1, 1, 1));
      const heads = new THREE.InstancedMesh(lightGeo, keep(new THREE.MeshBasicMaterial({ color: night ? 0xfff2d6 : 0xd9dde3, toneMapped: !night })), fleet.length);
      const tails = new THREE.InstancedMesh(lightGeo, keep(new THREE.MeshBasicMaterial({ color: night ? 0xff1a1a : 0xa01818, toneMapped: !night })), fleet.length);
      scene.add(bodies, heads, tails);
      let beams: T.InstancedMesh | null = null;
      if (night) {
        beams = new THREE.InstancedMesh(
          keep(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2)),
          keep(new THREE.MeshBasicMaterial({ map: glowTex, color: 0xfff0c8, transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false })),
          fleet.length,
        );
        scene.add(beams);
      }

      // ----- Post-processing (night glow) -----
      let render: () => void = () => renderer.render(scene, camera);
      let setSize: (w: number, h: number) => void = () => {};
      let disposePost = () => {};
      let bloomPass: { strength: number } | null = null;
      if (post) {
        const [{ EffectComposer }, { RenderPass }, { UnrealBloomPass }, { OutputPass }] = post;
        const composer = new EffectComposer(renderer);
        composer.addPass(new RenderPass(scene, camera));
        const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.6, 0.4, 0.85);
        composer.addPass(bloom);
        composer.addPass(new OutputPass());
        bloomPass = bloom;
        render = () => composer.render();
        setSize = (w, h) => {
          composer.setSize(w, h);
          bloom.resolution.set(w / 2, h / 2);
        };
        disposePost = () => composer.dispose();
      }

      function resize() {
        const w = el!.clientWidth || window.innerWidth;
        const h = el!.clientHeight || window.innerHeight;
        renderer.setSize(w, h, false);
        setSize(w, h);
        camera.aspect = w / h;
        camera.fov = w < 700 ? 55 : 38;
        camera.updateProjectionMatrix();
      }
      resize();
      const ro = new ResizeObserver(resize);
      ro.observe(el);

      // ----- Interaction: drift with the mouse, click to fly there -----
      const pointer = new THREE.Vector2();
      const smooth = new THREE.Vector2();
      const focus = new THREE.Vector3();
      const lookGoal = new THREE.Vector3();
      const baseR = quality === "high" ? 30 : 33;
      let radius = baseR;
      let radiusGoal = baseR;
      let lastClick = -1e9;
      let boost = 0;
      const ray = new THREE.Raycaster();
      const floor = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);

      const toPointer = (e: PointerEvent) => {
        const r = el.getBoundingClientRect();
        pointer.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      };
      const onMove = (e: PointerEvent) => {
        if (e.pointerType === "mouse") toPointer(e);
      };
      const onDown = (e: PointerEvent) => {
        if ((e.target as HTMLElement).closest(INTERACTIVE)) return;
        toPointer(e);
        ray.setFromCamera(pointer, camera);
        const hit = new THREE.Vector3();
        if (!ray.ray.intersectPlane(floor, hit)) return;
        if (hit.length() > 8 * STEP) hit.setLength(8 * STEP);
        lookGoal.set(hit.x, 0, hit.z);
        radiusGoal = baseR * 0.62;
        lastClick = performance.now();
      };
      const onType = () => {
        boost = Math.min(boost + 0.5, 2.5);
      };
      window.addEventListener("pointermove", onMove, { passive: true });
      window.addEventListener("pointerdown", onDown, { passive: true });
      document.addEventListener("input", onType);

      // ----- Loop -----
      const clock = new THREE.Clock();
      const minFrame = 1 / cfg.fps - 0.002;
      const up = new THREE.Vector3(0, 1, 0);
      let acc = 0;
      let raf = 0;
      let shown = false;

      function step(dt: number, t: number) {
        uniforms.uTime.value = t;
        boost = Math.max(0, boost - dt);
        if (performance.now() - lastClick > 25_000) {
          lookGoal.set(0, 0, 0);
          radiusGoal = baseR;
        }
        const ease = 1 - Math.exp(-dt * 1.2);
        focus.lerp(lookGoal, ease);
        radius += (radiusGoal - radius) * ease;
        smooth.lerp(pointer, 1 - Math.exp(-dt * 2));
        const az = (still ? 0 : t * 0.012) + 0.75 + smooth.x * 0.16;
        const elv = (night ? 0.44 : 0.46) + smooth.y * 0.05;
        camera.position.set(focus.x + Math.sin(az) * Math.cos(elv) * radius, Math.sin(elv) * radius, focus.z + Math.cos(az) * Math.cos(elv) * radius);
        camera.lookAt(focus.x, 0.8, focus.z);
        if (sun) {
          // Late-afternoon sun from the side and behind, so long shadows fall
          // toward the viewer whichever way the camera has drifted.
          const sa = az + 2.3;
          sun.position.set(focus.x + Math.sin(sa) * 40, 27, focus.z + Math.cos(sa) * 40);
          sun.target.position.set(focus.x, 0, focus.z);
        }

        if (aviationMat) aviationMat.color.setRGB(Math.sin(t * 2.2) > 0.6 ? 1 : 0.08, 0.02, 0.02);
        if (bloomPass) bloomPass.strength = 0.6 + boost * 0.08;

        const speedUp = still ? 0 : 1 + boost * 0.6;
        for (let i = 0; i < fleet.length; i++) {
          const v = fleet[i];
          v.pos += v.dir * v.speed * dt * speedUp;
          if (v.pos > extent) v.pos = -extent;
          if (v.pos < -extent) v.pos = extent;
          const x = v.alongX ? v.pos : v.road;
          const z = v.alongX ? v.road : v.pos;
          const angle = v.alongX ? (v.dir > 0 ? 0 : Math.PI) : v.dir > 0 ? -Math.PI / 2 : Math.PI / 2;
          q.setFromAxisAngle(up, angle);
          const fx = Math.cos(angle);
          const fz = -Math.sin(angle);
          bodies.setMatrixAt(i, m4.compose(p.set(x, 0.012, z), q, s.set(v.len, v.hgt, v.wid)));
          heads.setMatrixAt(i, m4.compose(p.set(x + (fx * v.len) / 2, v.hgt * 0.5, z + (fz * v.len) / 2), q, s.set(0.012, v.hgt * 0.22, v.wid * 0.85)));
          tails.setMatrixAt(i, m4.compose(p.set(x - (fx * v.len) / 2, v.hgt * 0.55, z - (fz * v.len) / 2), q, s.set(0.012, v.hgt * 0.2, v.wid * 0.85)));
          if (beams) beams.setMatrixAt(i, m4.compose(p.set(x + fx * (v.len / 2 + 0.22), 0.006, z + fz * (v.len / 2 + 0.22)), q, s.set(0.5, 1, v.wid * 2.2)));
        }
        bodies.instanceMatrix.needsUpdate = true;
        heads.instanceMatrix.needsUpdate = true;
        tails.instanceMatrix.needsUpdate = true;
        if (beams) beams.instanceMatrix.needsUpdate = true;
      }

      function frame() {
        raf = requestAnimationFrame(frame);
        acc += Math.min(clock.getDelta(), 0.1);
        if (acc < minFrame) return;
        const dt = Math.min(acc, 0.05);
        acc = 0;
        step(dt, clock.elapsedTime);
        render();
        if (!shown) {
          shown = true;
          renderer.domElement.style.opacity = "1";
        }
      }

      const onVisibility = () => {
        cancelAnimationFrame(raf);
        if (!document.hidden) {
          clock.getDelta();
          raf = requestAnimationFrame(frame);
        }
      };
      document.addEventListener("visibilitychange", onVisibility);
      raf = requestAnimationFrame(frame);

      cleanup = () => {
        cancelAnimationFrame(raf);
        ro.disconnect();
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerdown", onDown);
        document.removeEventListener("input", onType);
        document.removeEventListener("visibilitychange", onVisibility);
        scene.traverse((o) => {
          const mesh = o as T.Mesh;
          mesh.geometry?.dispose();
          const mat = mesh.material as T.Material | T.Material[] | undefined;
          (Array.isArray(mat) ? mat : mat ? [mat] : []).forEach((x) => x.dispose());
          if ((o as T.InstancedMesh).isInstancedMesh) (o as T.InstancedMesh).dispose();
        });
        disposables.forEach((d) => d.dispose());
        disposePost();
        renderer.dispose();
        renderer.domElement.remove();
      };
    })();

    return () => {
      disposed = true;
      cleanup();
    };
  }, [variant, quality]);

  return <div ref={host} aria-hidden className={className} />;
}

// ---------- App background (every page), with an on/off switch ----------

export const CITY_STORAGE_KEY = "zenflo-city3d";
export const CITY_EVENT = "zenflo:city3d";

export function cityEnabled() {
  try {
    return localStorage.getItem(CITY_STORAGE_KEY) !== "off";
  } catch {
    return true;
  }
}

export function setCityEnabled(on: boolean) {
  try {
    localStorage.setItem(CITY_STORAGE_KEY, on ? "on" : "off");
  } catch {
    // Private mode: applies for this visit only.
  }
  window.dispatchEvent(new CustomEvent(CITY_EVENT, { detail: on }));
}

const currentMode = (): CityVariant => (document.documentElement.dataset.mode === "dark" ? "night" : "day");

// Light mode shows the city by day, dark mode by night.
export function AppCityBackground() {
  const [on, setOn] = React.useState(false);
  const [variant, setVariant] = React.useState<CityVariant>("day");

  React.useEffect(() => {
    // Touch devices get the plain background: the scene follows the mouse
    // and would only cost battery there.
    const touchOnly = window.matchMedia("(hover: none)").matches;
    setOn(!touchOnly && cityEnabled());
    setVariant(currentMode());
    const onToggle = (e: Event) => setOn(!touchOnly && (e as CustomEvent<boolean>).detail);
    window.addEventListener(CITY_EVENT, onToggle);
    const watch = new MutationObserver(() => setVariant(currentMode()));
    watch.observe(document.documentElement, { attributes: true, attributeFilter: ["data-mode"] });
    return () => {
      window.removeEventListener(CITY_EVENT, onToggle);
      watch.disconnect();
    };
  }, []);

  if (!on) return null;
  return (
    <>
      <CityScene key={variant} variant={variant} quality="low" className="pointer-events-none fixed inset-0 z-0" />
      {/* Fade toward the top so headings stay crisp over the city. */}
      <div
        aria-hidden
        className={
          variant === "night"
            ? "pointer-events-none fixed inset-0 z-0 bg-gradient-to-b from-[#04060c]/80 via-[#04060c]/25 to-transparent"
            : "pointer-events-none fixed inset-0 z-0 bg-gradient-to-b from-[#f4f7fa]/80 via-[#f4f7fa]/30 to-transparent"
        }
      />
    </>
  );
}
