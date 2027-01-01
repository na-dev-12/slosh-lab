import * as THREE from "three";
import { FLUID_PRESETS, radialSloshProfile, type FluidId, type MugPhysics } from "../physics/engine";

const vertexShader = `
  varying vec3 wp, wn;
  varying vec3 local;
  void main(){
    local = position;
    vec4 p = modelMatrix * vec4(position, 1.0);
    wp = p.xyz;
    wn = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * p;
  }
`;

const lightingLib = `
  varying vec3 wp, wn, local;
  uniform float radius, top, kind;
  float sat(float x){ return clamp(x, 0.0, 1.0); }
  float sq(float x){ return x * x; }
  float rect(vec2 v, vec2 halfsize, float soft){
    vec2 q = abs(v) - halfsize;
    return 1.0 - smoothstep(0.0, soft, max(q.x, q.y));
  }
  float keyLight(vec3 L, vec3 p){
    vec2 s = vec2(atan(L.x, L.z), L.y);
    float left = rect(s - vec2(-1.32, -0.07) + p.xy * 0.002, vec2(0.074, 0.225), 0.062);
    float strip = rect(s - vec2(-1.58, -0.11) + p.xy * 0.002, vec2(0.018, 0.28), 0.045);
    float right = rect(s - vec2(2.64, 0.30), vec2(0.22, 0.43), 0.13);
    float overhead = rect(s - vec2(-0.6, 0.85), vec2(0.62, 0.08), 0.04);
    return (left * 0.72 + strip * 0.6 + right * 0.55 + overhead + smoothstep(0.88, 0.99, L.y)) * 0.7;
  }
  float hash(vec2 q){
    vec3 p = fract(vec3(q.xyx) * vec3(0.1031, 0.1030, 0.0973));
    p += dot(p, p.yzx + 33.33);
    return fract((p.x + p.y) * p.z);
  }
  float noise(vec2 p){
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
  }
`;

const ceramicFrag =
  lightingLib +
  `
  void main(){
    vec3 n = normalize(wn), V = normalize(cameraPosition - wp);
    vec3 L = reflect(-V, n);
    float facing = sat(dot(n, V)), edge = pow(1.0 - facing, 3.0);
    float y = wp.y / top;
    float inner = kind < 0.5 ? smoothstep(0.22, 0.75, -dot(local.xz, n.xz) / radius) : 0.0;
    float key = dot(n, normalize(vec3(-0.94, 0.58, 0.35)));
    float bounce = dot(n, normalize(vec3(0.93, 0.26, -0.22)));
    float fill = dot(n, normalize(vec3(0.45, 0.85, 0.15)));
    float v = 0.402 + 0.275 * key + 0.17 * sat(fill) + 0.443 * pow(sat(bounce), 2.0) + 0.26 * pow(sat(n.y), 2.0);
    v += 0.105 * sat(-n.x) + 0.099 * y + 0.022 * noise(local.xy * 0.024);
    v += 0.105 * exp(-sq((L.x + 0.98) * 4.0)) + 0.115 * exp(-sq((L.x - 0.98) * 5.0));
    float base = smoothstep(-1.0, top * 0.28, wp.y);
    v *= 0.63 + 0.37 * base;
    v *= 1.0 - 0.55 * inner * (1.0 - smoothstep(top - 17.0, top + 6.0, wp.y));
    if(kind > 0.5){
      v *= 0.62 + 0.38 * smoothstep(radius + 1.0, radius + 17.0, local.x);
      v += 0.08 * sat(n.z);
    }
    if(kind < 0.5){
      float handleAO = exp(-sq((wp.x - radius - 2.0) / 10.0)) * exp(-sq(wp.z / 16.0));
      v *= 1.0 - 0.20 * handleAO * (exp(-sq((y - 0.77) / 0.12)) + exp(-sq((y - 0.24) / 0.12)));
    }
    vec3 c = mix(vec3(0.93, 0.785, 0.675), vec3(1.0, 0.957, 0.90), sat(v)) * v;
    c += vec3(0.02, 0.025, 0.034) * sat(n.x);
    c *= mix(vec3(1.0), vec3(1.0, 0.85, 0.70), inner);
    c += vec3(0.94, 0.915, 0.88) * (0.72 + 0.28 * edge) * keyLight(L, wp) * (0.5 + 0.5 * base) * (0.9 - 0.6 * inner);
    c += vec3(0.12, 0.123, 0.128) * edge;
    if(kind < 0.5){
      float window = rect(vec2(L.x + 0.947, L.y + 0.21), vec2(0.023, 0.185), 0.022);
      c += 0.16 * window * sat(n.z) * smoothstep(0.24, 0.65, y);
    }
    c += (hash(gl_FragCoord.xy) - 0.5) * 0.009;
    gl_FragColor = vec4(c, 1.0);
  }
`;

