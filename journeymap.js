// 最初の画面の「道のり」を、動画ではなくプログラムで描く（three.js）。
// 元は 70.poc/projects/20261223_尾道から百島への作戦会議風動画/src/Shot.jsx（Remotion 用）。それをページ用に移したもの。
// - データ: media/map/（元の public/data/ を、座標 1m 単位の整数に丸め、細い等高線を高さで間引き、gzip にしたもの）
// - 進み具合 u（0〜1）は journey.js がスクロールから計算して "journey-frame" で渡す。ここは描くだけ
// - 準備ができたら "journeymap-ready"、描けないときは "journeymap-fail" を送る（journey.js が動画に切り替える）
// - 見本のページ（demo-briefing.html）だけが、ドラッグの量を "journey-orbit"（yaw=横の向き, tilt=見下ろす角度。度）で渡す。トップは送らないので 0 のまま
// - 文字は日本語でページの要素として出す。港の英語の読みと距離の数字は出さない（未確認のため）
import * as THREE from "three";
import { LineSegments2 } from "./vendor/three/addons/lines/LineSegments2.js";
import { LineSegmentsGeometry } from "./vendor/three/addons/lines/LineSegmentsGeometry.js";
import { LineMaterial } from "./vendor/three/addons/lines/LineMaterial.js";

window.__journeyMapLoading = true;
const hero = document.querySelector("[data-journey]");
const film = hero && hero.querySelector(".journey-film");
const fail = (why) => {
  console.warn("道のりの地図を描けないため、動画に切り替えます:", why);
  document.dispatchEvent(new CustomEvent("journeymap-fail"));
};

// ---------- カメラの段取り（元の shots.js と同じ値。[開始, 終了]） ----------
// target=注視点[x,高さ,z](m), dist=距離(m), hdg=向き(北=0,東=90), tilt=見下ろす角度, exag=高さの強調, fog=[近,遠]
const SHOTS = {
  area: { code: "AREA SCAN", exag: 2, target: [[-300, 0, 300], [100, 0, 100]], dist: [15500, 13500], hdg: [14, 24], tilt: [44, 40], fov: 38, fog: [16000, 38000] },
  route: { code: "SEA ROUTE", exag: 2, target: [[-700, 0, -900], [300, 0, -500]], dist: [7600, 6600], hdg: [98, 110], tilt: [33, 29], fov: 38, fog: [9000, 24000] },
  target: { code: "LANDFALL", exag: 1, target: [[3420, 10, 700], [3420, 10, 760]], dist: [1500, 1150], hdg: [196, 186], tilt: [27, 23], fov: 40, fog: [2000, 6500] },
  land: { code: "OVERLAND", exag: 1, target: [[2950, 10, 520], [2430, 10, 330]], dist: [1700, 640], hdg: [190, 200], tilt: [34, 32], fov: 40, fog: [2000, 6500] },
};
// スクロールの進み具合 u のどこで、どのカットにいるか。カットの間は切り替えずに、カメラが飛んでつなぐ
const KEYS = [["area", 0], ["area", 1], ["route", 0], ["route", 1], ["target", 0], ["target", 1], ["land", 0], ["land", 1]];
const U = [0, 0.2, 0.26, 0.48, 0.54, 0.64, 0.68, 1];

const clamp = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const smooth = (a, b, v) => { const k = clamp((v - a) / (b - a)); return k * k * (3 - 2 * k); };
const lerp = (a, b, k) => a + (b - a) * k;
function key(i) {
  const [name, e] = KEYS[i], s = SHOTS[name];
  return { target: s.target[e], dist: s.dist[e], hdg: s.hdg[e], tilt: s.tilt[e], fov: s.fov, exag: s.exag, fogN: s.fog[0], fogF: s.fog[1] };
}
function viewAt(u) {
  let i = 0;
  while (i < U.length - 2 && u > U[i + 1]) i++;
  let k = clamp((u - U[i]) / (U[i + 1] - U[i]));
  if (i % 2 === 1 || KEYS[i][0] === "land") k = k * k * (3 - 2 * k);
  const A = key(i), B = key(i + 1);
  return {
    target: A.target.map((v, j) => lerp(v, B.target[j], k)),
    dist: Math.exp(lerp(Math.log(A.dist), Math.log(B.dist), k)),
    hdg: lerp(A.hdg, B.hdg, k), tilt: lerp(A.tilt, B.tilt, k), fov: lerp(A.fov, B.fov, k),
    exag: lerp(A.exag, B.exag, k), fogN: lerp(A.fogN, B.fogN, k), fogF: lerp(A.fogF, B.fogF, k),
  };
}

