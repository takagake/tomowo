// 百島の 3D（2026-12-23 追加・2026-12-24、地形と建物を実際のデータで作り直し）
// 福田の岬のあたり約700m四方を、国土地理院の5mの標高と、建物の輪郭（OpenStreetMap・国土地理院 基盤地図情報）から組み立てる。
// 色づかいは模型の風合いのまま。CIELA・VIENA は写真を見て形と色を作った。ほかの家の屋根の色・高さは簡略化した推定。
// 人物はクリック・タップした場所へ歩き、光る目印に近づくと説明が出る（CIELA・VIENA は宿の紹介）。宿の建物をクリックすると宿の公式ページを新しいタブで開く。
// 部品: three.js 0.188.0（vendor/three/、MIT ライセンス）。3D が使えない端末・データを読めないときは何もしない（CSS の背景写真が見える）。
// 動きを減らす設定・「動きを止める」では、波や目印の動きを止め、人物を動かしたときだけ描き直す。
// データは build_island_data.py が作る media/island/momoshima.json（メートル、x=東、z=南）。
import * as THREE from "./vendor/three/three.module.js";

const stage = document.querySelector("[data-island]");
const heroEl = document.querySelector(".hero--island");
// 起動はファイルの最後（下の定数がすべて決まってから）

// 宿の公式ページ（運営者の宿の事業。新事業とは別のサイト）
const CIELA_URL = "https://setouchikakuregaresorts.jp/ciela/";
const VIENA_URL = "https://setouchikakuregaresorts.jp/viena/";
const DATA_URL = "media/island/momoshima.json";