const brewFrag =
  lightingLib +
  `
  uniform float time;
  uniform vec2 slope;
  uniform vec3 baseRgb;
  uniform vec3 foamRgb;
  uniform float foamCov;
  float cells(vec2 q){
    vec2 id = floor(q), f = fract(q);
    float closest = 100.0;
    for(int x = -1; x <= 1; x++) for(int y = -1; y <= 1; y++){
      vec2 g = vec2(float(x), float(y)), i = id + g;
      vec2 r = g + vec2(hash(i), hash(i + 42.18)) - f;
      closest = min(closest, length(r) / (0.19 + 0.41 * hash(i + 8.2)));
    }
    return closest;
  }
  void main(){
    vec3 n = normalize(wn), V = normalize(cameraPosition - wp);
    vec2 q = local.xz, f = q / radius;
    float h = dot(f, slope), radial = length(f);
    float a = time * 2.0;
    float swirl = noise(q * 0.17 + 0.3 * a) + 0.48 * noise(q * 0.51 - 0.15 * a) + 0.18 * noise(q * 1.4);
    vec2 shift = vec2(sin(1.2 * a), cos(0.8 * a)) * 0.17;
    float froth = radial + 0.129 * swirl - 0.011 * h + 0.045 * sin(f.x * 5.2 + f.y * 3.2 + a * 0.24);
    float band = mix(smoothstep(0.74, 1.02, froth), 1.0, smoothstep(0.55, 1.0, foamCov)) * foamCov;
    float speck = hash(floor((q + shift) * 9.0));
    float bubbles = cells((q + shift) * 0.58);
    float small = cells((q + shift) * 2.6);
    float gas = 1.0 - smoothstep(0.69, 0.99, bubbles);
    float tiny = 1.0 - smoothstep(0.48, 0.95, small);
    float ring = exp(-sq((bubbles - 0.77) / 0.145));
    vec3 base = mix(baseRgb, baseRgb * 3.2 + vec3(0.06, 0.03, 0.01), sat(0.34 + 0.26 * radial + 0.060 * h + 0.215 * (swirl - 0.7)));
    float microSmooth = 1.0 - 0.88 * smoothstep(0.60, 1.0, foamCov);
    vec3 foam = mix(foamRgb * (0.76 + 0.18 * (1.0 - microSmooth)), foamRgb, sat(0.65 * swirl + 0.25 * speck * microSmooth - 0.06));
    foam *= 1.0 - (0.52 * gas + 0.12 * tiny) * microSmooth;
    foam += ring * 0.20 * microSmooth;
    vec3 c = mix(base, foam, clamp(band * 0.94, 0.0, 0.96));
    n = normalize(n + vec3(0.017 * sin(q.x * 1.3 + 0.5 * a) + 0.025 * (swirl - 0.7), 0.0, 0.033 * cos(q.y * 0.86 + 0.6 * a) + 0.09 * (noise(q * 0.45 + a * 0.12) - 0.5)) * (0.3 + radial));
    vec3 L = reflect(-V, n);
    float fr = pow(1.0 - sat(dot(V, n)), 3.0);
    c += mix(vec3(0.10, 0.043, 0.016), vec3(0.46, 0.34, 0.24), sat(L.y)) * (0.08 + fr);
    c += 0.86 * keyLight(L, wp);
    c += vec3(0.96, 0.72, 0.50) * (1.0 - band * 0.48) * smoothstep(0.42, 0.82, L.y) * 0.22;
    gl_FragColor = vec4(c, 1.0);
  }
`;