function webglOK() {
  try { const c = document.createElement("canvas"); return !!(c.getContext("webgl2") || c.getContext("webgl")); } catch (e) { return false; }
}

async function load(small) {
  if (!("DecompressionStream" in window)) throw new Error("DecompressionStream なし");
  const bin = async (n) => {
    const r = await fetch("media/map/" + n + ".i16.gz");
    if (!r.ok) throw new Error(n + " " + r.status);
    const buf = await new Response(r.body.pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
    return new Int16Array(buf);
  };
  const names = ["major", "coast", "terrain", "bedges", "bfaces", "roads", "island"];
  const [meta, minor, ...rest] = await Promise.all([
    fetch("media/map/meta.json").then((r) => { if (!r.ok) throw new Error("meta " + r.status); return r.json(); }),
    bin(small ? "minor-sm" : "minor-lg"),
    ...names.map(bin),
  ]);
  const d = { meta, minor };
  names.forEach((n, i) => { d[n] = rest[i]; });
  return d;
}

const f32 = (a, scale = 1) => { const o = new Float32Array(a.length); for (let i = 0; i < a.length; i++) o[i] = a[i] * scale; return o; };
const geo = (a) => new THREE.BufferGeometry().setAttribute("position", new THREE.BufferAttribute(a, 3));

async function init() {
  if (!hero || !film) return;
  if (!hero.classList.contains("is-journey")) return; // 動きを減らす設定などで道のりを使わないとき
  if (!webglOK()) return fail("WebGL なし");
  const small = innerWidth < 760;
  let d;
  try { d = await load(small); } catch (e) { return fail(e.message); }

  const BG = "#03070c";
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, small ? 1.5 : 2));
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.setClearColor(BG, 1);
  const canvas = renderer.domElement;
  canvas.className = "journey-canvas";
  film.appendChild(canvas);
  const hud = document.createElement("div");
  hud.className = "journey-hud";
  film.appendChild(hud);

  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(BG, 16000, 38000);
  const camera = new THREE.PerspectiveCamera(38, 16 / 9, 15, 60000);
  const world = new THREE.Group(); // 高さの強調（exag）は、このまとまりの縦の倍率で掛ける
  scene.add(world);

  // 地形（線の裏を隠す暗い面）
  {
    const { w, h, x, z, step } = d.meta.grid;
    const p = new Float32Array(w * h * 3), ix = [];
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const k = j * w + i;
      p[k * 3] = x + i * step; p[k * 3 + 1] = d.terrain[k] / 10 - 5; p[k * 3 + 2] = z + j * step;
      if (i < w - 1 && j < h - 1) ix.push(k, k + w, k + 1, k + 1, k + w, k + w + 1);
    }
    const g = geo(p); g.setIndex(ix);
    const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: "#050c14", side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 2, polygonOffsetUnits: 2 }));
    m.frustumCulled = false; world.add(m);
  }
  // 海の点（遠くは粗く、近くは細かく）
  const seaPts = (step, r, cx, cz) => {
    const a = [], x0 = Math.round(cx / step) * step, z0 = Math.round(cz / step) * step;
    for (let x = -r; x <= r; x += step) for (let z = -r; z <= r; z += step) a.push(x0 + x, -1, z0 + z);
    const o = new THREE.Points(geo(new Float32Array(a)), new THREE.PointsMaterial({ size: 2, sizeAttenuation: false, color: "#5f87a8", transparent: true, opacity: 0.45, depthWrite: false }));
    o.frustumCulled = false; o.renderOrder = 1; world.add(o); return o;
  };
  const seaFar = seaPts(500, 12000, 0, 0), seaNear = seaPts(100, 3000, 3000, 600);
  // 等高線
  const lines = (arr, color, opacity, order = 1) => {
    const o = new THREE.LineSegments(geo(f32(arr)), new THREE.LineBasicMaterial({ color, transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending }));
    o.frustumCulled = false; o.renderOrder = order; world.add(o); return o;
  };
  const minor = lines(d.minor, "#5b92cc", 0.42);
  const major = lines(d.major, "#8fc0ee", 0.85);
  const roads = lines(d.roads, "#7f9bb5", 0);
  // 建物（線と、線の裏を隠す面）
  const bEdges = new THREE.LineSegments(geo(f32(d.bedges)), new THREE.LineBasicMaterial({ color: "#dcebf8", transparent: true, opacity: 0 }));
  bEdges.frustumCulled = false; bEdges.renderOrder = 2; world.add(bEdges);
  const bFaces = new THREE.Mesh(geo(f32(d.bfaces)), new THREE.MeshBasicMaterial({ color: "#04090f", side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 }));
  bFaces.frustumCulled = false; world.add(bFaces);

  // 太い線（重ねて光らせる）
  const fats = [];
  const fat = (segs, color, layers, order = 3) => layers.map(([w, o]) => {
    const g = new LineSegmentsGeometry(); g.setPositions(segs);
    const m = new LineMaterial({ color, linewidth: w, transparent: true, opacity: o, depthWrite: false, blending: THREE.AdditiveBlending });
    const l = new LineSegments2(g, m); l.frustumCulled = false; l.renderOrder = order; world.add(l);
    const it = { l, m, g, w, o }; fats.push(it); return it;
  });
  const coast = fat(f32(d.coast), "#a9d2f5", [[1.6, 0.75]]);
  // 百島の縁（オレンジ）
  const isl = [];
  for (let i = 0; i + 5 < d.island.length; i += 3) isl.push(d.island[i], 3, d.island[i + 2], d.island[i + 3], 3, d.island[i + 5]);
  const island = fat(new Float32Array(isl), "#ff7a26", [[9, 0.3], [2.6, 1]], 4);

  // 航路（2D の点列 [x,z]）と陸路（3D の点列 [x,y,z]）を、進んだ所まで光らせる
  function track(pts3, layers, color) {
    const segs = [], cum = [0];
    for (let i = 1; i < pts3.length; i++) {
      const a = pts3[i - 1], b = pts3[i];
      segs.push(a[0], a[1], a[2], b[0], b[1], b[2]);
      cum.push(cum[i - 1] + Math.hypot(b[0] - a[0], b[2] - a[2]));
    }
    const dim = new THREE.LineSegments(geo(new Float32Array(segs)), new THREE.LineBasicMaterial({ color: "#a9bfd2", transparent: true, opacity: 0, depthWrite: false }));
    dim.frustumCulled = false; dim.renderOrder = 3; world.add(dim);
    const body = fat(new Float32Array(segs), color, layers, 5);
    const head = fat(new Float32Array(6), color, layers, 5);
    const total = cum[cum.length - 1];
    return {
      total, dim, body, head,
      set(go, alpha) {
        const left = total * go;
        let k = 0;
        while (k < cum.length - 1 && cum[k + 1] <= left) k++;
        body.forEach((it) => { it.g.instanceCount = k; it.m.opacity = it.o * alpha; });
        let hp = pts3[pts3.length - 1];
        if (k < pts3.length - 1) {
          const a = pts3[k], b = pts3[k + 1], t = (left - cum[k]) / (cum[k + 1] - cum[k] || 1);
          hp = [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
          head.forEach((it) => { it.g.setPositions([a[0], a[1], a[2], hp[0], hp[1], hp[2]]); it.m.opacity = it.o * alpha; it.l.visible = go > 0; });
        } else head.forEach((it) => { it.l.visible = false; });
        dim.material.opacity = 0.45 * alpha;
        return hp;
      },
    };
  }
  const route = track(d.meta.route.map((p) => [p[0], 3, p[1]]), [[11, 0.22], [5, 0.35], [2.2, 1]], "#eaf4ff");
  const land = track(d.meta.land.path, [[10, 0.22], [4.5, 0.35], [2, 1]], "#eaf4ff");

  // ---------- 地図の上の文字（元の動画の Hud.jsx を移したもの） ----------
  // 寸法は元の 1920×1080 の値に k を掛ける。左上・右上・右下の文字は .jm-frame（PC は見出しを避けて右寄り）に置く
  const M = d.meta;
  const stop = Object.fromEntries(M.stops.map((q) => [q.name, q.p]));
  const end = M.land.path[M.land.path.length - 1];
  const legs = M.legs, cum = legs.map((_, i) => legs.slice(0, i + 1).reduce((a, b) => a + b, 0));
  const RT = cum[cum.length - 1], LT = M.land.m;
  const O = "#ff7a26", WH = "#e6f0f8", GR = "#8ba3b8";
  const n = (v, k = 0) => v.toLocaleString("en-US", { minimumFractionDigits: k, maximumFractionDigits: k });
  const km = (v) => n(v / 1000, 1) + " KM";
  const g = (t) => '<span class="g">' + t + "</span>";
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("class", "jm-svg"); svg.setAttribute("aria-hidden", "true");
  hud.appendChild(svg);
  const frame = document.createElement("div"); frame.className = "jm-frame"; hud.appendChild(frame);
  const pool = new Map(); let used = new Set();
  function box(key, cls, parent) {
    let e = pool.get(key);
    if (!e) { e = document.createElement("div"); e.className = cls; (parent || hud).appendChild(e); pool.set(key, e); }
    used.add(key); return e;
  }
  const html = (e, h) => { if (e._h !== h) { e.innerHTML = h; e._h = h; } };
  // 右上の時計（日本時間）
  const clockFmt = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Tokyo", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false });
  const clock = box("clock", "jm-clock", frame);
  const tick = () => { clock.textContent = "JST " + clockFmt.format(new Date()); };
  tick(); setInterval(tick, 1000);
  let K = 0.6;

  // ---------- 大きさ ----------
  let W = 1, Hh = 1, wide = true, tall = false;
  // 地図の注視点の置き場。PC は左に見出しがあるので右寄り（約 68%）、宿に着く段で真ん中へ戻す。スマホは少し下（約 58%）
  function offsetView(u) {
    if (wide) { const f = 1.36 - 0.36 * smooth(0.62, 0.9, u); camera.aspect = (W * f) / Hh; camera.setViewOffset(W * f, Hh, 0, 0, W, Hh); }
    else if (tall) { const f = 1 + 0.4 * smooth(0.62, 0.9, u); camera.aspect = (W * f) / (Hh * 1.2); camera.setViewOffset(W * f, Hh * 1.2, W * (f - 1), Hh * 0.2, W, Hh); } // スマホの縦長：注視点を上から約 40% に置き、下の見出しと重ならないようにする
    else { const f = 1 + 0.4 * smooth(0.62, 0.9, u); camera.aspect = (W * f) / (Hh * 1.16); camera.setViewOffset(W * f, Hh * 1.16, W * (f - 1), 0, W, Hh); } // 宿に着く段は、宿が右端に寄りすぎないよう左へ寄せる
  }
  function resize() {
    W = Math.max(1, film.clientWidth); Hh = Math.max(1, film.clientHeight);
    renderer.setSize(W, Hh, false);
    wide = W / Hh > 1 && !small;
    tall = W / Hh < 0.8; // スマホの縦長の画面
    camera.updateProjectionMatrix();
    K = Math.min(Hh / 1080, frame.clientWidth / 1100);
    hud.style.setProperty("--k", K.toFixed(3));
    const sc = Math.max(0.55, Math.min(1.4, Hh / 820));
    fats.forEach((it) => { it.m.resolution.set(W, Hh); it.m.linewidth = it.w * sc; });
    draw(lastU, true);
  }
  new ResizeObserver(resize).observe(film);

  const v3 = new THREE.Vector3();
  function screen(p, exag) {
    v3.set(p[0], p[1] * exag, p[2]).project(camera);
    return { x: (v3.x + 1) / 2 * W, y: (1 - v3.y) / 2 * Hh, ok: v3.z < 1 && v3.z > -1 };
  }

  // カメラが山の中に入らないよう、真下の地形の高さを調べる（見る人が回したときだけ使う）
  function groundAt(x, z) {
    const t = d.meta.grid, i = (x - t.x) / t.step, j = (z - t.z) / t.step, i0 = Math.floor(i), j0 = Math.floor(j);
    if (i0 < 0 || j0 < 0 || i0 >= t.w - 1 || j0 >= t.h - 1) return 0;
    const q = (a, b) => Math.max(0, d.terrain[b * t.w + a] / 10);
    return lerp(lerp(q(i0, j0), q(i0 + 1, j0), i - i0), lerp(q(i0, j0 + 1), q(i0 + 1, j0 + 1), i - i0), j - j0);
  }
  const orbit = { yaw: 0, tilt: 0 };

  let lastU = 0, drawn = -1;
  function draw(u, force) {
    if (!force && Math.abs(u - drawn) < 0.0002) return;
    drawn = u;
    const v = viewAt(u), turned = orbit.yaw !== 0 || orbit.tilt !== 0;
    if (turned) { v.hdg += orbit.yaw; v.tilt = Math.max(15, Math.min(85, v.tilt + orbit.tilt)); }
    const a = (v.hdg * Math.PI) / 180, b = (v.tilt * Math.PI) / 180, [x, y, z] = v.target;
    camera.fov = v.fov; offsetView(u); camera.updateProjectionMatrix();
    // 縦長は横の見える幅が狭いので、少し引いて写す。最初の全体図（尾道港〜百島）は、両端の札が入るようさらに引く
    const dist = v.dist * (tall ? lerp(1.8, 1.3, smooth(0.18, 0.26, u)) : 1);
    camera.position.set(x - Math.sin(a) * Math.cos(b) * dist, y + Math.sin(b) * dist, z + Math.cos(a) * Math.cos(b) * dist);
    if (turned) camera.position.y = Math.max(camera.position.y, groundAt(camera.position.x, camera.position.z) * v.exag + 60);
    camera.lookAt(x, y, z); camera.updateMatrixWorld();
    scene.fog.near = v.fogN; scene.fog.far = v.fogF;
    world.scale.set(1, v.exag, 1);

    const near = smooth(0.48, 0.56, u);          // 福田港に寄っていく度合い
    const bld = smooth(0.2, 0.26, u);            // 建物と航路を出す度合い
    minor.material.opacity = lerp(0.42, 0.6, near);
    major.material.opacity = lerp(0.85, 0.9, near);
    roads.material.opacity = 0.45 * near;
    seaFar.material.opacity = 0.45 * (1 - near); seaNear.material.opacity = 0.45 * near;
    bEdges.material.opacity = bld * lerp(0.3, 0.95, near); bFaces.visible = bld > 0.01;
    coast.forEach((it) => { it.m.linewidth = (it.w + 0.5 * near) * Math.max(0.55, Math.min(1.4, Hh / 820)); });
    const ia = smooth(0.04, 0.08, u) * (1 - smooth(0.2, 0.26, u));
    island.forEach((it) => { it.m.opacity = it.o * ia; it.l.visible = ia > 0.01; });

    // 航路：船の段で 12%→92%、福田港に寄る間に 100%。陸路：最後の段で 0→100%
    const rgo = u < 0.26 ? 0.12 : u < 0.48 ? lerp(0.12, 0.92, (u - 0.26) / 0.22) : u < 0.54 ? lerp(0.92, 1, (u - 0.48) / 0.06) : 1;
    const landK = u < 0.68 ? 0 : clamp(((u - 0.68) / 0.32 - 0.05) / 0.7);
    const rHead = route.set(rgo, bld * (1 - 0.6 * smooth(0.66, 0.72, u)));
    const lHead = land.set(landK, smooth(0.64, 0.68, u));

    renderer.render(scene, camera);

    hudDraw(u, v, rgo, landK, rHead, lHead);
  }

  // ---------- 文字（元の Hud.jsx と同じ中身・同じ出る順番） ----------
  const RANGE = { area: [0, 0.23], route: [0.23, 0.51], target: [0.51, 0.66], land: [0.66, 1] };
  function hudDraw(u, v, rgo, landK, rHead, lHead) {
    used = new Set(["clock"]);
    let paths = "";
    const k = K;
    const shot = u < 0.23 ? "area" : u < 0.51 ? "route" : u < 0.66 ? "target" : "land";
    const [ra, rb] = RANGE[shot];
    const gv = (ra > 0 ? smooth(ra, ra + 0.015, u) : 1) * (rb < 1 ? 1 - smooth(rb - 0.015, rb, u) : 1);
    const tA = clamp(u / 0.2), tT = clamp((u - 0.54) / 0.1), tL = clamp((u - 0.68) / 0.32);
    const show = (t, a) => clamp((t - a) / 0.08);
    const P = (p3) => screen(p3, v.exag);
    const st = (name) => P([stop[name][0], 3, stop[name][1]]);
    const f1 = (x) => x.toFixed(1);
    // 地図に直に置く札（引き出し線と点、板は敷かずに後ろだけ暗くする）
    function tag(key, s, dx, dy, title, sub, c, op) {
      c = c || WH; op = (op === undefined ? 1 : op) * gv;
      if (!s.ok || op <= 0.01) return;
      const x = s.x + dx * k, y = s.y + dy * k, right = dx < 0;
      paths += '<g opacity="' + op.toFixed(2) + '"><line x1="' + f1(s.x) + '" y1="' + f1(s.y) + '" x2="' + f1(x) + '" y2="' + f1(y) + '" stroke="' + c + '" stroke-opacity="0.7" stroke-width="1.5"/><circle cx="' + f1(s.x) + '" cy="' + f1(s.y) + '" r="' + f1(Math.max(2.5, 4 * k)) + '" fill="' + c + '"/></g>';
      const e = box("t-" + key, "jm-tag");
      html(e, "<b>" + title + "</b>" + (sub ? "<small>" + sub + "</small>" : ""));
      e.style.color = c; e.style.opacity = op.toFixed(2); e.style.top = f1(y - 20 * k) + "px";
      if (right) { e.style.left = "auto"; e.style.right = f1(W - x + 10 * k) + "px"; e.style.textAlign = "right"; }
      else { e.style.right = "auto"; e.style.left = f1(x + 10 * k) + "px"; e.style.textAlign = "left"; }
    }
    // 照準（オレンジの四隅）
    function reticle(s, size, op) {
      op = (op === undefined ? 1 : op) * gv;
      if (!s.ok || op <= 0.01) return;
      const z = size * k, a = 16 * k;
      let dd = "";
      [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(([p, q]) => { dd += "M" + f1(s.x + p * z) + " " + f1(s.y + q * (z - a)) + "V" + f1(s.y + q * z) + "H" + f1(s.x + p * (z - a)); });
      paths += '<g opacity="' + op.toFixed(2) + '"><path d="' + dd + '" fill="none" stroke="' + O + '" stroke-width="' + f1(Math.max(2, 3 * k)) + '"/><circle cx="' + f1(s.x) + '" cy="' + f1(s.y) + '" r="' + f1(Math.max(3, 6 * k)) + '" fill="' + O + '"/></g>';
    }
    const fixed = (key, cls, h, op) => { const e = box(key, cls, frame); html(e, h); e.style.opacity = op === "always" ? "" : ((op === undefined ? 1 : op) * gv).toFixed(2); return e; };

    // いつも出すもの
    box("corners", "jm-corners", frame);
    fixed("code", "jm-code", SHOTS[shot].code, "always");
    box("title", "jm-title", frame).textContent = "MOMOSHIMA BRIEFING";
    const ex = Math.round(v.exag * 10) / 10;
    fixed("rng", "jm-rng", g("RNG ") + km(v.dist) + g("&nbsp; TILT ") + n(v.tilt) + g("&nbsp; HDG ") + String(((Math.round(v.hdg) % 360) + 360) % 360).padStart(3, "0") + g("&nbsp; VERT ") + "×" + n(ex, ex % 1 ? 1 : 0), "always");

    const gone = RT * rgo, lgone = LT * landK;
    if (shot === "area") {
      fixed("stats-l", "jm-stats-l", g("ELEVATION TILES") + "&nbsp; " + M.tiles + "<br>" + g("CONTOUR SEGMENTS") + "&nbsp; " + n(M.contourSegs) + "<br>" + g("HIGHEST POINT") + "&nbsp; " + n(M.maxM, 1) + " M");
      tag("onomichi", st("尾道駅前桟橋"), (wide || tall) ? 90 : -90, -120, "ONOMICHI PORT", "DEPARTURE"); // PC は見出しの裏に隠れないよう右へ出す。スマホの縦長も、点が左端に来るので右へ出す
      tag("momoshima", P([M.momoshima[0], 60, M.momoshima[1]]), -60, 235, "MOMOSHIMA", n(M.islandAreaKm2, 2) + " KM² / PEAK " + n(M.islandMaxM, 1) + " M", O, show(tA, 0.25));
    }
    if (shot === "route") { // スマホの縦長では、左端の港の札は右へ、右端の福田港の札は左へ出して、画面からはみ出さないようにする
      fixed("stats-r", "jm-stats-r", g("ROUTE") + "&nbsp; " + km(RT) + "<br>" + g("RUN") + "&nbsp; " + km(gone) + "<br>" + g("TO GO") + '&nbsp; <span class="o">' + km(RT - gone) + "</span>");
      reticle(P(rHead), 30);
      const so = st("尾道駅前桟橋");
      tag("onomichi", so, tall ? 70 : -70, -90, "ONOMICHI PORT", "", WH, clamp((Hh * 0.87 - (so.y - 90 * k)) / (40 * k)));
      tag("tosaki", st("戸崎港"), tall ? 60 : -60, -110, "TOSAKI", km(cum[0]));
      tag("uta", st("歌港"), tall ? 70 : -90, -15, "UTA", km(cum[1])); // 向島側。戸崎港の対岸で近いので、札は戸崎より下に出す
      tag("michigoe", st("満越港"), tall ? 50 : -50, -90, "MICHIGOE", km(cum[2]));
      tag("fukuda", st("福田港"), tall ? -90 : 90, -80, "FUKUDA / MOMOSHIMA", km(cum[3]));
    }
    if (shot === "target") {
      reticle(st("福田港"), 46);
      fixed("big", "jm-big", '<div class="lbl">OBJECTIVE</div><div class="h">MOMOSHIMA</div><div class="sub">' + g("AREA") + "&nbsp; " + n(M.islandAreaKm2, 2) + " KM²<br>" + g("PEAK") + "&nbsp; " + n(M.islandMaxM, 1) + " M<br>" + g("BUILDINGS MAPPED") + "&nbsp; " + n(M.buildingsIsland) + "</div>", show(tT, 0.4));
      tag("fukuda2", st("福田港"), wide ? -130 : 130, 25, "FUKUDA PORT", km(RT) + " FROM ONOMICHI");
    }
    if (shot === "land") {
      fixed("stats-r", "jm-stats-r", g("OVERLAND") + "&nbsp; " + km(LT) + "<br>" + g("RUN") + "&nbsp; " + n(lgone) + " M<br>" + g("TO GO") + '&nbsp; <span class="o">' + n(LT - lgone) + " M</span>");
      tag("fukuda3", st("福田港"), -60, 70, "FUKUDA PORT", "");
      reticle(P(lHead), landK >= 1 ? 46 : 30);
      fixed("big2", "jm-big is-left", '<div class="lbl">DESTINATION</div><div class="h s">SETOUCHI KAKUREGA<br>RESORTS</div><div class="jp">瀬戸内隠れ家リゾート</div>', show(tL, 0.76));
    }
    if (shot !== "area") {
      const way = [["ONOMICHI PORT", 0], ["TOSAKI", cum[0]], ["UTA", cum[1]], ["MICHIGOE", cum[2]], ["FUKUDA", cum[3]]];
      if (shot === "land") way.push(["KAKUREGA RESORTS", cum[3] + LT]);
      fixed("ways", "jm-ways", way.map(([w, d0]) => { const ok = gone + lgone >= d0 - 1; return '<div class="' + (ok ? "ok" : "") + '"><span class="w">' + w + '</span><span class="d">' + n(d0 / 1000, 1) + "</span>&nbsp;&nbsp;" + (ok ? "CLEAR" : "--") + "</div>"; }).join(""));
    }

    if (svg._h !== paths) { svg.innerHTML = paths; svg._h = paths; }
    pool.forEach((e, key) => { e.style.display = used.has(key) ? "" : "none"; });

    // 丸いワイプの中心（宿の位置）を、最初の画面の中の座標で journey.js に渡す
    const es = P(end);
    if (es.ok) { hero.style.setProperty("--wipe-x", f1(film.offsetLeft + es.x) + "px"); hero.style.setProperty("--wipe-y", f1(film.offsetTop + es.y) + "px"); }
  }

  document.addEventListener("journey-frame", (e) => { lastU = e.detail.u; draw(lastU); });
  document.addEventListener("journey-orbit", (e) => { orbit.yaw = e.detail.yaw; orbit.tilt = e.detail.tilt; draw(lastU, true); });
  resize();
  draw(0, true);
  film.classList.add("has-map");
  document.dispatchEvent(new CustomEvent("journeymap-ready"));
}

// 3D のデータは、ページの読み込みが終わってから取りに行く。遅い回線で、見出しの文字が先に出るように（2026-12-29）
function afterLoad(fn) {
  let done = false; const go = () => { if (!done) { done = true; fn(); } };
  if (document.readyState === "complete") return go();
  addEventListener("load", go, { once: true });
  setTimeout(go, 2500);
}
afterLoad(() => init().catch((e) => fail(e && e.message)));