function webglOK() {
  try {
    const c = document.createElement("canvas");
    return !!(c.getContext("webgl2") || c.getContext("webgl"));
  } catch (e) { return false; }
}
function smooth(a, b, x) { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); }
function rng(seed) {
  return function () {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function segDist(px, pz, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(px - (ax + t * dx), pz - (az + t * dz));
}

// ---------- 地図のメートルと画面の単位 ----------
// 画面の 1 = 2.5m。空撮写真と同じく、西の海の上から東を見る向きにする（画面の右 = 南、手前 = 西）。
const U = 2.5;
const OXM = 22, OZM = 30; // 画面の原点にする地図の点（岬の中ほど）
function toScene(xm, zm) { return [(zm - OZM) / U, -(xm - OXM) / U]; }
function toMap(X, Z) { return [OXM - Z * U, OZM + X * U]; }
// 宿の建物（地図の輪郭の中心。空撮写真の家の並びと照らして決めた）
const CIELA_AT = [10, -16], VIENA_AT = [-49, 57]; // VIENA は海岸の道の側の建物（2026-12-24 利用者の指摘で、山側の建物と入れ替え）
const BIG_FROM = [-29, 53], BIG_TO = [-57, 76, 0.21]; // 大きな家の移し先（地図のメートルと、長い辺の向き）

// ---------- データから、高さ・海岸線までの距離を引く関数を作る ----------
function makeLand(data) {
  const g = data.grid, W = g.w, Hh = g.h, st = g.step;
  const land = new Uint8Array(W * Hh);
  for (let i = 0; i < W * Hh; i++) land[i] = g.dm[i] !== -999 ? 1 : 0;
  // 海岸線までの距離（陸はプラス、海はマイナス、メートル）。斜めも見る2回の走査で近似する
  const INF = 1e9, dIn = new Float32Array(W * Hh), dOut = new Float32Array(W * Hh);
  for (let i = 0; i < W * Hh; i++) { dIn[i] = land[i] ? INF : 0; dOut[i] = land[i] ? 0 : INF; }
  const D1 = st, D2 = st * Math.SQRT2;
  function pass(d) {
    for (let j = 0; j < Hh; j++) for (let i = 0; i < W; i++) {
      const k = j * W + i; let v = d[k];
      if (i > 0) v = Math.min(v, d[k - 1] + D1);
      if (j > 0) { v = Math.min(v, d[k - W] + D1); if (i > 0) v = Math.min(v, d[k - W - 1] + D2); if (i < W - 1) v = Math.min(v, d[k - W + 1] + D2); }
      d[k] = v;
    }
    for (let j = Hh - 1; j >= 0; j--) for (let i = W - 1; i >= 0; i--) {
      const k = j * W + i; let v = d[k];
      if (i < W - 1) v = Math.min(v, d[k + 1] + D1);
      if (j < Hh - 1) { v = Math.min(v, d[k + W] + D1); if (i < W - 1) v = Math.min(v, d[k + W + 1] + D2); if (i > 0) v = Math.min(v, d[k + W - 1] + D2); }
      d[k] = v;
    }
  }
  pass(dIn); pass(dOut);
  let sd = new Float32Array(W * Hh);
  const dem = new Float32Array(W * Hh);
  for (let i = 0; i < W * Hh; i++) {
    sd[i] = land[i] ? dIn[i] - st / 2 : -(dOut[i] - st / 2);
    dem[i] = land[i] ? Math.max(0.3, g.dm[i] / 10) : 0.3;
  }
  // 4m の升目のままだと海岸線が階段になるので、距離をぼかして曲線にする（3回）
  for (let r = 0; r < 3; r++) {
    const o = new Float32Array(W * Hh);
    for (let j = 0; j < Hh; j++) for (let i = 0; i < W; i++) {
      let s = 0, n = 0;
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
        const ii = i + di, jj = j + dj;
        if (ii < 0 || jj < 0 || ii >= W || jj >= Hh) continue;
        const wgt = di === 0 && dj === 0 ? 4 : di === 0 || dj === 0 ? 2 : 1;
        s += sd[jj * W + ii] * wgt; n += wgt;
      }
      o[j * W + i] = s / n;
    }
    sd = o;
  }
  function bil(arr, xm, zm, out) {
    const fx = (xm - g.x0) / st, fz = (zm - g.z0) / st;
    if (fx < 0 || fz < 0 || fx > W - 1 || fz > Hh - 1) return out;
    const i = Math.min(W - 2, Math.floor(fx)), j = Math.min(Hh - 2, Math.floor(fz));
    const tx = fx - i, tz = fz - j, k = j * W + i;
    return (arr[k] * (1 - tx) + arr[k + 1] * tx) * (1 - tz) + (arr[k + W] * (1 - tx) + arr[k + W + 1] * tx) * tz;
  }
  // 画面の単位で返す
  // 高さ: 海は岸から離れるほど深く（最大 20m）。陸の岸から 14m までは、浜のゆるい坂から標高へなめらかにつなぐ
  function Hm(xm, zm) {
    const s = bil(sd, xm, zm, -200);
    if (s <= 0) return Math.max(-20, -0.15 + s * 0.25);
    const ramp = 0.15 + s * 0.14, d = bil(dem, xm, zm, 0.3);
    const t = smooth(4, 14, s);
    return Math.min(ramp, d) * (1 - t) + d * t;
  }
  function H(X, Z) { const m = toMap(X, Z); return Hm(m[0], m[1]) / U; }
  function SD(X, Z) { const m = toMap(X, Z); return bil(sd, m[0], m[1], -200); } // メートル
  // 画面の上での範囲
  const a = toScene(g.x0, g.z0), b = toScene(g.x0 + (W - 1) * st, g.z0 + (Hh - 1) * st);
  const box = { x0: Math.min(a[0], b[0]), x1: Math.max(a[0], b[0]), z0: Math.min(a[1], b[1]), z1: Math.max(a[1], b[1]) };
  // 一番高い所（岬から歩いて行ける範囲）と、岬の先（一番北の陸）
  let top = null, tip = null;
  for (let j = 0; j < Hh; j++) for (let i = 0; i < W; i++) {
    const k = j * W + i; if (!land[k]) continue;
    const xm = g.x0 + i * st, zm = g.z0 + j * st;
    const s = toScene(xm, zm);
    if (Math.hypot(s[0], s[1]) < 90 && (!top || dem[k] > top.h)) top = { x: s[0], z: s[1], h: dem[k] };
    if (xm > -10 && xm < 80 && zm < 20 && sd[k] > 3 && (!tip || zm < tip.zm)) tip = { x: s[0], z: s[1], zm: zm };
  }
  return { H, SD, box, top, tip };
}

async function boot() {
  let data;
  try {
    const r = await fetch(DATA_URL);
    if (!r.ok) throw new Error(r.status);
    data = await r.json();
  } catch (e) { console.warn("island3d: データを読めませんでした", e); return; }
  init(data);
}

function init(data) {
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const small = matchMedia("(max-width: 47.99rem)").matches;
  let stopped = reduced;
  let needsRender = true;
  const L = makeLand(data), H = L.H, SD = L.SD;

  // 道（画面の単位の折れ線と、半分の幅）
  const ROADS = data.roads.map(function (r) {
    return { t: r.t, w: /^(footway|path|steps|track)$/.test(r.t) ? 0.45 : r.t === "service" ? 0.6 : 0.85, p: r.p.map(function (q) { return toScene(q[0], q[1]); }) };
  });
  function roadDist(x, z) {
    let m = Infinity;
    for (const r of ROADS) for (let i = 1; i < r.p.length; i++) {
      const d = segDist(x, z, r.p[i - 1][0], r.p[i - 1][1], r.p[i][0], r.p[i][1]) - r.w;
      if (d < m) m = d;
    }
    return m;
  }
  // 折れ線の集まりのうち、点に一番近い線分（近い点・向き・道の半分の幅）
  function nearestSeg(roads, x, z) {
    let best = null;
    roads.forEach(function (r) {
      for (let i = 1; i < r.p.length; i++) {
        const a = r.p[i - 1], c2 = r.p[i], dx = c2[0] - a[0], dz = c2[1] - a[1], L2 = dx * dx + dz * dz || 1;
        const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / L2));
        const px = a[0] + t * dx, pz = a[1] + t * dz, dist = Math.hypot(x - px, z - pz);
        if (!best || dist < best.dist) best = { dist, px, pz, dx, dz, w: r.w };
      }
    });
    return best;
  }
  // 海岸の道（島を回る道）
  const COAST = ROADS.filter(function (r) { return r.t === "unclassified"; });
  function coastDist(x, z) { const s = nearestSeg(COAST, x, z); return s ? s.dist - s.w : Infinity; }
  // 海岸の道より海の側（道から 35m 以内）。ここは砂浜の色にし、木を置かない（2026-12-24 利用者の指摘）
  function seaward(x, z) {
    const s = nearestSeg(COAST, x, z);
    return !!s && s.dist < 14 && s.dist > s.w && SD(x, z) < SD(s.px, s.pz) - 0.5;
  }
  // 建物（画面の単位）。CIELA・VIENA は別に作る
  function nearestBld(at) {
    let best = -1, bd = Infinity;
    data.buildings.forEach(function (b, i) { const d = Math.hypot(b.x - at[0], b.z - at[1]); if (d < bd) { bd = d; best = i; } });
    return best;
  }
  const iC = nearestBld(CIELA_AT), iV = nearestBld(VIENA_AT);
  // VIENA の東（山側）にあった大きな家は、実際は VIENA の右手（海から見て）、南の路地を渡った所に建つ
  // （2026-12-24 利用者の指摘。地図のデータの位置より利用者の確認を正とする）。長い辺は路地に沿わせる
  const iBig = nearestBld(BIG_FROM);
  if (iBig >= 0 && Math.hypot(data.buildings[iBig].x - BIG_FROM[0], data.buildings[iBig].z - BIG_FROM[1]) < 4) {
    data.buildings[iBig] = Object.assign({}, data.buildings[iBig], { x: BIG_TO[0], z: BIG_TO[1], a: BIG_TO[2], cut: true });
  }
  const BLD = data.buildings.map(function (b, i) {
    const s = toScene(b.x, b.z);
    return { x: s[0], z: s[1], w: b.w / U, d: b.d / U, rot: Math.PI / 2 - b.a, area: b.w * b.d, cut: !!b.cut, kind: i === iC ? "ciela" : i === iV ? "viena" : "house" };
  });
  function nearBuilding(x, z) {
    let m = Infinity;
    for (const b of BLD) { const d = Math.hypot(x - b.x, z - b.z); if (d < m) m = d; }
    return m;
  }

  // ---------- 描画の土台 ----------
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, small ? 1.5 : 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  const canvas = renderer.domElement;
  canvas.className = "island-canvas";
  canvas.tabIndex = 0;
  canvas.setAttribute("role", "img");
  canvas.setAttribute("aria-label", "百島の福田の岬のあたりを、国土地理院の標高と建物の位置のデータから作った3D。クリックした場所へ人物が歩き、光る目印に近づくと説明が出ます。CIELA と VIENA の建物をクリックすると、宿のページが新しいタブで開きます");
  stage.appendChild(canvas);

  const scene = new THREE.Scene();
  scene.background = skyTexture();
  scene.fog = new THREE.Fog(new THREE.Color("#cfe3e6"), 120, 360);
  const camera = new THREE.PerspectiveCamera(34, 1, 0.5, 900);

  scene.add(new THREE.HemisphereLight("#fff6e0", "#2a6f78", 1.5));
  const sun = new THREE.DirectionalLight("#fff0cc", 2.7);
  sun.position.set(-40, 70, 30);
  sun.castShadow = true;
  const sm = small ? 1024 : 2048;
  sun.shadow.mapSize.set(sm, sm);
  Object.assign(sun.shadow.camera, { left: -75, right: 75, top: 75, bottom: -75, near: 1, far: 260 });
  sun.shadow.bias = -0.0006;
  scene.add(sun);

  const mats = {};
  function mat(color, extra) {
    const key = color + JSON.stringify(extra || {});
    if (!mats[key]) mats[key] = new THREE.MeshStandardMaterial(Object.assign({ color, roughness: 0.9, metalness: 0, flatShading: true }, extra));
    return mats[key];
  }
  function shade(m) { m.castShadow = true; m.receiveShadow = true; return m; }
  function box(w, h, d, color) { return shade(new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat(color))); }

  // ---------- 地形（標高のデータそのまま。色は模型の風合い） ----------
  const bx = L.box, GW = bx.x1 - bx.x0, GD = bx.z1 - bx.z0;
  const SX = small ? 150 : 260, SZ = small ? 150 : 260;
  const pg = new THREE.PlaneGeometry(GW, GD, SX, SZ);
  pg.rotateX(-Math.PI / 2);
  pg.translate((bx.x0 + bx.x1) / 2, 0, (bx.z0 + bx.z1) / 2);
  const pp = pg.attributes.position;
  for (let i = 0; i < pp.count; i++) pp.setY(i, H(pp.getX(i), pp.getZ(i)));
  const tg = pg.toNonIndexed();
  tg.computeVertexNormals();
  const tp = tg.attributes.position, tn = tg.attributes.normal;
  const cols = new Float32Array(tp.count * 3);
  const c = new THREE.Color(), deep = new THREE.Color("#1f5f86"), bed = new THREE.Color("#dcd2a6");
  const rand = rng(7);
  for (let i = 0; i < tp.count; i += 3) {
    const x = (tp.getX(i) + tp.getX(i + 1) + tp.getX(i + 2)) / 3;
    const z = (tp.getZ(i) + tp.getZ(i + 1) + tp.getZ(i + 2)) / 3;
    const h = (tp.getY(i) + tp.getY(i + 1) + tp.getY(i + 2)) / 3;
    const ny = (tn.getY(i) + tn.getY(i + 1) + tn.getY(i + 2)) / 3;
    const sd = SD(x, z), hm = h * U;
    const town = nearBuilding(x, z) < 11;
    if (sd <= 0 || hm <= 0.05) c.copy(bed).lerp(deep, Math.min(1, -hm / 9));
    else if (sd < 2) c.set("#d8c58f");                                  // 波打ちぎわ
    else if (hm < 2.6 && sd < 26 && !town) c.set("#f0e2b8");            // 砂浜
    else if (hm < 5 && seaward(x, z)) c.set("#f0e2b8");                 // 海岸の道より海の側も砂浜
    else if (roadDist(x, z) < 0) c.set("#b9bcb7");                      // 道
    else if (ny < 0.72) c.set("#9a9b84");                               // 崖
    else if (town || hm < 4) c.set("#93c46d");                           // 庭・畑
    else if (hm < 15) c.set("#6fa553");
    else if (hm < 35) c.set("#549446");
    else c.set("#41803d");
    c.multiplyScalar(0.95 + rand() * 0.08);
    for (let k = 0; k < 3; k++) { cols[(i + k) * 3] = c.r; cols[(i + k) * 3 + 1] = c.g; cols[(i + k) * 3 + 2] = c.b; }
  }
  tg.setAttribute("color", new THREE.BufferAttribute(cols, 3));
  const terrain = new THREE.Mesh(tg, new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 1, metalness: 0 }));
  terrain.receiveShadow = true;
  scene.add(terrain);
  // 地形の外の深い海の底
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(1800, 1800).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: "#1b557c" }));
  floor.position.y = -8.2;
  scene.add(floor);

  // ---------- 海（浅瀬は底の砂が透けて水色、沖は濃い青） ----------
  const WS = small ? 60 : 100;
  const wg = new THREE.PlaneGeometry(900, 900, WS, WS);
  wg.rotateX(-Math.PI / 2);
  const water = new THREE.Mesh(wg, new THREE.MeshStandardMaterial({ color: "#3aa7c2", transparent: true, opacity: 0.6, roughness: 0.25, metalness: 0.05, flatShading: true }));
  water.position.y = 0.05;
  water.receiveShadow = true;
  scene.add(water);
  const wp = wg.attributes.position;
  function waves(t) {
    for (let i = 0; i < wp.count; i++) {
      const x = wp.getX(i), z = wp.getZ(i);
      wp.setY(i, Math.sin(x * 0.11 + t * 0.8) * 0.12 + Math.cos(z * 0.14 + t * 1.1) * 0.1);
    }
    wp.needsUpdate = true;
  }
  waves(0);

  // ---------- 家 ----------
  // 当たり判定は、建物の向きに合わせた長方形
  const colliders = [];
  function addCollider(x, z, rot, hw, hd) { colliders.push({ x, z, c: Math.cos(rot), s: Math.sin(rot), hw, hd }); }
  function hitCollider(x, z, m) {
    for (let i = 0; i < colliders.length; i++) {
      const o = colliders[i], dx = x - o.x, dz = z - o.z;
      const lx = dx * o.c - dz * o.s, lz = dx * o.s + dz * o.c;
      if (Math.abs(lx) < o.hw + m && Math.abs(lz) < o.hd + m) return true;
    }
    return false;
  }
  function gable(w, d, rh, color, ridgeX) {
    const s = new THREE.Shape();
    const span = ridgeX ? d : w;
    s.moveTo(-span / 2 - 0.25, 0); s.lineTo(span / 2 + 0.25, 0); s.lineTo(0, rh); s.closePath();
    const len = (ridgeX ? w : d) + 0.5;
    const g = new THREE.ExtrudeGeometry(s, { depth: len, bevelEnabled: false });
    g.translate(0, 0, -len / 2);
    const m = shade(new THREE.Mesh(g, mat(color)));
    if (ridgeX) m.rotation.y = Math.PI / 2;
    return m;
  }
  function windows(g, w, h, d, n, color, floors) {
    const wm = mat(color || "#2a3940");
    for (let f = 0; f < (floors || 1); f++) for (let i = 0; i < n; i++) {
      const fh = h / (floors || 1);
      const m = new THREE.Mesh(new THREE.BoxGeometry(Math.min(0.7, w * 0.16), fh * 0.36, 0.06), wm);
      m.position.set(-w / 2 + (w / (n + 1)) * (i + 1), fh * (f + 0.58), d / 2 + 0.03);
      g.add(m);
    }
  }
  // 斜面に建つ家も宙に浮かないよう、四隅の一番低い所から壁を立てる
  function baseY(x, z, w, d, rot) {
    const cs = Math.cos(rot), sn = Math.sin(rot);
    let lo = Infinity, hi = -Infinity;
    [[-1, -1], [1, -1], [1, 1], [-1, 1], [0, 0]].forEach(function (q) {
      const lx = q[0] * w / 2, lz = q[1] * d / 2;
      const y = H(x + lx * cs + lz * sn, z - lx * sn + lz * cs);
      lo = Math.min(lo, y); hi = Math.max(hi, y);
    });
    return { lo: lo, hi: hi };
  }
  const ROOFS = ["#2c3f73", "#3d6fb5", "#b8413a", "#6f7c88", "#8a9399", "#3b4046", "#7c5a46", "#9aa5ad", "#4f7a56", "#5f7392"];
  const WALLS = ["#f3f3ef", "#f3f3ef", "#eceeea", "#e6e2d8", "#f3f3ef", "#3a3e42"];
  const hr = rng(31);
  function house(b) {
    const g = new THREE.Group();
    const w = b.w, d = b.d;
    const two = b.area > 95;
    const h = two ? 2.3 : 1.35;
    const flat = hr() < 0.2;
    const wall = WALLS[Math.floor(hr() * WALLS.length)];
    const roofC = ROOFS[Math.floor(hr() * ROOFS.length)];
    const y = baseY(b.x, b.z, w, d, b.rot);
    // 低い側に見える土台の分。斜面に移した家（cut）は低い側に合わせ、山側を斜面に埋める
    const base = b.cut ? y.lo + 0.1 : y.hi;
    const sink = b.cut ? 0.3 : y.hi - y.lo + 0.2;
    const walls = box(w, h + sink, d, wall);
    walls.position.y = (h + sink) / 2 - sink; g.add(walls);
    if (flat) {
      const slab = box(w + 0.2, 0.2, d + 0.2, wall === "#3a3e42" ? "#2b2f33" : "#e2e4e1");
      slab.position.y = h + 0.1; g.add(slab);
    } else {
      const roof = gable(w, d, Math.min(1.6, d * 0.42), roofC, true);
      roof.position.y = h; g.add(roof);
    }
    windows(g, w, h, d, w > 4 ? 3 : 2, null, two ? 2 : 1);
    g.position.set(b.x, base, b.z);
    g.rotation.y = b.rot;
    scene.add(g);
    addCollider(b.x, b.z, b.rot, w / 2, d / 2);
  }
  // 宿の正面（模型の +Z）を、建物の輪郭の向きのうち一番西（画面の手前、前の浜）に近い向きにそろえる。
  // 空撮写真では、CIELA の屋根の窓も VIENA のデッキも西の浜を向いている
  function faceSea(b) {
    const ex = 0, ez = 1;
    let best = b.rot, bd = -Infinity;
    for (let k = 0; k < 4; k++) {
      const r = b.rot + (k * Math.PI) / 2, dot = Math.sin(r) * ex + Math.cos(r) * ez;
      if (dot > bd) { bd = dot; best = r; }
    }
    return best;
  }
  function placeLodge(g, b, rot, hw, hd) {
    const y = baseY(b.x, b.z, hw * 2, hd * 2, rot);
    g.position.set(b.x, y.hi, b.z);
    g.rotation.y = rot;
    scene.add(g);
    addCollider(b.x, b.z, rot, hw, hd);
  }
  function umbrella(g, x, z) {
    const pole = box(0.05, 1.25, 0.05, "#8a5a32"); pole.position.set(x, 0.85, z); g.add(pole);
    const top = shade(new THREE.Mesh(new THREE.ConeGeometry(0.85, 0.32, 8), mat("#f2a24c"))); top.position.set(x, 1.5, z); g.add(top);
  }
  function table(g, x, z, w, d, color) {
    const t = box(w, 0.07, d, color || "#8f9396"); t.position.set(x, 0.62, z); g.add(t);
    const leg = box(0.12, 0.38, 0.12, "#5c6064"); leg.position.set(x, 0.42, z); g.add(leg);
  }

  // CIELA（写真から）：白い下見板の壁、青灰色の急な屋根が正面のポーチまで伸び、屋根に三角屋根の窓が2つ。
  // 前に灰色のデッキ、オレンジの傘が2本、オリーブの木、芝生の丸い石の炉
  function cielaHouse() {
    const g = new THREE.Group();
    const w = 3.1, d = 2.9, h = 1.25;
    const walls = box(w, h + 0.6, d, "#e9eef2"); walls.position.y = (h + 0.6) / 2 - 0.6; g.add(walls);
    // 下見板の筋
    for (let k = 1; k < 6; k++) { const l = box(w + 0.02, 0.025, d + 0.02, "#cfd6db"); l.position.y = (h / 6) * k; g.add(l); }
    // 屋根：奥の軒から棟へ、棟から正面のポーチの上まで長く下りる
    const s = new THREE.Shape();
    s.moveTo(-d / 2 - 0.15, h); s.lineTo(-d * 0.12, h + 1.95); s.lineTo(d / 2 + 1.05, h - 0.12); s.lineTo(d / 2 + 1.05, h - 0.24); s.lineTo(-d * 0.12, h + 1.8); s.lineTo(-d / 2 - 0.15, h - 0.12); s.closePath();
    const rg = new THREE.ExtrudeGeometry(s, { depth: w + 0.3, bevelEnabled: false });
    rg.translate(0, 0, -(w + 0.3) / 2);
    const roof = shade(new THREE.Mesh(rg, mat("#5b6b80"))); roof.rotation.y = -Math.PI / 2; g.add(roof);
    // 屋根の下の妻壁（左右の三角）
    const gs = new THREE.Shape();
    gs.moveTo(-d / 2, h); gs.lineTo(-d * 0.12, h + 1.78); gs.lineTo(d / 2, h + 0.46); gs.lineTo(d / 2, h); gs.closePath();
    const gg = new THREE.ExtrudeGeometry(gs, { depth: w - 0.02, bevelEnabled: false }); gg.translate(0, 0, -(w - 0.02) / 2);
    const gm = shade(new THREE.Mesh(gg, mat("#e9eef2"))); gm.rotation.y = -Math.PI / 2; g.add(gm);
    // 三角屋根の窓（ドーマー）2つ
    [-0.75, 0.75].forEach(function (dx) {
      const dz = 0.75, dy = h + 1.2; // 正面の屋根の面から前に出る位置
      const body = box(0.5, 0.5, 0.55, "#4d5b6e"); body.position.set(dx, dy, dz); g.add(body);
      const fr = box(0.36, 0.36, 0.04, "#f4f4f0"); fr.position.set(dx, dy, dz + 0.29); g.add(fr);
      const ds = new THREE.Shape(); ds.moveTo(-0.32, 0); ds.lineTo(0.32, 0); ds.lineTo(0, 0.3); ds.closePath();
      const dg = new THREE.ExtrudeGeometry(ds, { depth: 0.62, bevelEnabled: false }); dg.translate(0, 0, -0.31);
      const dr = shade(new THREE.Mesh(dg, mat("#4d5b6e"))); dr.position.set(dx, dy + 0.25, dz); g.add(dr);
    });
    // 正面の窓と戸、ポーチの白い柱
    [[-0.95, "#2a3940"], [0.95, "#2a3940"]].forEach(function (q) { const m = box(0.62, 0.5, 0.05, q[1]); m.position.set(q[0], 0.7, d / 2 + 0.03); g.add(m); });
    const door = box(0.4, 0.85, 0.05, "#c9b796"); door.position.set(0, 0.45, d / 2 + 0.03); g.add(door);
    [-w / 2 + 0.05, w / 2 - 0.05].forEach(function (px) { const p = box(0.08, h, 0.08, "#ffffff"); p.position.set(px, h / 2, d / 2 + 0.98); g.add(p); });
    // デッキ（2段）
    const deck = box(w + 0.6, 0.16, 1.5, "#8e9194"); deck.position.set(0, 0.08, d / 2 + 0.75); g.add(deck);
    const step = box(w * 0.6, 0.08, 0.4, "#9a9da0"); step.position.set(-0.3, 0.04, d / 2 + 1.65); g.add(step);
    table(g, -0.4, d / 2 + 0.75, 1.1, 0.5);
    umbrella(g, 0.3, d / 2 + 0.9);
    umbrella(g, w / 2 + 1.6, d / 2 + 1.2);
    // オリーブの木
    const ol = shade(new THREE.Mesh(new THREE.IcosahedronGeometry(0.42, 0), mat("#7f9b5a"))); ol.position.set(-0.9, 1.25, d / 2 + 0.7); g.add(ol);
    // 芝生の丸い石の炉
    const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.75, 0.05, 18), mat("#d8cfbd")); ring.position.set(1.4, 0.03, d / 2 + 2.6); g.add(ring);
    const pit = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.12, 14), mat("#8d8679")); pit.position.set(1.4, 0.07, d / 2 + 2.6); g.add(pit);
    return { g: g, hw: w / 2 + 0.3, hd: d / 2 + 0.6 };
  }
  // VIENA（写真から）：平らな屋根の灰色の塗り壁、木の枠の大きなガラス戸と横長の窓。
  // 海側に 50㎡ の赤茶のウッドデッキ（約 4.4 × 1.8）、灰色の鉄の柱にクリーム色の日よけ、白いジャグジー、灰色のソファ
  // 写真（素材/drive/viena_*.jpg）で確かめた形：
  //  正面（海側）の左端に縦長の窓、その右に木の枠の4枚のガラス戸と欄間、右に横長の窓。
  //  前に建物より少し広いウッドデッキと、幅いっぱいの2段の段。デッキ全体を鉄の柱の日よけ（波打つクリーム色の布）が覆う。
  //  壁ぎわに灰色のソファと1人掛け2脚・低いテーブル、右端に白い楕円の湯船、デッキの先に海を向いたデッキチェア2脚。
  function vienaHouse() {
    const g = new THREE.Group();
    const w = 4.4, d = 3.2, h = 1.4, F = d / 2;      // F：正面の壁
    const DW = w + 0.5, DD = 1.8, DH = 0.24;          // デッキの幅・奥行き・高さ（約 12 × 4.5m）
    const WOOD = "#8a4b2a", GLASS = "#2f3b40", STEEL = "#8f969b";
    function add(m, x, y, z) { m.position.set(x, y, z); g.add(m); return m; }
    // 平らな屋根の箱と、屋根のふち
    add(box(w, h + 0.6, d, "#c9ccca"), 0, (h + 0.6) / 2 - 0.6, 0);
    add(box(w + 0.1, 0.12, d + 0.1, "#d9dbd9"), 0, h + 0.06, 0);
    // 左端の縦長の窓
    add(box(0.42, 1.12, 0.05, WOOD), -1.85, 0.25 + 0.56, F + 0.02);
    add(box(0.34, 1.04, 0.06, GLASS), -1.85, 0.25 + 0.56, F + 0.03);
    // 4枚のガラス戸と欄間（木の枠と桟）
    const gx = -0.55, gw = 2.1, gh = 1.12;
    add(box(gw + 0.1, gh + 0.1, 0.05, WOOD), gx, 0.25 + gh / 2, F + 0.02);
    add(box(gw, gh, 0.06, GLASS), gx, 0.25 + gh / 2, F + 0.03);
    for (let k = 1; k < 4; k++) add(box(0.045, gh, 0.07, WOOD), gx - gw / 2 + (gw / 4) * k, 0.25 + gh / 2, F + 0.04);
    add(box(gw, 0.045, 0.07, WOOD), gx, 0.25 + gh * 0.7, F + 0.04);
    // 右の横長の窓
    add(box(0.98, 0.3, 0.04, WOOD), 1.4, 0.98, F + 0.02);
    add(box(0.9, 0.22, 0.06, GLASS), 1.4, 0.98, F + 0.03);
    // ウッドデッキ（板の目地を少し暗い色の細い帯で）と、幅いっぱいの2段の段
    add(box(DW, DH, DD, "#a5623f"), 0.15, DH / 2, F + DD / 2);
    for (let k = 1; k < 6; k++) add(box(DW, 0.01, 0.025, "#8f5233"), 0.15, DH + 0.005, F + (DD / 6) * k);
    add(box(DW, DH * 0.66, 0.3, "#9d5c3b"), 0.15, DH * 0.33, F + DD + 0.15);
    add(box(DW, DH * 0.33, 0.3, "#94573a"), 0.15, DH * 0.165, F + DD + 0.45);
    // 日よけ：壁ぎわと先の柱（灰色の鉄）、梁、壁から先へ少し下がる波打つ布
    const px0 = 0.15 - DW / 2 + 0.06, px1 = 0.15 + DW / 2 - 0.06, pz = F + DD - 0.06, top0 = h + 0.42, top1 = h + 0.22;
    [px0, px1].forEach(function (x) {
      add(box(0.08, top1 - DH, 0.08, STEEL), x, DH + (top1 - DH) / 2, pz);
      add(box(0.08, top0 - DH, 0.08, STEEL), x, DH + (top0 - DH) / 2, F + 0.06);
      const side = add(box(0.07, 0.07, DD - 0.1, STEEL), x, (top0 + top1) / 2, F + DD / 2);
      side.rotation.x = Math.atan2(top0 - top1, DD - 0.1);
    });
    add(box(DW - 0.04, 0.08, 0.08, STEEL), 0.15, top1, pz);
    const n = 8;
    for (let k = 0; k < n; k++) {
      const t = (k + 0.5) / n, sl = add(box(DW - 0.2, 0.035, DD / n + 0.02, k % 2 ? "#ece3cc" : "#f4eedd"), 0.15, top0 + (top1 - top0) * t - 0.05 - (k % 2) * 0.05, F + 0.06 + (DD - 0.12) * t);
      sl.rotation.x = Math.atan2(top0 - top1, DD);
    }
    // 壁ぎわのソファ（座面と背もたれ）、1人掛け2脚、低いテーブル
    const SOFA = "#8d979c", y0 = DH;
    add(box(1.1, 0.16, 0.34, SOFA), -0.75, y0 + 0.14, F + 0.3);
    add(box(1.1, 0.2, 0.08, SOFA), -0.75, y0 + 0.3, F + 0.15);
    [[-1.55, 0.75], [0.05, 0.75]].forEach(function (q) {
      add(box(0.36, 0.16, 0.34, SOFA), q[0], y0 + 0.14, F + q[1]);
      add(box(0.36, 0.18, 0.07, "#3f4448"), q[0], y0 + 0.29, F + q[1] - 0.15);
    });
    add(box(0.6, 0.05, 0.32, "#6b7074"), -0.75, y0 + 0.2, F + 0.8);
    // 右端の白い楕円の湯船
    const tub = add(shade(new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.27, 0.24, 18), mat("#f4f4f2"))), 1.75, y0 + 0.12, F + 0.42);
    tub.scale.set(1.55, 1, 1);
    const wat = add(new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.25, 0.02, 18), mat("#9fd8e2")), 1.75, y0 + 0.23, F + 0.42);
    wat.scale.set(1.55, 1, 1);
    // デッキの先の、海を向いたデッキチェア2脚（帆布と黒い脚）
    [0.55, 1.15].forEach(function (x) {
      const seat = add(box(0.34, 0.03, 0.4, "#c9a56b"), x, y0 + 0.16, F + DD - 0.35);
      seat.rotation.x = -0.25;
      const back = add(box(0.34, 0.36, 0.03, "#c9a56b"), x, y0 + 0.3, F + DD - 0.58);
      back.rotation.x = 0.45;
      add(box(0.36, 0.14, 0.03, "#2b2f33"), x, y0 + 0.07, F + DD - 0.2);
    });
    return { g: mergeByMaterial(g), hw: DW / 2, hd: F + DD + 0.6, front: F + DD + 0.6 };
  }
  // 同じ色の部品を1つの形にまとめる（描く回数を減らし、古いスマホでも重くしない）
  function mergeByMaterial(g) {
    const groups = new Map();
    g.updateMatrixWorld(true);
    g.children.forEach(function (m) {
      if (!m.isMesh) return;
      const geo = (m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone());
      geo.applyMatrix4(m.matrix);
      if (!groups.has(m.material)) groups.set(m.material, []);
      groups.get(m.material).push(geo);
    });
    const out = new THREE.Group();
    groups.forEach(function (geos, material) {
      let n = 0; geos.forEach(function (q) { n += q.attributes.position.count; });
      const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3);
      let o = 0;
      geos.forEach(function (q) { pos.set(q.attributes.position.array, o * 3); nor.set(q.attributes.normal.array, o * 3); o += q.attributes.position.count; q.dispose(); });
      const geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
      geo.setAttribute("normal", new THREE.BufferAttribute(nor, 3));
      geo.computeBoundingSphere();
      out.add(shade(new THREE.Mesh(geo, material)));
    });
    return out;
  }

  // クリックすると宿のページを開くもの（建物と名札）
  const links = [];
  let CIELA = null, VIENA = null;
  BLD.forEach(function (b) {
    if (b.kind === "house") { house(b); return; }
    let rot = faceSea(b);
    const m = b.kind === "ciela" ? cielaHouse() : vienaHouse();
    // VIENA は海岸の道に面して建ち、道の向こうが砂浜（2026-12-24 利用者の指摘）。
    // 海岸の道（島を回る道）のうち一番近い所に、海の側を正面にして、デッキの段が道の端に付く位置まで寄せる。
    // 住宅地の路地を選ぶとデッキが横を向くので、海岸の道だけを見る
    // 2026-12-24 の2回目の指摘：建物の角度は、海岸の道との角から東へ延びる左側の路地に沿わせる（地図の輪郭も同じ向き）。
    // 正面（デッキと日よけ）は路地に沿って海の側へ向け、路地の南に建て、デッキの段が海岸の道の端に付くまで寄せる
    if (b.kind === "viena") {
      const lane = nearestSeg(ROADS.filter(function (r) { return r.t !== "unclassified"; }), b.x, b.z);
      const len = Math.hypot(lane.dx, lane.dz);
      let fx = lane.dx / len, fz = lane.dz / len;                       // 路地に沿う向き
      if (SD(lane.px + fx * 6, lane.pz + fz * 6) > SD(lane.px - fx * 6, lane.pz - fz * 6)) { fx = -fx; fz = -fz; } // 海の側へ
      let nx = -fz, nz = fx;                                             // 路地に直角、建物の側へ
      if ((b.x - lane.px) * nx + (b.z - lane.pz) * nz < 0) { nx = -nx; nz = -nz; }
      rot = Math.atan2(fx, fz);
      const off = m.hw + lane.w + 0.15;                                  // 路地の端から建物の横の壁まで
      let s0 = -12;
      for (let s = -12; s <= 12; s += 0.05) {
        const cx = lane.px + nx * off + fx * s, cz = lane.pz + nz * off + fz * s;
        const ok = [-1, 0, 1].every(function (k) { return coastDist(cx + fx * m.front + nx * m.hw * k, cz + fz * m.front + nz * m.hw * k) >= 0.1; });
        if (!ok) break;
        s0 = s;
      }
      b.x = lane.px + nx * off + fx * s0;
      b.z = lane.pz + nz * off + fz * s0;
    }
    placeLodge(m.g, b, rot, m.hw, m.hd);
    m.g.userData.url = b.kind === "ciela" ? CIELA_URL : VIENA_URL;
    links.push(m.g);
    // 説明の目印はデッキの前（海側）
    const o = { x: b.x + Math.sin(rot) * (m.hd + 1.6), z: b.z + Math.cos(rot) * (m.hd + 1.6), bx: b.x, bz: b.z };
    // 検査：宿の正面（デッキ側）が海に近い側を向いているか。外れたら確認用の表示で警告する（2026-12-24 向きの取り違えが2回あったため）
    if (SD(o.x, o.z) >= SD(b.x - Math.sin(rot) * 6, b.z - Math.cos(rot) * 6) && location.search.indexOf("islanddebug") >= 0) {
      console.warn("[island] " + b.kind + " の正面が海を向いていません");
    }
    if (b.kind === "ciela") CIELA = o; else VIENA = o;
  });

  function label(text) {
    const cv = document.createElement("canvas");
    cv.width = 256; cv.height = 96;
    const x = cv.getContext("2d");
    x.fillStyle = "rgba(255,255,255,0.94)";
    x.beginPath(); x.roundRect(8, 14, 240, 68, 34); x.fill();
    x.fillStyle = "#0a3d45";
    x.font = "600 40px 'Cormorant Garamond', Georgia, serif";
    x.textAlign = "center"; x.textBaseline = "middle";
    x.fillText(text, 128, 50);
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthWrite: false }));
    sp.scale.set(3.2, 1.2, 1);
    return sp;
  }
  const lc = label("CIELA"); lc.position.set(CIELA.bx, H(CIELA.bx, CIELA.bz) + 5.4, CIELA.bz); lc.userData.url = CIELA_URL; scene.add(lc); links.push(lc);
  const lv = label("VIENA"); lv.position.set(VIENA.bx, H(VIENA.bx, VIENA.bz) + 4.4, VIENA.bz); lv.userData.url = VIENA_URL; scene.add(lv); links.push(lv);

  // ---------- 木（丸い広葉樹。山は密に、集落はまばらに） ----------
  const treeR = rng(11);
  const spots = [];
  const want = small ? 900 : 1700;
  const TX0 = Math.max(bx.x0, -90), TX1 = Math.min(bx.x1, 150), TZ0 = Math.max(bx.z0, -175), TZ1 = Math.min(bx.z1, 60);
  for (let i = 0; i < 26000 && spots.length < want; i++) {
    const x = TX0 + treeR() * (TX1 - TX0), z = TZ0 + treeR() * (TZ1 - TZ0);
    const sd = SD(x, z);
    if (sd < 9) continue;
    const h = H(x, z);
    const town = nearBuilding(x, z) < 12;
    if ((town || h * U < 4) && treeR() > 0.05) continue;
    if (roadDist(x, z) < 1.2) continue;
    if (hitCollider(x, z, 1.2)) continue;
    spots.push({ x, z, h, s: 0.9 + treeR() * 1.0 });
  }
  // 砂浜（地形の色で砂にする所と、そのふち）には木を置かない（2026-12-24 利用者の指摘：CIELA の左の浜に木があった）
  for (let i = spots.length - 1; i >= 0; i--) {
    const t = spots[i];
    if ((t.h * U < 3.4 && SD(t.x, t.z) < 30 && nearBuilding(t.x, t.z) >= 8) || (t.h * U < 5 && seaward(t.x, t.z))) spots.splice(i, 1);
  }
  const leaves = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1.15, 0), mat("#ffffff"), spots.length);
  const trunks = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.14, 0.2, 1, 5), mat("#7a5a3c"), spots.length);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), ps = new THREE.Vector3(), tc = new THREE.Color();
  const greens = ["#3f7d43", "#4f9150", "#5ea255", "#46883f"];
  spots.forEach(function (t, i) {
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), treeR() * 6.28);
    sc.set(t.s, t.s * (0.85 + treeR() * 0.3), t.s);
    ps.set(t.x, t.h + 1.4 * t.s, t.z); m4.compose(ps, q, sc); leaves.setMatrixAt(i, m4);
    tc.set(greens[Math.floor(treeR() * greens.length)]).multiplyScalar(0.9 + treeR() * 0.2); leaves.setColorAt(i, tc);
    ps.set(t.x, t.h + 0.5 * t.s, t.z); m4.compose(ps, q, sc); trunks.setMatrixAt(i, m4);
  });
  leaves.castShadow = trunks.castShadow = true;
  scene.add(leaves, trunks);

  // ---------- 遠くの景色（北東の本土の山並み・アーチの橋・造船所。位置は大まかな方角だけ） ----------
  const farR = rng(23);
  function mountain(x, z, r, h, color) {
    const m = new THREE.Mesh(new THREE.ConeGeometry(r, h, 7), mat(color));
    m.position.set(x, h / 2 - 2, z); m.rotation.y = farR() * 6.28; scene.add(m);
  }
  for (let i = 0; i < 16; i++) mountain(-260 + i * 32 + farR() * 12, -250 - farR() * 30, 34 + farR() * 18, 28 + farR() * 26, i % 2 ? "#5e8d93" : "#6b989d");
  for (let i = 0; i < 7; i++) mountain(-240 - farR() * 20, -170 + i * 26, 30 + farR() * 10, 18 + farR() * 14, "#6f9ca1");
  // アーチの橋
  const bridge = new THREE.Group();
  const deckB = box(90, 1, 2.4, "#f1f2ef"); deckB.position.y = 5; bridge.add(deckB);
  [-18, 18].forEach(function (bx2) {
    const arc = new THREE.Mesh(new THREE.TorusGeometry(15, 0.6, 6, 24, Math.PI), mat("#f6f6f3"));
    arc.position.set(bx2, 5, 0); bridge.add(arc);
  });
  bridge.position.set(-120, 0, -225); bridge.rotation.y = 0.12;
  scene.add(bridge);
  // 造船所（クレーンと大きな船）
  const yard = new THREE.Group();
  const ground = box(70, 1.4, 18, "#d8d8d2"); ground.position.y = 0.6; yard.add(ground);
  for (let i = 0; i < 6; i++) {
    const tw = box(1.2, 16, 1.2, "#f3f3ef"); tw.position.set(-28 + i * 11, 8, -3); yard.add(tw);
    const jib = box(13, 1, 1, "#f3f3ef"); jib.position.set(-24 + i * 11, 15.5, -3); yard.add(jib);
  }
  const hull = box(42, 4, 7, "#a63a3d"); hull.position.set(4, 1.6, 13); yard.add(hull);
  const deckS = box(40, 1, 6, "#3f4448"); deckS.position.set(4, 4, 13); yard.add(deckS);
  yard.position.set(-240, 0, -225); yard.rotation.y = 0.25;
  scene.add(yard);
  // カヤック（岬の西の海）
  let kc = { x: L.tip.x + 8, z: L.tip.z + 6 };
  for (let k = 0; k < 60 && H(kc.x, kc.z) > -1.2; k++) kc.z += 1.5;
  kc.z += 6;
  const kayak = new THREE.Group();
  const kh = shade(new THREE.Mesh(new THREE.CapsuleGeometry(0.28, 2, 3, 8), mat("#e85a9a")));
  kh.rotation.x = Math.PI / 2; kayak.add(kh);
  const kp = shade(new THREE.Mesh(new THREE.SphereGeometry(0.28, 8, 6), mat("#f6d7b8"))); kp.position.y = 0.45; kayak.add(kp);
  scene.add(kayak);

  // ---------- 目印 ----------
  const top = L.top, tip = L.tip;
  const pois = [
    // 宿の紹介は、公式サイトの各宿のページ（2026-12-23 に確認）に書かれている事実だけ。料金は変わるので載せない
    { place: "高掛の宿（瀬戸内隠れ家リゾート）", title: "CIELA（シエラ）", body: "デッキを降りれば、すぐ目の前が砂浜。1日1組限定の一棟貸しで、8名様まで泊まれます。釣りやBBQ、焚き火を楽しめる、海辺の貸別荘です。", url: CIELA_URL, link: "CIELA のページを見る", x: CIELA.x, z: CIELA.z },
    { place: "高掛の宿（瀬戸内隠れ家リゾート）", title: "VIENA（ビエナ）", body: "瀬戸内の多島美を、ジャグジーから独り占め。海に面した50㎡のウッドデッキがある一棟貸しで、6名様まで泊まれます。", url: VIENA_URL, link: "VIENA のページを見る", x: VIENA.x, z: VIENA.z },
    { place: "砂浜の先", title: "尾道から船で約25分", body: "高掛は尾道の市街地から船で島に通いながら、宿の仕事を AI の仕組みで回しています。", x: tip.x, z: tip.z },
    { place: "森の上", title: "次は、あなたの仕事の番です", body: "宿で動いている仕組みと同じ考え方で、地域の会社の業務の自動化をお手伝いします。まずは無料相談（30分）でお話を聞かせてください。", x: top.x, z: top.z }
  ];
  const gem = new THREE.OctahedronGeometry(0.5);
  const ringG = new THREE.RingGeometry(1.05, 1.35, 40);
  ringG.rotateX(-Math.PI / 2);
  pois.forEach(function (p) {
    p.y = H(p.x, p.z);
    p.gem = new THREE.Mesh(gem, new THREE.MeshStandardMaterial({ color: "#f2c230", emissive: "#f2c230", emissiveIntensity: 0.55, flatShading: true }));
    p.gem.castShadow = true;
    p.gem.position.set(p.x, p.y + 2.4, p.z);
    p.ring = new THREE.Mesh(ringG, new THREE.MeshBasicMaterial({ color: "#f2c230", transparent: true, opacity: 0.85, depthWrite: false }));
    p.ring.position.set(p.x, p.y + 0.07, p.z);
    scene.add(p.gem, p.ring);
  });

  // ---------- 人物 ----------
  const walker = new THREE.Group();
  const body = shade(new THREE.Mesh(new THREE.CapsuleGeometry(0.34, 0.55, 4, 10), mat("#f2c230")));
  body.position.y = 0.62;
  const head = shade(new THREE.Mesh(new THREE.SphereGeometry(0.3, 16, 12), mat("#ffe7cc", { flatShading: false })));
  head.position.y = 1.33;
  const eyeM = mat("#1d2427", { flatShading: false });
  [-0.11, 0.11].forEach(function (ex) {
    const e = new THREE.Mesh(new THREE.SphereGeometry(0.045, 8, 6), eyeM);
    e.position.set(ex, 1.37, 0.27); walker.add(e);
  });
  const scarf = new THREE.Mesh(new THREE.TorusGeometry(0.27, 0.07, 6, 16), mat("#0e6a73"));
  scarf.rotation.x = Math.PI / 2; scarf.position.y = 1.07;
  walker.add(body, head, scarf);
  walker.scale.setScalar(1.25);
  scene.add(walker);
  // 始まりは CIELA と VIENA の間の浜（陸に入るまで岬の中ほどへ寄せる）
  const start = { x: (CIELA.x + VIENA.x) / 2, z: (CIELA.z + VIENA.z) / 2 };
  for (let k = 0; k < 40 && (H(start.x, start.z) < 0.4 || hitCollider(start.x, start.z, 0.6)); k++) { start.x *= 0.95; start.z *= 0.95; }
  walker.position.set(start.x, H(start.x, start.z), start.z);
  walker.rotation.y = 0.8;

  const ripple = new THREE.Mesh(new THREE.RingGeometry(0.3, 0.42, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: "#ffffff", transparent: true, opacity: 0, depthWrite: false }));
  scene.add(ripple);
  let rippleT = 1;

  // ---------- 操作 ----------
  const keys = {};
  let target = null, yaw = 0.8, phase = 0, heroVisible = true, firstMove = true;
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
  const hint = heroEl.querySelector(".island-hint");
  if (hint) hint.hidden = false;

  function pick(e) {
    const r = canvas.getBoundingClientRect();
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    const hit = ray.intersectObject(terrain, false)[0];
    if (linkAt() ) return; // 宿の建物の上では歩かせない（開くのは click のとき1回だけ）
    if (hit && hit.point.y > 0.3) {
      target = hit.point.clone();
      ripple.position.set(target.x, target.y + 0.08, target.z);
      rippleT = 0;
      kick();
    }
  }
  // 直前に setFromCamera した光線で、宿の建物・名札が地面より手前に当たるかを調べ、当たった宿の URL を返す
  function linkAt() {
    const g = ray.intersectObject(terrain, false)[0];
    const lh = ray.intersectObjects(links, true)[0];
    if (!lh || (g && lh.distance > g.distance + 0.5)) return null;
    let o = lh.object;
    while (o && !o.userData.url) o = o.parent;
    return o ? o.userData.url : null;
  }
  function rayFrom(e) {
    const r = canvas.getBoundingClientRect();
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
  }
  // クリック1回につき1回だけ開く（押したまま動かしたときは開かない）
  canvas.addEventListener("click", function (e) {
    if (clickFrom && Math.hypot(e.clientX - clickFrom.x, e.clientY - clickFrom.y) > 8) return;
    rayFrom(e);
    const url = linkAt();
    if (url) window.open(url, "_blank", "noopener");
  });
  // 宿の建物の上では指の形にして、押せると分かるようにする
  canvas.addEventListener("pointermove", function (e) {
    if (e.pointerType !== "mouse" || dragging) return;
    rayFrom(e);
    canvas.style.cursor = linkAt() ? "pointer" : "";
  });
  let clickFrom = null;
  canvas.addEventListener("pointerdown", function (e) { clickFrom = { x: e.clientX, y: e.clientY }; });
  let down = null, dragging = false;
  canvas.addEventListener("pointerdown", function (e) {
    down = { x: e.clientX, y: e.clientY };
    canvas.classList.remove("kbd");
    canvas.focus({ preventScroll: true });
    if (e.pointerType === "mouse") { dragging = true; pick(e); }
  });
  canvas.addEventListener("pointermove", function (e) { if (dragging && (e.buttons & 1)) pick(e); });
  window.addEventListener("pointerup", function (e) {
    if (down && e.pointerType !== "mouse" && Math.hypot(e.clientX - down.x, e.clientY - down.y) < 12) pick(e);
    dragging = false; down = null;
  });
  const KEYMAP = { KeyW: "u", KeyS: "d", KeyA: "l", KeyD: "r", ArrowUp: "u", ArrowDown: "d", ArrowLeft: "l", ArrowRight: "r" };
  window.addEventListener("keydown", function (e) {
    const k = KEYMAP[e.code];
    if (!k || !heroVisible || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.target.closest && e.target.closest("input, textarea, select")) return;
    if (e.code.indexOf("Arrow") === 0) {
      if (document.activeElement !== canvas) return;
      e.preventDefault();
    }
    keys[k] = true; target = null; kick();
  });
  window.addEventListener("keyup", function (e) {
    const k = KEYMAP[e.code]; if (k) keys[k] = false;
    if (e.key === "Tab" && document.activeElement === canvas) canvas.classList.add("kbd");
  });
  window.addEventListener("blur", function () { for (const k in keys) keys[k] = false; });

  // ---------- 説明のカード ----------
  const card = heroEl.querySelector(".island-card");
  let current = null;
  function showCard(p) {
    if (!card) return;
    current = p;
    if (!p) { card.classList.remove("is-in"); return; }
    card.querySelector(".island-card-place").textContent = p.place;
    card.querySelector(".island-card-title").textContent = p.title;
    card.querySelector(".island-card-body").textContent = p.body;
    const a = card.querySelector(".island-card-link");
    if (a) {
      if (p.url) { a.href = p.url; a.textContent = p.link; a.hidden = false; }
      else { a.hidden = true; a.removeAttribute("href"); }
    }
    card.hidden = false;
    card.classList.remove("is-in"); void card.offsetWidth; card.classList.add("is-in");
    p.ring.material.color.set("#ffffff");
  }

  // ---------- カメラ（空撮写真と同じく、西の海の上空から東を見る） ----------
  const camOff = small ? new THREE.Vector3(-8, 72, 108) : new THREE.Vector3(-8, 38, 92);
  const lookShift = small ? new THREE.Vector3(2, 0, 22) : new THREE.Vector3(-22, 0, -12);
  // 確認用（URL に islanddebug があるときだけ）：カメラを近づけて細部を見る
  if (location.search.indexOf("islanddebug") >= 0) window.__island = { camOff: camOff, lookShift: lookShift, walker: function () { return walker; }, CIELA: CIELA, VIENA: VIENA, renderer: renderer, kick: function () { needsRender = true; } };
  const look = new THREE.Vector3().copy(walker.position).add(lookShift);
  camera.position.copy(look).add(reduced ? camOff : new THREE.Vector3(-60, 120, 130));
  camera.lookAt(look);
  const camGoal = new THREE.Vector3(), lookGoal = new THREE.Vector3(), dir = new THREE.Vector3();
  // 画面の上下左右を、カメラの向きに合わせた地面の向きにする
  const fwd = new THREE.Vector3(-camOff.x, 0, -camOff.z).normalize();
  const right = new THREE.Vector3(-fwd.z, 0, fwd.x);

  function blocked(x, z) {
    if (H(x, z) < 0.3) return true;
    return hitCollider(x, z, 0.25);
  }

  function update(dt) {
    const kx = (keys.r ? 1 : 0) - (keys.l ? 1 : 0), kz = (keys.u ? 1 : 0) - (keys.d ? 1 : 0);
    dir.set(0, 0, 0);
    if (kx || kz) { dir.addScaledVector(right, kx).addScaledVector(fwd, kz).normalize(); }
    else if (target) {
      dir.set(target.x - walker.position.x, 0, target.z - walker.position.z);
      const dist = dir.length();
      if (dist < 0.25) { target = null; dir.set(0, 0, 0); } else dir.divideScalar(dist);
    }
    let moving = false;
    if (dir.lengthSq() > 0) {
      const step = 8 * dt;
      const nx = walker.position.x + dir.x * step, nz = walker.position.z + dir.z * step;
      if (!blocked(nx, nz)) { walker.position.x = nx; walker.position.z = nz; moving = true; }
      else if (!blocked(nx, walker.position.z)) { walker.position.x = nx; moving = true; }
      else if (!blocked(walker.position.x, nz)) { walker.position.z = nz; moving = true; }
      else target = null;
      if (moving) {
        const want = Math.atan2(dir.x, dir.z);
        let dy = want - yaw;
        while (dy > Math.PI) dy -= Math.PI * 2;
        while (dy < -Math.PI) dy += Math.PI * 2;
        yaw += dy * Math.min(1, dt * 12);
        walker.rotation.y = yaw;
        phase += dt * 13;
        if (firstMove && hint) { firstMove = false; hint.classList.add("is-used"); }
      }
    }
    const ground = H(walker.position.x, walker.position.z);
    walker.position.y = ground + (moving ? Math.abs(Math.sin(phase)) * 0.14 : 0);
    body.rotation.z = moving ? Math.sin(phase) * 0.08 : 0;

    let near = null;
    for (let i = 0; i < pois.length; i++) {
      if (Math.hypot(walker.position.x - pois[i].x, walker.position.z - pois[i].z) < 3) { near = pois[i]; break; }
    }
    if (near !== current) showCard(near);

    lookGoal.copy(walker.position).add(lookShift); lookGoal.y = ground * 0.5;
    camGoal.copy(lookGoal).add(camOff);
    const k = reduced ? 1 : 1 - Math.exp(-dt * 3.2);
    look.lerp(lookGoal, k);
    camera.position.lerp(camGoal, k);
    camera.lookAt(look);
    return moving || camera.position.distanceToSquared(camGoal) > 0.0004;
  }

  // ---------- 動き続けるもの（波・目印・カヤック） ----------
  let t = 0;
  function ambient(dt) {
    t += dt;
    waves(t);
    pois.forEach(function (p, i) {
      p.gem.rotation.y += dt * 1.4;
      p.gem.position.y = p.y + 2.4 + Math.sin(t * 2 + i) * 0.2;
    });
    const a = t * 0.05;
    kayak.position.set(kc.x + Math.cos(a) * 9, 0.25 + Math.sin(t * 1.6) * 0.05, kc.z + Math.sin(a) * 4);
    kayak.rotation.y = -a;
  }
  ambient(0);

  // ---------- 大きさ・表示中かどうか ----------
  function resize() {
    const w = stage.clientWidth, h = stage.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.fov = w / h < 0.8 ? 46 : 34;
    camera.updateProjectionMatrix();
    needsRender = true;
  }
  new ResizeObserver(resize).observe(stage);
  resize();
  if ("IntersectionObserver" in window) {
    new IntersectionObserver(function (en) { heroVisible = en[0].isIntersecting; }).observe(heroEl);
  }
  document.addEventListener("hero-motion", function (e) { stopped = e.detail.stopped; kick(); });
  // 最初の画面の「道のり」の映像（journey.js）が島を覆っている間は描かない。
  // 覆いが外れたときに、上空から降りてくる登場が始まる
  let held = heroEl.classList.contains("is-journey");
  document.addEventListener("journey", function (e) { held = !e.detail.island; last = performance.now(); kick(); });
  function kick() { needsRender = true; }

  let last = performance.now();
  function loop(now) {
    requestAnimationFrame(loop);
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (!heroVisible || document.hidden || held) return;
    const active = update(dt);
    if (rippleT < 1) {
      rippleT = Math.min(1, rippleT + dt * 1.6);
      ripple.scale.setScalar(1 + rippleT * 3);
      ripple.material.opacity = 0.9 * (1 - rippleT);
    }
    if (!stopped) ambient(dt);
    if (stopped && !active && !needsRender && rippleT >= 1) return;
    renderer.render(scene, camera);
    needsRender = false;
  }
  requestAnimationFrame(loop);
  heroEl.classList.add("is-3d");

  function skyTexture() {
    const cv = document.createElement("canvas");
    cv.width = 4; cv.height = 256;
    const x = cv.getContext("2d");
    const g = x.createLinearGradient(0, 0, 0, 256);
    g.addColorStop(0, "#8cc6e4"); g.addColorStop(0.55, "#c4e0ea"); g.addColorStop(1, "#e6f0ee");
    x.fillStyle = g; x.fillRect(0, 0, 4, 256);
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }
}

if (stage && heroEl && webglOK()) {
  boot().catch(function (e) { console.warn("island3d:", e); });
}