const spillFrag =
  lightingLib +
  `
  uniform vec3 baseRgb;
  uniform vec3 foamRgb;
  void main(){
    vec3 n = normalize(wn), V = normalize(cameraPosition - wp);
    if(!gl_FrontFacing) n = -n;
    vec3 L = reflect(-V, n);
    float edge = pow(1.0 - abs(dot(n, V)), 1.4);
    float lit = dot(n, normalize(vec3(-0.75, 0.45, 0.36)));
    vec3 c = mix(baseRgb * 2.5, foamRgb, sat(-0.2 + edge * 0.85 + lit * 0.35 + noise(wp.xz * 0.55) * 0.42));
    c += vec3(1.0, 0.95, 0.87) * (keyLight(L, wp) * 1.2 + 1.1 * pow(sat(dot(L, normalize(vec3(-0.42, 0.68, 0.62)))), 22.0));
    gl_FragColor = vec4(c, 1.0);
  }
`;

export interface StudioSizing {
  total: number;
  w: number;
  h: number;
}

export interface StudioHandle {
  draw: (
    x: number,
    z: number,
    t: number,
    historyFn: (age: number) => [number, number],
    sizing: StudioSizing,
    offset: number,
  ) => void;
  dispose: () => void;
}

export function createMugStudio(
  canvas: HTMLCanvasElement,
  mug: MugPhysics,
  fluidId: FluidId,
  onWebglError: () => void,
): StudioHandle {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(24, 1, 1, 1500);
  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({
      canvas,
      alpha: true,
      antialias: true,
      powerPreference: "high-performance",
      preserveDrawingBuffer: true,
    });
  } catch {
    onWebglError();
    return { draw() {}, dispose() {} };
  }

  const fluid = FLUID_PRESETS[fluidId];
  const root = new THREE.Group();
  scene.add(root);

  const R = mug.r;
  const gap = mug.gap;
  const top = mug.insideHeightMm + 5;
  const h = Math.min(mug.h, mug.insideHeightMm) + 5;
  const wall = 3.45;

  const makeMat = (frag: string, kind = 0) =>
    new THREE.ShaderMaterial({
      vertexShader,
      fragmentShader: frag,
      uniforms: {
        kind: { value: kind },
        radius: { value: R },
        top: { value: top },
        time: { value: 0 },
        slope: { value: new THREE.Vector2() },
        baseRgb: { value: new THREE.Vector3(...fluid.baseColorRgb) },
        foamRgb: { value: new THREE.Vector3(...fluid.foamColorRgb) },
        foamCov: { value: fluid.foamCoverage },
      },
      side: THREE.DoubleSide,
    });

  const porcelain = makeMat(ceramicFrag, 0);
  const ear = makeMat(ceramicFrag, 1);
  const liquid = makeMat(brewFrag, 0);
  const spillMat = makeMat(spillFrag, 0);

  const addMesh = (geo: THREE.BufferGeometry, mat: THREE.Material, container: THREE.Object3D = root) => {
    const mesh = new THREE.Mesh(geo, mat);
    container.add(mesh);
    return mesh;
  };

  // Ceramic cylinder lathe profile
  const profile: THREE.Vector2[] = [];
  const pt = (x: number, y: number) => profile.push(new THREE.Vector2(x, y));
  const arc = (cx: number, cy: number, rad: number, a: number, b: number, steps = 18) => {
    for (let i = 0; i <= steps; i++) {
      const f = a + ((b - a) * i) / steps;
      pt(cx + rad * Math.cos(f), cy + rad * Math.sin(f));
    }
  };
  pt(0.01, 0.2);
  pt(R - 6, 0.2);
  arc(R + wall - 7, 7, 7, -Math.PI / 2, 0);
  pt(R + wall, top - wall / 2 - 0.01);
  arc(R + wall / 2, top - wall / 2, wall / 2, 0, Math.PI);
  pt(R, 10);
  arc(R - 5, 10, 5, 0, -Math.PI / 2);
  pt(0.01, 5);
  addMesh(new THREE.LatheGeometry(profile, 160), porcelain);

  // Sculpted ceramic handle
  const dx = Math.min(30, top * 0.435);
  const u = R + wall - 1.2;
  const y1 = top * 0.78;
  const y2 = top * 0.224;
  const handleCurve = new THREE.CubicBezierCurve3(
    new THREE.Vector3(u - 1.8, y1, 0),
    new THREE.Vector3(u + dx * 1.28, y1 + top * 0.12, 0),
    new THREE.Vector3(u + dx * 1.25, y2 - top * 0.06, 0),
    new THREE.Vector3(u - 1.8, y2, 0),
  );
  const tubeGeo = new THREE.TubeGeometry(handleCurve, 72, Math.min(5.65, top * 0.087), 32, false);
  const tp = tubeGeo.attributes.position;
  for (let i = 0; i <= 72; i++) {
    const center = handleCurve.getPointAt(i / 72);
    const amp = 1 + 0.4 * Math.exp(-Math.pow(Math.min(i, 72 - i) / 4, 2));
    for (let k = 0; k <= 32; k++) {
      const idx = i * 33 + k;
      const pos = new THREE.Vector3().fromBufferAttribute(tp, idx).sub(center).multiplyScalar(amp).add(center);
      tp.setXYZ(idx, pos.x, pos.y, pos.z);
    }
  }
  tubeGeo.computeVertexNormals();
  addMesh(tubeGeo, ear);

  // Coffee surface, drawn in the shape of the first slosh mode, J1(xi_11 * r/R)
  const circleGeo = new THREE.RingGeometry(0.001, R + 0.015, 128, 34);
  circleGeo.rotateX(-Math.PI / 2);
  addMesh(circleGeo, liquid);
  const posAttr = circleGeo.attributes.position;
  const basisParts: Array<[number, number, number]> = [];
  for (let i = 0; i < posAttr.count; i++) {
    const vx = posAttr.getX(i);
    const vz = posAttr.getZ(i);
    const rr = Math.hypot(vx, vz) / R;
    const j1Norm = rr > 1e-6 ? radialSloshProfile(Math.min(1, rr)) : 0;
    const cosTh = rr > 1e-6 ? vx / (rr * R) : 0;
    const sinTh = rr > 1e-6 ? vz / (rr * R) : 0;
    basisParts.push([j1Norm * cosTh, j1Norm * sinTh, rr]);
  }

  // Illustrative spill sheet & beads on rim crossing
  const dropsGroup = new THREE.Group();
  root.add(dropsGroup);
  const ribbonGeo = new THREE.PlaneGeometry(1, 1, 20, 20);
  const sheetMesh = addMesh(ribbonGeo, spillMat, dropsGroup);
  sheetMesh.frustumCulled = false;
  const beadGeo = new THREE.SphereGeometry(1, 18, 14);
  const beads = Array.from({ length: 16 }, () => addMesh(beadGeo, spillMat, dropsGroup));

  let angle = 0;
  let elevation = 0.411;
  let drag: [number, number, number, number] | null = null;
  let lastArgs: Parameters<StudioHandle["draw"]> | null = null;

  const resize = () => {
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (width < 1 || height < 1) return;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio * 1.15, 2.2));
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    if (lastArgs) draw(...lastArgs);
  };
  const resizeObserver = new ResizeObserver(resize);
  resizeObserver.observe(canvas);

  const onDown = (ev: PointerEvent) => {
    drag = [ev.clientX, ev.clientY, angle, elevation];
    canvas.setPointerCapture(ev.pointerId);
  };
  const onMove = (ev: PointerEvent) => {
    if (!drag) return;
    angle = drag[2] + (ev.clientX - drag[0]) * 0.009;
    elevation = THREE.MathUtils.clamp(drag[3] + (ev.clientY - drag[1]) * 0.006, 0.14, 1.34);
    if (lastArgs) draw(...lastArgs);
  };
  const onUp = () => {
    drag = null;
  };
  const onReset = () => {
    angle = 0;
    elevation = 0.411;
    if (lastArgs) draw(...lastArgs);
  };

  canvas.addEventListener("pointerdown", onDown);
  canvas.addEventListener("pointermove", onMove);
  canvas.addEventListener("pointerup", onUp);
  canvas.addEventListener("pointercancel", onUp);
  canvas.addEventListener("dblclick", onReset);

  const draw: StudioHandle["draw"] = (x, z, t, historyFn, sizing, offset) => {
    lastArgs = [x, z, t, historyFn, sizing, offset];
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (width < 1 || height < 1) return;

    const distance =
      Math.max(
        (sizing.h * 0.78 + (top * 0.945 + (R * 2 + 7) * 0.397) * 0.22) * (width < 310 ? 1.24 : 1.067) + 4,
        (sizing.w + (width < 330 ? 31 : 47)) / camera.aspect,
      ) / 0.425;

    const target = new THREE.Vector3((width < 330 ? 5.3 : 9) * Math.cos(angle), top * 0.459 + (width < 310 ? 1 : 3), 0);
    camera.position.set(0, distance * Math.sin(elevation), distance * Math.cos(elevation)).add(target);
    camera.lookAt(target);
    root.rotation.y = angle;
    root.position.set(offset, 0, 0);

    liquid.uniforms.slope.value.set(x, z);
    liquid.uniforms.time.value = t;
    for (let i = 0; i < posAttr.count; i++) {
      const [b1, b2, rr] = basisParts[i];
      posAttr.setY(i, h + x * b1 + z * b2 + Math.pow(rr, 26) * 0.28);
    }
    posAttr.needsUpdate = true;
    circleGeo.computeVertexNormals();

    const rise = Math.hypot(x, z);
    const over = rise - gap;
    sheetMesh.visible = over > 0;
    const dir = Math.atan2(z, x);
    if (sheetMesh.visible) {
      const verts = ribbonGeo.attributes.position;
      const arcSize = Math.acos(Math.min(1, gap / rise)) * 0.86;
      for (let i = 0; i <= 20; i++) {
        for (let j = 0; j <= 20; j++) {
          const ff = i / 20;
          const uu = j / 10 - 1;
          const th = dir + uu * arcSize;
          const len = 0.5 + 0.5 * Math.cos(uu * Math.PI);
          const rad = R - 0.85 + ff * (4.1 + Math.min(16, over * 2.55 + 6.5) * len) * (1 + 0.04 * Math.cos(uu * 16));
          const yy =
            top +
            (rise * Math.cos(th - dir) - gap) * (1 - ff * 0.3) +
            (2.7 + 0.52 * Math.cos(uu * 14)) * Math.sin(ff * Math.PI) * len -
            ff * ff * (0.9 + len * 5.4) * (1 + 0.22 * Math.sin(uu * 21 + t * 6));
          verts.setXYZ(i * 21 + j, rad * Math.cos(th), yy, rad * Math.sin(th));
        }
      }
      verts.needsUpdate = true;
      ribbonGeo.computeVertexNormals();
    }

    for (let i = 0; i < beads.length; i++) {
      const bMesh = beads[i];
      const age = (i + 0.5) * 0.0065;
      const [xx, zz] = historyFn(age);
      const excess = Math.hypot(xx, zz) - gap;
      bMesh.visible = excess > 0;
      if (!bMesh.visible) continue;
      const th = Math.atan2(zz, xx) + 0.18 * Math.sin(i * 4.13);
      const rad = R + wall + 2 + (302 + 37 * Math.sin(i * 7.2)) * age;
      const yy = top + excess * 0.85 - 75 * age - 4905 * age * age;
      if (yy < 0) {
        bMesh.visible = false;
        continue;
      }
      const br = (0.74 + Math.min(1, excess * 0.67)) * (0.66 + 0.32 * Math.cos(4.4 * i));
      bMesh.scale.set(br, br * (1.18 + age * 5), br);
      bMesh.position.set(rad * Math.cos(th), yy, rad * Math.sin(th));
    }

    renderer.render(scene, camera);
    const factor = height / (distance * 0.425);
    if (canvas.parentElement) {
      canvas.parentElement.style.setProperty("--shadow", `${R * factor * 2.15}px`);
      canvas.parentElement.style.setProperty("--foot", `${height / 2 - target.y * Math.cos(elevation) * factor}px`);
    }
  };

  resize();

  const dispose = () => {
    resizeObserver.disconnect();
    canvas.removeEventListener("pointerdown", onDown);
    canvas.removeEventListener("pointermove", onMove);
    canvas.removeEventListener("pointerup", onUp);
    canvas.removeEventListener("pointercancel", onUp);
    canvas.removeEventListener("dblclick", onReset);
    scene.traverse((obj) => {
      if (obj instanceof THREE.Mesh) obj.geometry.dispose();
    });
    for (const mat of [porcelain, ear, liquid, spillMat]) mat.dispose();
    renderer.dispose();
  };

  return { draw, dispose };
}
