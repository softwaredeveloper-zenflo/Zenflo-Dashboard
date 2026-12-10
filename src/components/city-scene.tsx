"use client";

import * as React from "react";
import type * as T from "three";

// Interactive 3D city: blocks, electric vehicles running the roads, a scanner
// ring that follows the pointer (blocks rise toward it), a shockwave on click,
// and traffic that speeds up while the user types.
//   night: the login page (dark, glowing, bloom)
//   day:   behind every app page (light "architectural model", soft shadows,
//          vehicles in the current colour theme, capped at 30 fps)
// three.js loads lazily after first paint. Without WebGL nothing is drawn and
// the page keeps its CSS background.

type Variant = "night" | "day";

const CFG = {
  night: { grid: 18, vehicles: 140, dpr: 1.5, fps: 60, bloom: true, shadows: false, radius: 30, fog: 0.028 },
  day: { grid: 16, vehicles: 90, dpr: 1, fps: 30, bloom: false, shadows: true, radius: 34, fog: 0.02 },
} as const;
const STEP = 2.2; // block pitch (block + road)
const BLOCK = 1.35;
const NIGHT_CARS = [0x2dd4bf, 0x818cf8, 0x5eead4, 0xf472b6, 0xfbbf24];

const INTERACTIVE = "a,button,input,textarea,select,label,summary,[role=button],[role=menu],[role=dialog],.surface,[data-login-card],[data-no-pulse]";

function cssRgb(name: string, fallback: number) {
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim().split(/\s+/).map(Number);
  return v.length === 3 && v.every((n) => Number.isFinite(n)) ? (v[0] << 16) | (v[1] << 8) | v[2] : fallback;
}

function windowTexture(THREE: typeof T) {
  const c = document.createElement("canvas");
  c.width = 64;
  c.height = 128;
  const g = c.getContext("2d")!;
  g.fillStyle = "#000";
  g.fillRect(0, 0, 64, 128);
  for (let y = 6; y < 128; y += 10)
    for (let x = 6; x < 64; x += 12) {
      const r = Math.random();
      if (r < 0.45) continue;
      g.fillStyle = r > 0.9 ? "#fde68a" : r > 0.7 ? "#99f6e4" : "#334155";
      g.fillRect(x, y, 6, 5);
    }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function CityScene({ variant = "night", className }: { variant?: Variant; className?: string }) {
  const host = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    const el = host.current;
    if (!el) return;
    let disposed = false;
    let cleanup = () => {};

    (async () => {
      const cfg = CFG[variant];
      const day = variant === "day";
      const THREE = await import("three");
      const post = cfg.bloom
        ? await Promise.all([
            import("three/examples/jsm/postprocessing/EffectComposer.js"),
            import("three/examples/jsm/postprocessing/RenderPass.js"),
            import("three/examples/jsm/postprocessing/UnrealBloomPass.js"),
            import("three/examples/jsm/postprocessing/OutputPass.js"),
          ])
        : null;
      if (disposed) return;

      let renderer: T.WebGLRenderer;
      try {
        renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: day ? "low-power" : "high-performance" });
      } catch {
        return; // no WebGL
      }
      const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, cfg.dpr));
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      if (cfg.shadows) {
        renderer.shadowMap.enabled = true;
        renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      }
      renderer.domElement.style.cssText = "width:100%;height:100%;display:block;opacity:0;transition:opacity 1.2s ease";
      el.appendChild(renderer.domElement);

      const HALF = (cfg.grid * STEP) / 2;
      const bg = day ? 0xf4f7fa : 0x050816;
      const scene = new THREE.Scene();
      scene.background = new THREE.Color(bg);
      scene.fog = new THREE.FogExp2(bg, cfg.fog);
      const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 200);

      // ----- Lights -----
      scene.add(day ? new THREE.HemisphereLight(0xffffff, 0xcbd5e1, 1.6) : new THREE.HemisphereLight(0x6366f1, 0x020617, 0.6));
      const sun = new THREE.DirectionalLight(day ? 0xffffff : 0x99f6e4, day ? 1.6 : 0.8);
      sun.position.set(-20, 30, 10);
      if (cfg.shadows) {
        sun.castShadow = true;
        sun.shadow.mapSize.set(1024, 1024);
        Object.assign(sun.shadow.camera, { left: -HALF - 4, right: HALF + 4, top: HALF + 4, bottom: -HALF - 4, near: 1, far: 90 });
        sun.shadow.bias = -0.001;
      }
      scene.add(sun);
      const cursorLight = new THREE.PointLight(0x2dd4bf, day ? 25 : 60, 14, 1.6);
      scene.add(cursorLight);

      // ----- Ground + roads -----
      const ground = new THREE.Mesh(new THREE.PlaneGeometry(cfg.grid * STEP * 3, cfg.grid * STEP * 3), new THREE.MeshStandardMaterial({ color: day ? 0xeef2f6 : 0x070b1a, roughness: 0.95 }));
      ground.rotation.x = -Math.PI / 2;
      ground.receiveShadow = cfg.shadows;
      scene.add(ground);
      const gridMat = new THREE.LineBasicMaterial({ color: 0x134e4a, transparent: true, opacity: day ? 0.28 : 0.55 });
      const grid = new THREE.GridHelper(cfg.grid * STEP, cfg.grid);
      (grid.material as T.Material).dispose();
      grid.material = gridMat;
      grid.position.y = 0.01;
      scene.add(grid);

      // ----- Buildings (one instanced mesh) -----
      const boxGeo = new THREE.BoxGeometry(BLOCK, 1, BLOCK);
      boxGeo.translate(0, 0.5, 0);
      const winTex = day ? null : windowTexture(THREE);
      const boxMat = day
        ? new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.75, metalness: 0.05 })
        : new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.4, metalness: 0.3, emissive: 0xffffff, emissiveMap: winTex, emissiveIntensity: 0.9 });
      const blocks = new THREE.InstancedMesh(boxGeo, boxMat, cfg.grid * cfg.grid);
      blocks.castShadow = blocks.receiveShadow = cfg.shadows;
      const base: { x: number; z: number; h: number; cur: number }[] = [];
      const palette = day ? [0xffffff, 0xf8fafc, 0xeef2f7, 0xe2e8f0] : [0x0f172a, 0x111c3a, 0x1e1b4b, 0x0b2a33];
      const color = new THREE.Color();
      for (let i = 0; i < cfg.grid; i++)
        for (let j = 0; j < cfg.grid; j++) {
          const x = -HALF + STEP / 2 + i * STEP;
          const z = -HALF + STEP / 2 + j * STEP;
          const d = Math.hypot(x, z) / HALF;
          const h = 0.4 + Math.pow(Math.random(), 2.2) * 5 * Math.max(0.25, 1.15 - d);
          base.push({ x, z, h, cur: h });
          blocks.setColorAt(base.length - 1, color.setHex(palette[(i * 7 + j * 3) % palette.length]));
        }
      scene.add(blocks);

      // ----- Vehicles + light trails -----
      const carGeo = new THREE.BoxGeometry(0.34, 0.1, 0.16);
      carGeo.translate(0, 0.08, 0);
      const cars = new THREE.InstancedMesh(carGeo, new THREE.MeshBasicMaterial({ toneMapped: false }), cfg.vehicles);
      const trailGeo = new THREE.PlaneGeometry(1.6, 0.07);
      trailGeo.rotateX(-Math.PI / 2);
      trailGeo.translate(-0.95, 0.06, 0);
      const trails = new THREE.InstancedMesh(
        trailGeo,
        new THREE.MeshBasicMaterial({ transparent: true, opacity: day ? 0.45 : 0.35, blending: day ? THREE.NormalBlending : THREE.AdditiveBlending, depthWrite: false, toneMapped: false }),
        cfg.vehicles,
      );
      const roads = Array.from({ length: cfg.grid + 1 }, (_, k) => -HALF + k * STEP);
      const fleet = Array.from({ length: cfg.vehicles }, () => {
        const dir = Math.random() < 0.5 ? 1 : -1;
        return {
          alongX: Math.random() < 0.5,
          road: roads[Math.floor(Math.random() * roads.length)] + dir * 0.18,
          pos: (Math.random() * 2 - 1) * HALF,
          dir,
          speed: 2 + Math.random() * 3,
        };
      });
      scene.add(trails, cars);

      // ----- Scanner ring + click pulse -----
      const ringMat = new THREE.MeshBasicMaterial({ color: 0x5eead4, transparent: true, opacity: day ? 0.7 : 0.8, side: THREE.DoubleSide, toneMapped: false, depthWrite: false });
      const ring = new THREE.Mesh(new THREE.RingGeometry(1.6, 1.75, 64), ringMat);
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = 0.05;
      scene.add(ring);
      const pulseMat = new THREE.MeshBasicMaterial({ color: 0x818cf8, transparent: true, opacity: 0, side: THREE.DoubleSide, toneMapped: false, depthWrite: false });
      const pulse = new THREE.Mesh(new THREE.RingGeometry(0.9, 1, 96), pulseMat);
      pulse.rotation.x = -Math.PI / 2;
      pulse.position.y = 0.06;
      scene.add(pulse);

      // ----- Colours: night is fixed; day follows the colour theme -----
      function paint() {
        const accent = day ? cssRgb("--accent-500", 0x14b8a6) : 0x2dd4bf;
        const partner = day ? cssRgb("--accent-partner", 0x6366f1) : 0x818cf8;
        const cols = day ? [accent, partner, accent, 0xf59e0b, 0x0f172a] : NIGHT_CARS;
        fleet.forEach((_, i) => {
          cars.setColorAt(i, color.setHex(cols[i % cols.length]));
          trails.setColorAt(i, color.setHex(cols[i % cols.length]));
        });
        if (cars.instanceColor) cars.instanceColor.needsUpdate = true;
        if (trails.instanceColor) trails.instanceColor.needsUpdate = true;
        ringMat.color.setHex(accent);
        pulseMat.color.setHex(partner);
        cursorLight.color.setHex(accent);
        gridMat.color.setHex(day ? accent : 0x134e4a);
      }
      paint();
      const themeWatch = new MutationObserver(paint);
      if (day) themeWatch.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });

      // ----- Render path -----
      let render: () => void;
      let setSize: (w: number, h: number) => void;
      let bloomPass: { strength: number } | null = null;
      let disposePost = () => {};
      if (post) {
        const [{ EffectComposer }, { RenderPass }, { UnrealBloomPass }, { OutputPass }] = post;
        const composer = new EffectComposer(renderer);
        composer.addPass(new RenderPass(scene, camera));
        const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.9, 0.55, 0.2);
        composer.addPass(bloom);
        composer.addPass(new OutputPass());
        bloomPass = bloom;
        render = () => composer.render();
        setSize = (w, h) => {
          composer.setSize(w, h);
          bloom.resolution.set(w / 2, h / 2);
        };
        disposePost = () => composer.dispose();
      } else {
        render = () => renderer.render(scene, camera);
        setSize = () => {};
      }

      function resize() {
        const w = el!.clientWidth || window.innerWidth;
        const h = el!.clientHeight || window.innerHeight;
        renderer.setSize(w, h, false);
        setSize(w, h);
        camera.aspect = w / h;
        camera.fov = w < 700 ? 60 : 45;
        camera.updateProjectionMatrix();
      }
      resize();
      const ro = new ResizeObserver(resize);
      ro.observe(el);

      // ----- Interaction -----
      const pointer = new THREE.Vector2(0, 0); // -1..1 over the scene
      const smooth = new THREE.Vector2(0, 0);
      const target = new THREE.Vector3();
      const ray = new THREE.Raycaster();
      const floor = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
      let ripple: { x: number; z: number; t: number } | null = null;
      let boost = 0;

      const toPointer = (e: PointerEvent) => {
        const r = el.getBoundingClientRect();
        pointer.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      };
      const onMove = (e: PointerEvent) => {
        if (e.pointerType === "mouse") toPointer(e);
      };
      const onDown = (e: PointerEvent) => {
        // Only clicks on empty space send a pulse, never clicks on the UI.
        if ((e.target as HTMLElement).closest(INTERACTIVE)) return;
        toPointer(e);
        ray.setFromCamera(pointer, camera);
        const hit = new THREE.Vector3();
        if (ray.ray.intersectPlane(floor, hit)) ripple = { x: hit.x, z: hit.z, t: 0 };
      };
      const onType = () => {
        boost = Math.min(boost + 0.6, 3);
      };
      window.addEventListener("pointermove", onMove, { passive: true });
      window.addEventListener("pointerdown", onDown, { passive: true });
      document.addEventListener("input", onType);

      // ----- Loop -----
      const m4 = new THREE.Matrix4();
      const q = new THREE.Quaternion();
      const yAxis = new THREE.Vector3(0, 1, 0);
      const s = new THREE.Vector3();
      const p = new THREE.Vector3();
      const clock = new THREE.Clock();
      const minFrame = 1 / cfg.fps - 0.002;
      let acc = 0;
      let raf = 0;
      let shown = false;

      function step(dt: number, t: number) {
        boost = Math.max(0, boost - dt * 1.2);

        smooth.lerp(pointer, day ? 0.04 : 0.06);
        const az = (still ? 0 : t * (day ? 0.015 : 0.03)) + smooth.x * (day ? 0.2 : 0.35) + 0.6;
        const elev = (day ? 0.75 : 0.62) + smooth.y * (day ? 0.08 : 0.12);
        camera.position.set(Math.sin(az) * Math.cos(elev) * cfg.radius, Math.sin(elev) * cfg.radius, Math.cos(az) * Math.cos(elev) * cfg.radius);
        camera.lookAt(0, 0, 0);

        ray.setFromCamera(pointer, camera);
        if (ray.ray.intersectPlane(floor, target)) {
          target.x = THREE.MathUtils.clamp(target.x, -HALF, HALF);
          target.z = THREE.MathUtils.clamp(target.z, -HALF, HALF);
        }
        ring.position.x += (target.x - ring.position.x) * 0.15;
        ring.position.z += (target.z - ring.position.z) * 0.15;
        ring.rotation.z = t * 0.8;
        ring.scale.setScalar(1 + Math.sin(t * 3) * 0.06);
        cursorLight.position.set(ring.position.x, 3.5, ring.position.z);

        if (ripple) {
          ripple.t += dt;
          pulse.position.set(ripple.x, 0.06, ripple.z);
          pulse.scale.setScalar(Math.max(0.01, ripple.t * 16));
          pulseMat.opacity = Math.max(0, 1 - ripple.t / 1.8);
          if (ripple.t > 1.8) ripple = null;
        }

        for (let i = 0; i < base.length; i++) {
          const b = base[i];
          const d = Math.hypot(b.x - ring.position.x, b.z - ring.position.z);
          let h = b.h * (1 + 1.6 * Math.exp(-(d * d) / 9));
          if (ripple) {
            const w = d - ripple.t * 16;
            h += Math.exp(-w * w) * 2.5 * (1 - ripple.t / 1.8);
          }
          if (!still) h += Math.sin(t * 1.3 + i) * 0.03;
          b.cur += (h - b.cur) * Math.min(1, dt * 7);
          m4.compose(p.set(b.x, 0, b.z), q.identity(), s.set(1, b.cur, 1));
          blocks.setMatrixAt(i, m4);
        }
        blocks.instanceMatrix.needsUpdate = true;

        const speedUp = still ? 0 : 1 + boost;
        for (let i = 0; i < fleet.length; i++) {
          const v = fleet[i];
          v.pos += v.dir * v.speed * dt * speedUp;
          if (v.pos > HALF) v.pos = -HALF;
          if (v.pos < -HALF) v.pos = HALF;
          const x = v.alongX ? v.pos : v.road;
          const z = v.alongX ? v.road : v.pos;
          const angle = v.alongX ? (v.dir > 0 ? 0 : Math.PI) : v.dir > 0 ? -Math.PI / 2 : Math.PI / 2;
          q.setFromAxisAngle(yAxis, angle);
          m4.compose(p.set(x, 0, z), q, s.set(1, 1, 1));
          cars.setMatrixAt(i, m4);
          m4.compose(p, q, s.set(0.6 + boost * 0.6, 1, 1));
          trails.setMatrixAt(i, m4);
        }
        cars.instanceMatrix.needsUpdate = true;
        trails.instanceMatrix.needsUpdate = true;
        if (bloomPass) bloomPass.strength = 0.85 + boost * 0.25;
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
        themeWatch.disconnect();
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerdown", onDown);
        document.removeEventListener("input", onType);
        document.removeEventListener("visibilitychange", onVisibility);
        scene.traverse((o) => {
          const mesh = o as T.Mesh;
          mesh.geometry?.dispose();
          const mat = mesh.material as T.Material | T.Material[] | undefined;
          (Array.isArray(mat) ? mat : mat ? [mat] : []).forEach((x) => x.dispose());
        });
        winTex?.dispose();
        disposePost();
        renderer.dispose();
        renderer.domElement.remove();
      };
    })();

    return () => {
      disposed = true;
      cleanup();
    };
  }, [variant]);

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

export function AppCityBackground() {
  const [on, setOn] = React.useState(false);

  React.useEffect(() => {
    // Touch devices get the plain background: the scene is driven by the mouse
    // and would only cost battery there.
    const touchOnly = window.matchMedia("(hover: none)").matches;
    setOn(!touchOnly && cityEnabled());
    const onToggle = (e: Event) => setOn(!touchOnly && (e as CustomEvent<boolean>).detail);
    window.addEventListener(CITY_EVENT, onToggle);
    return () => window.removeEventListener(CITY_EVENT, onToggle);
  }, []);

  if (!on) return null;
  return (
    <>
      <CityScene variant="day" className="pointer-events-none fixed inset-0 z-0" />
      {/* Fade toward the top so headings stay crisp over the city. */}
      <div aria-hidden className="pointer-events-none fixed inset-0 z-0 bg-gradient-to-b from-[#f4f7fa]/85 via-[#f4f7fa]/35 to-transparent" />
    </>
  );
}
