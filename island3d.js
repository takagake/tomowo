// 百島の 3D（2026-12-23 追加・2026-12-24、地形と建物を実際のデータで作り直し）
// 福田の岬のあたり約700m四方を、国土地理院の5mの標高と、建物の輪郭（OpenStreetMap・国土地理院 基盤地図情報）から組み立てる。
// 色づかいは模型の風合いのまま。CIELA・VIENA は写真を見て形と色を作った。ほかの家の屋根の色・高さは簡略化した推定。
// 人物はクリック・タップした場所へ歩き、光る目印に近づくと説明が出る（CIELA・VIENA は宿の紹介）。宿の建物をクリックすると宿の公式ページを新しいタブで開く。
// 部品: three.js 0.188.0（vendor/three/、MIT ライセンス）。3D が使えない端末・データを読めないときは何もしない（CSS の背景写真が見える）。
// 右下のコントローラー（.island-pad）でも動かせる。十字キーで歩き、A でジャンプ、B で近くの人とあいさつ。
// 動きを減らす設定では、波や目印の動きを止め、人物を動かしたときだけ描き直す。
// データは build_island_data.py が作る media/island/momoshima.json（メートル、x=東、z=南）。
import * as THREE from "./vendor/three/three.module.js";

const stage = document.querySelector("[data-island]");
const heroEl = document.querySelector(".hero--island");
// 起動はファイルの最後（下の定数がすべて決まってから）

// 宿の公式ページ（運営者の宿の事業。新事業とは別のサイト）
const CIELA_URL = "https://setouchikakuregaresorts.jp/ciela/";
const VIENA_URL = "https://setouchikakuregaresorts.jp/viena/";
const ACT_URL = "https://setouchikakuregaresorts.jp/activity/";
const SAUNA_URL = "https://setouchikakuregaresorts.jp/activity/sauna/";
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
  canvas.setAttribute("aria-label", "百島の福田の岬のあたりを、国土地理院の標高と建物の位置のデータから作った3D。クリックした場所へ人物が歩き、光る目印に近づくと説明が出ます。海ではトリマランカヤックと SUP、浜ではビーチサウナを楽しむ人と、釣りをする親子が動いています。人物は海に入ると水着に着替えて泳ぎます。CIELA と VIENA の建物をクリックすると、宿のページが新しいタブで開きます");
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

  // 宿の名札はゴシック体（サイトの本文と同じ Zen Kaku Gothic New・2026-12-31 利用者の依頼）。
  // 書体の読み込みが名札より遅いときは、読み込み後に描き直す
  const TAG_FONT = "700 100px 'Zen Kaku Gothic New', 'Hiragino Sans', sans-serif";
  function label(text) {
    const cv = document.createElement("canvas");
    cv.width = 512; cv.height = 192;
    const x = cv.getContext("2d");
    function paint() {
    x.clearRect(0, 0, 512, 192);
    x.fillStyle = "rgba(255,255,255,0.94)";
    x.beginPath(); x.roundRect(8, 8, 496, 148, 74); x.fill();
    x.beginPath(); x.moveTo(232, 154); x.lineTo(280, 154); x.lineTo(256, 186); x.fill(); // 建物を指すしっぽ
    x.fillStyle = "#0a3d45";
    x.font = TAG_FONT; x.letterSpacing = "6px";
    x.textAlign = "center"; x.textBaseline = "middle";
    x.fillText(text, 256, 84);
    }
    paint();
    const tex = new THREE.CanvasTexture(cv);
    if (document.fonts && document.fonts.load) document.fonts.load(TAG_FONT, text).then(function () { paint(); tex.needsUpdate = true; kick(); }).catch(function () {});
    tex.colorSpace = THREE.SRGBColorSpace;
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthWrite: false }));
    sp.center.set(0.5, 0); // しっぽの先を基準にして、上へ大きくなる
    return sp;
  }
  // 宿の名札は、カメラの遠さや画面の大きさによらず、画面の上でいつも読める大きさにする（幅の px・2026-12-28）
  const tagAt = new THREE.Vector3();
  function draw() {
    const h = stage.clientHeight || 1, px = stage.clientWidth < 960 ? 72 : 92;
    camera.updateMatrixWorld();
    [lc, lv].forEach(function (sp) {
      const depth = -tagAt.copy(sp.position).applyMatrix4(camera.matrixWorldInverse).z;
      const w = Math.max(0.1, depth) * 2 * Math.tan(camera.fov * Math.PI / 360) / h * px;
      sp.scale.set(w, w * 0.375, 1);
      // 建物が画面の端にあるときは、名札が切れないように内側へ寄せる
      const W = stage.clientWidth, x = (tagAt.copy(sp.position).project(camera).x + 1) / 2 * W;
      sp.center.x = x < 0 || x > W ? 0.5 : Math.max(0.1, Math.min(0.9, Math.max((x + px - W + 6) / px, Math.min(0.5, (x - 6) / px))));
    });
    renderer.render(scene, camera);
  }
  const lc = label("CIELA"); lc.position.set(CIELA.bx, H(CIELA.bx, CIELA.bz) + 4.9, CIELA.bz); lc.userData.url = CIELA_URL; scene.add(lc); links.push(lc);
  const lv = label("VIENA"); lv.position.set(VIENA.bx, H(VIENA.bx, VIENA.bz) + 3.9, VIENA.bz); lv.userData.url = VIENA_URL; scene.add(lv); links.push(lv);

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
  // ---------- 人と海の遊び（2026-12-28 追加。3頭身の人・トリマランカヤック・SUP・ビーチサウナ） ----------
  // 形と色は写真と公式ページの説明に合わせた（トリマランはパドルではなくペダルとレバーで進み、帆を張れる。ネットに寝そべれる）。
  // 位置は浜の並びの中の大まかなもの。人・船は見やすいよう、家より大きめの縮尺にしている。
  // 動かない部品は色ごと1つの形にまとめ、描く回数を減らす（人1人＝体と手足の5回）
  const toyMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0 });
  const toySail = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }); // 帆は日が透けて見えるよう、影で暗くしない
  function fuse(parts, material) {
    let n = 0;
    const list = parts.map(function (p) {
      const geo = p.g.index ? p.g.toNonIndexed() : p.g;
      const o = new THREE.Object3D();
      if (p.p) o.position.set(p.p[0], p.p[1], p.p[2]);
      if (p.r) o.rotation.set(p.r[0], p.r[1], p.r[2]);
      if (p.s) o.scale.set(p.s[0], p.s[1], p.s[2]);
      o.updateMatrix(); geo.applyMatrix4(o.matrix);
      n += geo.attributes.position.count;
      return { geo: geo, col: new THREE.Color(p.c) };
    });
    const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), col = new Float32Array(n * 3);
    let i = 0;
    list.forEach(function (q) {
      const cnt = q.geo.attributes.position.count;
      pos.set(q.geo.attributes.position.array, i * 3); nor.set(q.geo.attributes.normal.array, i * 3);
      for (let k = 0; k < cnt; k++) { col[(i + k) * 3] = q.col.r; col[(i + k) * 3 + 1] = q.col.g; col[(i + k) * 3 + 2] = q.col.b; }
      i += cnt; q.geo.dispose();
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    g.setAttribute("normal", new THREE.BufferAttribute(nor, 3));
    g.setAttribute("color", new THREE.BufferAttribute(col, 3));
    return shade(new THREE.Mesh(g, material || toyMat));
  }
  const gBox = function (w, h, d) { return new THREE.BoxGeometry(w, h, d); };
  const gBall = function (r) { return new THREE.SphereGeometry(r, 14, 10); };
  const gTube = function (a, b, h, n) { return new THREE.CylinderGeometry(a, b, h, n || 10); };
  const SKIN = "#f3cfae";
  // 3頭身の人：頭1・胴1・脚1。正面は +Z。o = 服の色など、size = 全体の倍率
  function person(o, size) {
    const g = new THREE.Group(), shirt = o.shirt || SKIN;
    const parts = [
      { g: gBall(0.5), c: SKIN, p: [0, 2.45, 0] },
      { g: new THREE.SphereGeometry(0.55, 14, 8, 0, Math.PI * 2, 0, 1.5), c: o.hair || "#2f241d", p: [0, 2.47, -0.05], r: [-0.42, 0, 0] },
      { g: gBall(0.06), c: "#1d2427", p: [-0.17, 2.42, 0.47] }, { g: gBall(0.06), c: "#1d2427", p: [0.17, 2.42, 0.47] },
      { g: new THREE.TorusGeometry(0.11, 0.025, 5, 10, Math.PI), c: "#a4513f", p: [0, 2.29, 0.455], r: [0.3, 0, Math.PI] },
      { g: gTube(0.27, 0.36, 0.95), c: shirt, p: [0, 1.5, 0] },
      { g: gTube(0.37, 0.35, 0.3), c: o.pants, p: [0, 1.06, 0] }
    ];
    if (o.long) parts.push({ g: gBall(0.36), c: o.hair || "#2f241d", p: [0, 2.12, -0.3], s: [1, 1.3, 0.6] });
    if (o.vest) parts.push({ g: gTube(0.35, 0.42, 0.66), c: o.vest, p: [0, 1.56, 0] }, { g: gBox(0.07, 0.6, 0.05), c: "#3a332a", p: [0, 1.55, 0.39] });
    if (o.cap) parts.push({ g: new THREE.SphereGeometry(0.58, 14, 6, 0, Math.PI * 2, 0, 1.35), c: o.cap, p: [0, 2.5, -0.02] }, { g: gTube(0.42, 0.42, 0.05, 14), c: o.cap, p: [0, 2.64, 0.38] });
    if (o.saunaHat) parts.push({ g: new THREE.ConeGeometry(0.56, 0.75, 12), c: o.saunaHat, p: [0, 2.98, -0.03] }, { g: gTube(0.64, 0.66, 0.1, 14), c: o.saunaHat, p: [0, 2.64, -0.02] });
    if (o.scarf) parts.push({ g: new THREE.TorusGeometry(0.29, 0.09, 6, 14), c: o.scarf, p: [0, 1.98, 0], r: [Math.PI / 2, 0, 0] });
    g.add(fuse(parts));
    function limb(x, y, r, len, sleeve, end) {
      const m = fuse([
        { g: new THREE.CapsuleGeometry(r, len, 3, 8), c: SKIN, p: [0, -len / 2, 0] },
        { g: gTube(r * 1.12, r * 1.16, len * sleeve[1], 8), c: sleeve[0], p: [0, -len * sleeve[1] / 2 + 0.05, 0] },
        { g: gBall(r * 1.2), c: end || SKIN, p: [0, -len - r * 0.5, end ? 0.07 : 0], s: end ? [1, 0.8, 1.5] : [1, 1, 1] }
      ]);
      m.position.set(x, y, 0); g.add(m); return m;
    }
    const P = { g: g };
    P.aL = limb(-0.4, 1.84, 0.12, 0.7, [shirt, o.arm || 0.45]); P.aR = limb(0.4, 1.84, 0.12, 0.7, [shirt, o.arm || 0.45]);
    P.lL = limb(-0.19, 1.02, 0.16, 0.78, [o.pants, o.leg || 0.5], o.shoes); P.lR = limb(0.19, 1.02, 0.16, 0.78, [o.pants, o.leg || 0.5], o.shoes);
    g.scale.setScalar(0.85 * (size || 1));
    return P;
  }
  // 腕を、体から見た点 to のほうへ伸ばす
  const DOWN = new THREE.Vector3(0, -1, 0), tmpV = new THREE.Vector3();
  function reach(arm, to) { arm.quaternion.setFromUnitVectors(DOWN, tmpV.copy(to).sub(arm.position).normalize()); }
  function sit(p) { p.lL.rotation.x = p.lR.rotation.x = -1.4; }
  // x の位置で、岸から sd メートル（マイナスは海の中）になる z。海の側から探す
  function shoreZ(x, sd) { let z = 70; while (z > -20 && SD(x, z) < sd) z -= 0.2; return z; }

  // トリマランカヤック：中央の船体、左右の浮き、黒いネット、赤・橙・黄の帆。前の人がペダルを踏み、1人はネットに寝そべる
  const trimaran = new THREE.Group();
  const RED = "#db2a2f", DARK = "#2b2f33";
  const hullPart = function (x, r, len, y) { return { g: new THREE.CapsuleGeometry(r, len, 4, 12), c: RED, p: [x, y, 0], r: [Math.PI / 2, 0, 0] }; };
  trimaran.add(fuse([
    hullPart(0, 0.55, 6.4, 0.1), hullPart(-2.5, 0.26, 5, 0.15), hullPart(2.5, 0.26, 5, 0.15),
    { g: gBox(5, 0.13, 0.15), c: DARK, p: [0, 0.6, 1.5] }, { g: gBox(5, 0.13, 0.15), c: DARK, p: [0, 0.6, -1.7] },
    { g: gBox(1.75, 0.05, 3.2), c: "#3b4146", p: [-1.45, 0.58, -0.1] }, { g: gBox(1.75, 0.05, 3.2), c: "#3b4146", p: [1.45, 0.58, -0.1] },
    { g: gBox(0.7, 0.85, 0.12), c: DARK, p: [0, 1.05, -0.55], r: [-0.2, 0, 0] }, { g: gBox(0.7, 0.85, 0.12), c: DARK, p: [0, 1.05, -2.35], r: [-0.2, 0, 0] },
    { g: gTube(0.08, 0.1, 7.2, 8), c: RED, p: [0, 3.9, 2.3] }
  ]));
  function sailPart(y0, y1, a, b, c2) { // マストの高さ y0〜y1、後ろの縁 a〜b（[y, z]）の四角
    const v = [0, y0, 0, 0, a[0], a[1], 0, b[0], b[1], 0, y0, 0, 0, b[0], b[1], 0, y1, 0];
    const geo = new THREE.BufferGeometry(); geo.setAttribute("position", new THREE.Float32BufferAttribute(v, 3)); geo.computeVertexNormals();
    return { g: geo, c: c2 };
  }
  const edge = function (k) { return [7.4 + (3.2 - 7.4) * k, -0.25 - 3.1 * k]; }, mastY = function (k) { return 7.4 + (3.9 - 7.4) * k; };
  const sail = fuse([[0, 0.42, "#db2a2f"], [0.42, 0.62, "#f07f22"], [0.62, 0.95, "#f7c81e"], [0.95, 1, "#db2a2f"]].map(function (s) {
    return sailPart(mastY(s[0]), mastY(s[1]), edge(s[0]), edge(s[1]), s[2]);
  }), toySail);
  sail.position.set(0, 0, 2.3); trimaran.add(sail);
  const BEIGE = "#c9a35c";
  const crew = [
    person({ shirt: "#23282d", vest: BEIGE, pants: "#23282d", cap: "#f4f2ea", arm: 0.8, leg: 0.8 }),
    person({ shirt: "#f4f4ef", vest: BEIGE, pants: "#2a8f96", hair: "#5b3a26", long: true })
  ];
  crew[0].g.position.set(0, -0.2, -0.05); crew[1].g.position.set(0, -0.2, -1.85);
  crew.forEach(function (p) { sit(p); p.aL.rotation.set(-0.7, 0, -0.25); p.aR.rotation.set(-0.7, 0, 0.25); trimaran.add(p.g); });
  const lazy = person({ shirt: "#2f62b5", vest: BEIGE, pants: "#e06a8c", cap: "#2f62b5" }); // ネットに寝そべる
  lazy.g.rotation.x = -1.42; lazy.g.position.set(1.45, 0.95, 1.3); lazy.aL.rotation.z = -2.6; lazy.aR.rotation.z = 2.6; lazy.lR.rotation.x = -0.25;
  trimaran.add(lazy.g);
  scene.add(trimaran);

  // SUP：ピンクの板に立ってこぐ人と、青い板に座ってこぐ親子
  function supBoard(main, pad) {
    return fuse([{ g: gTube(1, 1, 0.17, 28), c: main, p: [0, 0.14, 0], s: [0.66, 1, 2.7] }, { g: gTube(1, 1, 0.03, 24), c: pad, p: [0, 0.24, -0.2], s: [0.5, 1, 1.9] }]);
  }
  function supPaddle(p, top, low) { // 上の手 top と下の手 low を結ぶ線に沿ったパドル。上の手を軸に前後へ振る
    const pd = new THREE.Group(), dir = low.clone().sub(top).normalize(), len = 2.5;
    const m = fuse([{ g: gTube(0.04, 0.04, len, 6), c: DARK, p: [0, -len / 2, 0] }, { g: gBox(0.34, 0.6, 0.06), c: "#ef6fae", p: [0, -len - 0.2, 0] }, { g: gBox(0.22, 0.07, 0.07), c: DARK, p: [0, 0, 0] }]);
    m.quaternion.setFromUnitVectors(DOWN, dir); pd.add(m); pd.position.copy(top); p.g.add(pd);
    const off = low.clone().sub(top), now = new THREE.Vector3();
    return function (k) {
      pd.rotation.x = k; now.copy(off).applyQuaternion(pd.quaternion).add(top);
      reach(p.aL, top); reach(p.aR, now);
    };
  }
  const sup1 = new THREE.Group(), stand = person({ shirt: "#23282d", vest: BEIGE, pants: "#3a5fa0", cap: "#e2432f", arm: 0.8 });
  sup1.add(supBoard("#ee7cc4", "#f9d3ea"), stand.g); stand.g.position.y = 0.33; stand.lL.rotation.z = -0.14; stand.lR.rotation.z = 0.14;
  const row1 = supPaddle(stand, new THREE.Vector3(0.08, 1.98, 0.62), new THREE.Vector3(0.72, 1.2, 0.5));
  const sup2 = new THREE.Group(), dad = person({ vest: "#23282d", shirt: "#8f9aa3", pants: "#e2506f", cap: "#23282d" }), kid = person({ shirt: "#3a8fd0", vest: "#f2d024", pants: "#23405f" }, 0.66);
  sup2.add(supBoard("#2458d6", "#9fb9f2"), dad.g, kid.g); sit(dad); sit(kid);
  dad.g.position.set(0, -0.42, -0.9); kid.g.position.set(0, -0.2, 0.75); kid.aL.rotation.z = -2.5; kid.aR.rotation.z = 2.5;
  const row2 = supPaddle(dad, new THREE.Vector3(0.08, 1.98, 0.62), new THREE.Vector3(0.78, 1.45, 0.45));
  scene.add(sup1, sup2);

  // ビーチサウナ：黒いテントと煙突・湯気、チェアで外気浴をする人、海（水風呂）に入る人
  const SA = { x: 1.2 }; SA.z = shoreZ(SA.x, 11);
  const sauna = new THREE.Group();
  const quad = function (a, b, h) { const k = new THREE.CylinderGeometry(a, b, h, 4).toNonIndexed(); k.rotateY(Math.PI / 4); k.computeVertexNormals(); return k; };
  sauna.add(fuse([
    { g: quad(1.35, 2.05, 3), c: "#3b3e46", p: [0, 1.4, 0] }, { g: quad(0.5, 1.36, 0.45), c: "#aeb9bd", p: [0, 3.12, 0] },
    { g: gBox(1.05, 1.95, 0.06), c: "#1f2126", p: [0, 0.95, 1.31], r: [-0.163, 0, 0] }, { g: gBox(0.07, 1.95, 0.08), c: "#e8622f", p: [0.5, 0.95, 1.32], r: [-0.163, 0, 0] },
    // 四隅の縫い目（形が分かるように明るい灰色）
    ...[[-1, 1], [1, 1], [-1, -1], [1, -1]].map(function (k) { return { g: gBox(0.1, 3.08, 0.1), c: "#8b9197", p: [k[0] * 1.2, 1.4, k[1] * 1.2], r: [-k[1] * 0.163, 0, k[0] * 0.163] }; }),
    { g: gBox(0.7, 0.42, 0.06), c: "#dfe8e8", p: [0, 1.45, 1.26], r: [-0.163, 0, 0] },
    { g: gTube(0.11, 0.11, 2.3, 8), c: "#7f8589", p: [0.75, 3.7, -0.5] }, { g: gTube(0.19, 0.19, 0.14, 8), c: "#5d6266", p: [0.75, 4.88, -0.5] }
  ]));
  const puffG = new THREE.IcosahedronGeometry(0.4, 1);
  const puffs = [0, 1, 2, 3].map(function () {
    const m = new THREE.Mesh(puffG, new THREE.MeshBasicMaterial({ color: "#ffffff", transparent: true, opacity: 0.6, depthWrite: false }));
    sauna.add(m); return m;
  });
  sauna.position.set(SA.x, H(SA.x, SA.z), SA.z); scene.add(sauna);
  addCollider(SA.x, SA.z, 0, 1.5, 1.5);
  const CH = { x: SA.x - 3.1, z: SA.z + 0.2 };
  const seat = new THREE.Group();
  seat.add(fuse([
    { g: gBox(0.95, 0.08, 1.15), c: "#c9a56b", p: [0, 0.62, 0.25] }, { g: gBox(0.95, 1.75, 0.08), c: "#c9a56b", p: [0, 1.28, -0.72], r: [-0.55, 0, 0] },
    { g: gBox(0.07, 0.65, 0.07), c: DARK, p: [-0.45, 0.3, 0.7] }, { g: gBox(0.07, 0.65, 0.07), c: DARK, p: [0.45, 0.3, 0.7] },
    { g: gBox(0.07, 0.65, 0.07), c: DARK, p: [-0.45, 0.3, -0.35] }, { g: gBox(0.07, 0.65, 0.07), c: DARK, p: [0.45, 0.3, -0.35] }
  ]));
  const relax = person({ shirt: "#f4f4ef", pants: "#2f6fb0", saunaHat: "#d23c34" });
  relax.g.rotation.x = -0.5; relax.g.position.set(0, 0.02, 0.28); relax.lL.rotation.x = relax.lR.rotation.x = -1.02; relax.aL.rotation.set(-0.35, 0, -0.2); relax.aR.rotation.set(-0.35, 0, 0.2);
  seat.add(relax.g); seat.position.set(CH.x, H(CH.x, CH.z), CH.z); scene.add(seat);
  addCollider(CH.x, CH.z, 0, 0.6, 0.9);
  const dip = person({ pants: "#e2432f", hair: "#5b3a26" });
  const DP = { x: SA.x - 1.2 }; DP.z = shoreZ(DP.x, -5);
  dip.g.position.set(DP.x, H(DP.x, DP.z), DP.z); scene.add(dip.g);

  // 釣りをする親子（2026-12-31 利用者の依頼：CIELA の左の砂浜）。海のほうを向いて竿を出し、浮きが波で揺れる
  // 海の向きは、浜の線（x が増えると z も増える）に直角で、z が大きい側
  const FX = -30, FZ = shoreZ(-30, 3), FDIR = Math.atan2(-0.78, 0.63);
  const angler = person({ shirt: "#f4f4ef", vest: "#3f9a63", pants: "#2c3e63", cap: "#f2a11d", arm: 0.8 });
  const angKid = person({ shirt: "#ff6f91", pants: "#3a8fd0", cap: "#ffd23f" }, 0.66);
  const fishers = new THREE.Group();
  fishers.add(angler.g, angKid.g);
  angKid.g.position.set(1.7, 0, 0.35);
  // 竿：手元から海のほうへ斜めに出す。tip は竿の先（竿の中の位置）
  function rod(p, len, color) {
    const r = new THREE.Group(), hand = new THREE.Vector3(0.05, 1.45, 0.62);
    r.add(fuse([{ g: gTube(0.03, 0.06, len, 6), c: color, p: [0, len / 2, 0] }, { g: gTube(0.1, 0.1, 0.16, 10), c: DARK, p: [0.1, 0.3, 0], r: [0, 0, Math.PI / 2] }]));
    r.position.copy(hand); r.rotation.x = 0.95; p.g.add(r);
    reach(p.aL, hand.clone().add(new THREE.Vector3(-0.08, 0.05, 0))); reach(p.aR, hand.clone().add(new THREE.Vector3(0.08, -0.05, 0)));
    return { g: r, tip: new THREE.Vector3(0, len, 0) };
  }
  const rods = [rod(angler, 3.6, "#2f3a44"), rod(angKid, 2.4, "#e2432f")];
  fishers.position.set(FX, H(FX, FZ), FZ); fishers.rotation.y = FDIR; scene.add(fishers);
  addCollider(FX + 0.6, FZ, FDIR, 1.6, 0.9);
  // 浮き（赤と白）と、竿の先から浮きまでの糸
  const lineMat = new THREE.LineBasicMaterial({ color: "#ffffff", transparent: true, opacity: 0.85 });
  const casts = rods.map(function (r, i) {
    const bob = fuse([{ g: gBall(0.17), c: "#e2302f", p: [0, 0.08, 0] }, { g: gBall(0.17), c: "#ffffff", p: [0, -0.08, 0], s: [1, 0.7, 1] }]);
    scene.add(bob);
    const geo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]);
    const line = new THREE.Line(geo, lineMat); line.frustumCulled = false; scene.add(line);
    return { r: r, bob: bob, line: line, far: i ? 2.2 : 3.4, ph: i * 1.7, tipW: new THREE.Vector3() };
  });
  function castsOn(t) {
    const fx = Math.sin(FDIR), fz = Math.cos(FDIR);
    casts.forEach(function (c) {
      c.r.g.rotation.x = 0.95 + Math.sin(t * 1.3 + c.ph) * 0.03;
      c.r.g.updateMatrixWorld(true); c.tipW.copy(c.r.tip); c.r.g.localToWorld(c.tipW);
      c.bob.position.set(c.tipW.x + fx * c.far, 0.08 + Math.sin(t * 2 + c.ph) * 0.06, c.tipW.z + fz * c.far);
      const a = c.line.geometry.attributes.position;
      a.setXYZ(0, c.tipW.x, c.tipW.y, c.tipW.z); a.setXYZ(1, c.bob.position.x, c.bob.position.y + 0.1, c.bob.position.z); a.needsUpdate = true;
    });
  }
  castsOn(0);

  // カヤックと SUP の目印は、人が歩いて行ける砂の上（水ぎわの低い所を避ける）
  const KP = { x: -9.5, z: shoreZ(-9.5, 4) };
  while (H(KP.x, KP.z) < 0.45 && KP.z > 0) KP.z -= 0.2;
  // 船と板の回る道（楕円）。船の長さ half も見込んで、岸に乗り上げない沖に置く。
  // SUP の2艇は同じ楕円の反対側どうしを回るので、ぶつからない
  function lap(cx, rx, rz, half, gap) {
    let z = -Infinity;
    for (let k = -4; k <= 4; k++) z = Math.max(z, shoreZ(cx + ((rx + half) * k) / 4, 0));
    return { x: cx, z: z + gap + rz, rx: rx, rz: rz };
  }
  const lapT = lap(-7.8, 3.2, 1.6, 4, 4.2), lapS = lap(4.4, 2.4, 2.1, 1.5, 2.6);
  function sailOn(g, l, a, bob) { // 進む向きへ船首を向ける
    g.position.set(l.x + Math.cos(a) * l.rx, bob, l.z + Math.sin(a) * l.rz);
    g.rotation.y = Math.atan2(-Math.sin(a) * l.rx, Math.cos(a) * l.rz);
  }
  function playground(t) {
    sailOn(trimaran, lapT, 0.95 + t * 0.06, 0.1 + Math.sin(t * 1.3) * 0.06);
    trimaran.rotation.z = Math.sin(t * 1.1) * 0.025; sail.rotation.y = 0.28 + Math.sin(t * 0.7) * 0.05;
    crew.forEach(function (p, i) { const k = Math.sin(t * 3.2 + i * 1.4) * 0.2; p.lL.rotation.x = -1.4 + k; p.lR.rotation.x = -1.4 - k; });
    lazy.lL.rotation.x = Math.sin(t * 1.5) * 0.12;
    const s = 4.3 + t * 0.07;
    sailOn(sup1, lapS, s, 0.02 + Math.sin(t * 1.5) * 0.05); sup1.rotation.z = Math.sin(t * 1.7) * 0.03;
    row1(Math.sin(t * 1.9) * 0.42); stand.g.rotation.z = Math.sin(t * 1.9) * 0.03;
    sailOn(sup2, lapS, s + Math.PI, 0.02 + Math.sin(t * 1.4 + 1) * 0.05); sup2.rotation.z = Math.sin(t * 1.6 + 1) * 0.03;
    row2(Math.sin(t * 1.7 + 1) * 0.38);
    kid.aL.rotation.z = -2.5 + Math.sin(t * 3) * 0.25; kid.aR.rotation.z = 2.5 - Math.sin(t * 3) * 0.25;
    dip.aL.rotation.z = -2.45 + Math.sin(t * 2.4) * 0.3; dip.aR.rotation.z = 2.45 - Math.sin(t * 2.4) * 0.3;
    relax.lL.rotation.x = -1.02 + Math.sin(t * 1.2) * 0.05;
    castsOn(t);
    puffs.forEach(function (m, i) {
      const k = (t * 0.3 + i / 4) % 1;
      m.position.set(0.75 + k * 0.9, 5.2 + k * 2.8, -0.5); m.scale.setScalar(0.45 + k * 1.5); m.material.opacity = 0.6 * (1 - k);
    });
  }

  // ---------- 目印 ----------
  const top = L.top, tip = L.tip;
  const pois = [
    // 宿の紹介は、公式サイトの各宿のページ（2026-12-23 に確認）に書かれている事実だけ。料金は変わるので載せない
    { place: "瀬戸内隠れ家リゾート", title: "CIELA（シエラ）", body: "デッキを降りれば、すぐ目の前が砂浜。1日1組限定の一棟貸しで、8名様まで泊まれます。釣りやBBQ、焚き火を楽しめる、海辺の貸別荘です。", url: CIELA_URL, link: "CIELA のページを見る", x: CIELA.x, z: CIELA.z },
    { place: "瀬戸内隠れ家リゾート", title: "VIENA（ビエナ）", body: "瀬戸内の多島美を、ジャグジーから独り占め。海に面した50㎡のウッドデッキがある一棟貸しで、6名様まで泊まれます。", url: VIENA_URL, link: "VIENA のページを見る", x: VIENA.x, z: VIENA.z },
    // 体験の紹介も、公式サイトの各ページ（2026-12-28 に確認）に書かれている事実だけ
    { place: "瀬戸内隠れ家リゾート", title: "トリマランカヤックと SUP", body: "左右に浮きのあるトリマランは、ペダルとレバーで座ったまま進み、風のある日は帆でも走ります。SUP は宿の前の浜から。どちらも受付は4月下旬〜10月下旬です。", url: ACT_URL, link: "体験のページを見る", x: KP.x, z: KP.z },
    { place: "瀬戸内隠れ家リゾート", title: "ビーチサウナ", body: "海辺に張ったテントサウナを、1組で貸切。温まったら、目の前の海が水風呂です。上がったあとは、海を眺めながら外気浴を。受付は通年です。", url: SAUNA_URL, link: "ビーチサウナのページを見る", x: SA.x + 2.4, z: SA.z + 2.4 },
    // 隠しスポット：登りきった人へのご褒美。着くと紙吹雪が上がる。特典（相談を45分に）は 2026-12-31 に本人が決定
    { place: "軍殿山", title: "ここまで登った方へ", body: "見つけてくださって、ありがとうございます。無料相談のお申し込み時に合言葉「いくさんど」をお伝えいただくと、30分の相談を45分に延長いたします。", url: "contact.html?aikotoba=ikusando", link: "合言葉つきで相談する", self: true, secret: true, x: top.x, z: top.z }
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
  const me = person({ shirt: "#f2c230", pants: "#31506b", shoes: "#f7f7f2", scarf: "#0e6a73", arm: 0.8, leg: 0.95 });
  walker.add(me.g);
  // 海に入ると水着に着替えて泳ぐ（2026-12-31 利用者の依頼）。水着の姿を別に作り、入れ替える
  const swim = person({ pants: "#ff4f7b", hair: "#ffd23f", leg: 0.22 }); // 黄色の水泳帽（髪の形を帽子の色にする）
  swim.g.visible = false; walker.add(swim.g);
  let cur = me, swimming = false, lean = 0, wakeT = 0;
  // 着替えの瞬間に出す白いしぶき
  const splashG = new THREE.SphereGeometry(0.22, 8, 6);
  const splash = [0, 1, 2, 3, 4, 5, 6, 7].map(function (i) {
    const m = new THREE.Mesh(splashG, new THREE.MeshBasicMaterial({ color: "#ffffff", transparent: true, opacity: 0, depthWrite: false }));
    m.userData.a = (i / 8) * Math.PI * 2; scene.add(m); return m;
  });
  let splashT = 1;
  const splashAt = new THREE.Vector3();
  // 軍殿山（隠しスポット）に着いたときの紙吹雪（サイトの色。動きを減らす設定では出さない）
  const confG = new THREE.PlaneGeometry(0.8, 0.45);
  const CONF_COLORS = ["#f2c230", "#ef5a4a", "#1fa9a5", "#ff8fb1", "#ffffff", "#4f8cff"];
  const confetti = [];
  for (let i = 0; i < 70; i++) {
    const m = new THREE.Mesh(confG, new THREE.MeshBasicMaterial({ color: CONF_COLORS[i % CONF_COLORS.length], side: THREE.DoubleSide, transparent: true, opacity: 0, depthWrite: false }));
    m.visible = false; m.userData.v = new THREE.Vector3(); m.userData.spin = new THREE.Vector3(); scene.add(m); confetti.push(m);
  }
  let confT = 1;
  function burst(at) {
    if (reduced) return;
    confT = 0;
    confetti.forEach(function (m) {
      const a = Math.random() * Math.PI * 2, sp = 2.5 + Math.random() * 5.5;
      m.position.set(at.x, at.y + 2.2, at.z);
      m.userData.v.set(Math.cos(a) * sp, 10 + Math.random() * 8, Math.sin(a) * sp);
      m.userData.spin.set((Math.random() - 0.5) * 14, (Math.random() - 0.5) * 14, (Math.random() - 0.5) * 14);
      m.rotation.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
      m.material.opacity = 1; m.visible = true;
    });
    kick();
  }
  // 泳いだあとに残る輪
  const wakes = [0, 1, 2].map(function () {
    const m = new THREE.Mesh(new THREE.RingGeometry(0.5, 0.62, 28).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: "#ffffff", transparent: true, opacity: 0, depthWrite: false }));
    m.userData.t = 1; scene.add(m); return m;
  });
  const SWIM_DEPTH = -0.2, SWIM_LIMIT = -30; // 泳ぎ始める海底の高さ（画面の単位）と、岸から泳いで行ける距離（メートル）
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
  let target = null, yaw = 0.8, phase = 0, swing = 0, heroVisible = true, firstMove = true;
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
  // トップは「Let's Play!」の吹き出し、見本のページは文字の案内
  const hint = heroEl.querySelector(".pad-call") || heroEl.querySelector(".island-hint");
  if (hint) hint.hidden = false;

  function pick(e) {
    const r = canvas.getBoundingClientRect();
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    const hit = ray.intersectObject(terrain, false)[0];
    if (linkAt() ) return; // 宿の建物の上では歩かせない（開くのは click のとき1回だけ）
    let spot = hit && hit.point.y > 0.3 ? hit.point.clone() : null;
    if (!spot && ray.ray.direction.y < 0) { // 海の上を押したら、海面の点を行き先にする（泳いで行ける所だけ）
      const k = (0.05 - ray.ray.origin.y) / ray.ray.direction.y, p = ray.ray.origin.clone().addScaledVector(ray.ray.direction, k);
      if (SD(p.x, p.z) > -200) spot = p; // 泳げる範囲の外なら、端まで泳いで止まる
    }
    if (spot) {
      target = spot;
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

  // ---------- コントローラー（十字キーで歩く。A はジャンプ、B はあいさつ） ----------
  const pad = heroEl.querySelector(".island-pad"), stick = { x: 0, y: 0 };
  let hop = 0, hopV = 0; // hop = 地面からの高さ
  function jump() { if (hop <= 0) { hopV = 9; hop = 0.001; kick(); } }
  if (pad) {
    const plate = pad.querySelector(".pad-stick"), cross = plate.querySelector("b");
    const releases = [];
    // el を押した指（1本ずつ）を追いかける。A・B と十字キーは同時に押せる
    const hold = function (el, move, end) {
      let id = null;
      const up = function () { id = null; end(); };
      el.addEventListener("pointerdown", function (e) {
        if (id !== null || e.button) return;
        e.preventDefault(); id = e.pointerId; el.setPointerCapture(id); move(e, true);
      });
      el.addEventListener("pointermove", function (e) { if (e.pointerId === id) move(e, false); });
      ["pointerup", "pointercancel", "lostpointercapture"].forEach(function (t) { el.addEventListener(t, function (e) { if (e.pointerId === id) up(); }); });
      releases.push(up);
    };
    hold(plate, function (e) {
      const r = plate.getBoundingClientRect();
      const x = e.clientX - (r.left + r.width / 2), y = e.clientY - (r.top + r.height / 2), len = Math.hypot(x, y);
      const on = len > r.width * 0.09; // 真ん中の近くは遊び
      stick.x = on ? x / len : 0; stick.y = on ? -y / len : 0;
      cross.style.transform = on ? "rotateX(" + (stick.y * 16).toFixed(1) + "deg) rotateY(" + (stick.x * 16).toFixed(1) + "deg)" : "";
      if (on) target = null;
      kick();
    }, function () { stick.x = stick.y = 0; cross.style.transform = ""; });
    pad.querySelectorAll(".pad-btn").forEach(function (b) {
      const isA = b.dataset.btn === "a";
      hold(b, function (e, first) {
        if (!first) return;
        b.classList.add("is-on");
        if (isA) jump(); else greet();
      }, function () { b.classList.remove("is-on"); });
    });
    const letGo = function () { releases.forEach(function (f) { f(); }); };
    pad.addEventListener("contextmenu", function (e) { e.preventDefault(); }); // 長押しのメニューを出さない
    window.addEventListener("blur", letGo);
    document.addEventListener("journey", function (e) { if (!e.detail.island) letGo(); });
  }

  // ---------- あいさつ（B）：近くの人が吹き出しで返す。近くにだれもいなければ、自分が声をかける ----------
  // reach は話しかけられる距離（画面の単位）。海の上の人には、浜の水ぎわから届く
  const folks = [
    { p: relax, reach: 7.5, wave: 0.2, lines: ["こんにちは！", "サウナのあとの海風、最高です", "ととのいました〜"] },
    { p: dip, reach: 10, lines: ["こんにちは！", "海が水風呂なんです！", "つめたくて気持ちいい！"] },
    { p: crew[1], reach: 19, wave: 0.25, lines: ["こんにちは〜！", "風で進むんですよ！", "いい風です！"] },
    { p: stand, reach: 17, lines: ["こんにちは！", "SUP、楽しいですよ！", "海の上は気持ちいい！"] },
    { p: kid, reach: 17, lines: ["こんにちはー！", "わーい！", "おさかな、いるかな？"] },
    { p: angler, reach: 7.5, lines: ["こんにちは！", "親子で釣りをしています", "なにが釣れるかな？"] },
    { p: angKid, reach: 7.5, lines: ["こんにちはー！", "あ、浮きが動いた！", "つれるまで、まつよ！"] }
  ];
  const mine = ["こんにちは！", "いい天気ですね！", "だれかいませんか〜？"];
  const mineSwim = ["海、気持ちいい〜！", "水着に着替えました！", "すいすい〜"];
  const say = document.createElement("div");
  say.className = "island-say"; say.setAttribute("aria-hidden", "true");
  heroEl.insertBefore(say, card0());
  function card0() { const k = heroEl.querySelector(".island-card"); return k && k.parentNode === heroEl ? k : null; }
  let talk = null, talkT = 0, mineN = 0;
  const TALK = 2.6, at = new THREE.Vector3();
  // 届く距離にいて画面に見えている人のうち、話した回数が少ない人（同じなら近い人）。押すたびに順番に返事をする
  function closest() {
    let best = null, bd = 1;
    folks.forEach(function (f) {
      f.p.g.getWorldPosition(at);
      const d = Math.hypot(at.x - walker.position.x, at.z - walker.position.z) / f.reach;
      if (d >= 1) return;
      at.project(camera);
      if (Math.abs(at.x) > 0.97 || Math.abs(at.y) > 0.97) return;
      const score = d + (f.n || 0) * 10;
      if (!best || score < bd) { bd = score; best = f; }
    });
    return best;
  }
  function greet() {
    const f = closest();
    if (talk && talk.wave !== undefined) talk.p.aR.rotation.z = talk.wave;
    if (f) {
      f.n = f.n || 0; say.textContent = f.lines[f.n % f.lines.length]; f.n++;
      f.p.g.getWorldPosition(at); target = null;
      yaw = Math.atan2(at.x - walker.position.x, at.z - walker.position.z); walker.rotation.y = yaw; // 相手のほうを向く
    } else { const ls = swimming ? mineSwim : mine; say.textContent = ls[mineN % ls.length]; mineN++; }
    talk = f || { p: cur }; talkT = TALK; say.classList.add("is-in"); heroEl.classList.add("is-talking"); kick();
  }
  // 吹き出しを頭の上に合わせ、手を振る。続いている間は true
  function talking(dt) {
    if (pad) pad.classList.toggle("is-near", !!closest());
    if (!talk) return false;
    talkT -= dt;
    const w = Math.sin((TALK - talkT) * 11) * 0.35;
    if (talkT <= 0) {
      if (talk.wave !== undefined) talk.p.aR.rotation.z = talk.wave;
      talk = null; say.classList.remove("is-in"); heroEl.classList.remove("is-talking"); return true;
    }
    if (!swimming) me.aR.rotation.z = Math.max(me.aR.rotation.z, 2.45 + w);
    if (talk.wave !== undefined) talk.p.aR.rotation.z = 2.45 - w;
    return true;
  }
  function placeSay() {
    if (!talk) return;
    const W = stage.clientWidth, Hh = stage.clientHeight, hw = say.offsetWidth / 2;
    talk.p.g.updateWorldMatrix(true, false);
    talk.p.g.localToWorld(at.set(0, 3.2, 0)).project(camera);
    const x = (at.x + 1) / 2 * W, y = (1 - at.y) / 2 * Hh;
    const cx = Math.max(hw + 8, Math.min(W - hw - 8, x)), tail = Math.max(-hw + 18, Math.min(hw - 18, x - cx)); // 画面の端では内へ寄せ、しっぽだけ人を指す
    say.style.setProperty("--tail", tail.toFixed(1) + "px");
    say.style.transform = "translate(" + (cx - hw).toFixed(1) + "px," + Math.max(8, y - say.offsetHeight - 10).toFixed(1) + "px)";
  }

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
      if (p.url) { a.href = p.url; a.textContent = p.link; a.hidden = false; a.target = p.self ? "_self" : "_blank"; }
      else { a.hidden = true; a.removeAttribute("href"); }
    }
    card.hidden = false;
    card.classList.remove("is-in"); void card.offsetWidth; card.classList.add("is-in");
    p.ring.material.color.set("#ffffff");
  }

  // ---------- カメラ（空撮写真と同じく、西の海の上空から東を見る） ----------
  // 最初に島の全体を見せてから、浜の人と船が見える近さまで寄る（2026-12-28）
  const FAR = small ? [new THREE.Vector3(-8, 72, 108), new THREE.Vector3(2, 0, 22)] : [new THREE.Vector3(-8, 38, 92), new THREE.Vector3(-22, 0, -12)];
  const NEAR = small ? [new THREE.Vector3(-4, 38, 54), new THREE.Vector3(4, 0, 37)] : [new THREE.Vector3(-4, 25, 49), new THREE.Vector3(-8, 0, 9.5)];
  const camOff = FAR[0].clone(), lookShift = FAR[1].clone();
  const ZOOM_WAIT = 1.6, ZOOM_TIME = 3.6; // 全体を見せる秒数と、寄るのにかける秒数
  let zoomT = 0, zoomed = false;
  function zoom(dt) {
    if (zoomed) return false;
    zoomT = reduced || stopped ? ZOOM_WAIT + ZOOM_TIME : zoomT + Math.max(0, dt);
    const k = smooth(ZOOM_WAIT, ZOOM_WAIT + ZOOM_TIME, zoomT);
    camOff.lerpVectors(FAR[0], NEAR[0], k); lookShift.lerpVectors(FAR[1], NEAR[1], k);
    if (k >= 1) zoomed = true;
    return true;
  }
  if (reduced) zoom(0);
  // 確認用（URL に islanddebug があるときだけ）：カメラを近づけて細部を見る
  if (location.search.indexOf("islanddebug") >= 0) window.__island = { camOff: camOff, lookShift: lookShift, walker: function () { return walker; }, CIELA: CIELA, VIENA: VIENA, pois: pois, sea: { trimaran: trimaran, sup1: sup1, sup2: sup2, dip: dip.g }, SD: SD, play: playground, folks: folks, walkTo: function (x, z) { target = new THREE.Vector3(x, 0, z); }, renderer: renderer, kick: function () { needsRender = true; } };
  const look = new THREE.Vector3().copy(walker.position).add(lookShift);
  camera.position.copy(look).add(reduced ? camOff : new THREE.Vector3(-60, 120, 130));
  camera.lookAt(look);
  const camGoal = new THREE.Vector3(), lookGoal = new THREE.Vector3(), dir = new THREE.Vector3();
  // 画面の上下左右を、カメラの向きに合わせた地面の向きにする
  const fwd = new THREE.Vector3(-camOff.x, 0, -camOff.z).normalize();
  const right = new THREE.Vector3(-fwd.z, 0, fwd.x);

  function blocked(x, z) {
    if (H(x, z) < 0.3 && SD(x, z) <= SWIM_LIMIT) return true; // 沖へは出ない
    return hitCollider(x, z, 0.25);
  }

  function update(dt) {
    const kx = (keys.r ? 1 : 0) - (keys.l ? 1 : 0) + stick.x, kz = (keys.u ? 1 : 0) - (keys.d ? 1 : 0) + stick.y;
    dir.set(0, 0, 0);
    if (kx || kz) { dir.addScaledVector(right, kx).addScaledVector(fwd, kz).normalize(); }
    else if (target) {
      dir.set(target.x - walker.position.x, 0, target.z - walker.position.z);
      const dist = dir.length();
      if (dist < 0.25) { target = null; dir.set(0, 0, 0); } else dir.divideScalar(dist);
    }
    let moving = false;
    if (dir.lengthSq() > 0) {
      const step = (swimming ? 4.5 : 8) * dt;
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
    if (hop > 0) { hop += hopV * dt; hopV -= 26 * dt; if (hop <= 0) { hop = 0; hopV = 0; } }
    // 海の深い所に入ったら水着に、浜へ上がったら元の服に着替える（しぶきで隠す）
    const wet = ground < SWIM_DEPTH;
    if (wet !== swimming) {
      swimming = wet; cur = wet ? swim : me; me.g.visible = !wet; swim.g.visible = wet;
      splashAt.set(walker.position.x, 0.4, walker.position.z); splashT = 0; hop = 0; hopV = 0;
    }
    if (swimming) {
      // 動いている間はうつ伏せでクロール、止まると立ち泳ぎ。体は海面に合わせて浮き沈みする
      lean += ((moving ? 1 : 0) - lean) * Math.min(1, dt * 6);
      walker.position.y = 0.05 + (hop > 0 ? hop : Math.sin(t * 2.2) * 0.06);
      swim.g.rotation.x = 0.2 + lean * 1.15;
      swim.g.position.set(0, -1.45 + lean * 0.9, -lean * 1.1);
      if (moving) phase += dt * 2;
      swim.aL.rotation.set(phase * 0.55 * lean - (1 - lean) * 0.6, 0, -(1 - lean) * (0.9 + Math.sin(t * 3) * 0.35));
      swim.aR.rotation.set((phase * 0.55 + Math.PI) * lean - (1 - lean) * 0.6, 0, (1 - lean) * (0.9 + Math.sin(t * 3) * 0.35));
      const kickK = Math.sin(t * 10) * 0.35;
      swim.lL.rotation.x = kickK; swim.lR.rotation.x = -kickK;
      wakeT -= dt;
      if (moving && wakeT <= 0) { // 泳いだ所に輪を残す
        wakeT = 0.45;
        const w = wakes.reduce(function (a, b) { return a.userData.t > b.userData.t ? a : b; });
        w.position.set(walker.position.x, 0.1, walker.position.z); w.userData.t = 0;
      }
      swing = 0;
    } else {
      lean = 0; swim.g.position.set(0, 0, 0); swim.g.rotation.x = 0;
      walker.position.y = ground + (hop > 0 ? hop : moving ? Math.abs(Math.sin(phase)) * 0.14 : 0);
      // 歩くと手足を交互に振る。止まったら、なめらかに下ろす
      swing += ((moving ? 1 : 0) - swing) * Math.min(1, dt * 12);
      if (swing < 0.01) swing = 0;
      const sw = Math.sin(phase) * 0.8 * swing;
      me.lL.rotation.x = sw; me.lR.rotation.x = -sw; me.aL.rotation.x = -sw; me.aR.rotation.x = sw;
      const cheer = Math.min(1, hop * 1.4) * 2.3; // ジャンプの間は両手を上げる
      me.aL.rotation.z = -cheer; me.aR.rotation.z = cheer;
    }
    let busy = swimming;
    if (confT < 1) {
      confT = Math.min(1, confT + dt / 3.2); busy = true;
      confetti.forEach(function (m) {
        const v = m.userData.v;
        v.y -= 9 * dt; v.multiplyScalar(Math.pow(0.35, dt)); // 重力と空気の抵抗で、ひらひら落ちる
        m.position.addScaledVector(v, dt);
        m.rotation.x += m.userData.spin.x * dt; m.rotation.y += m.userData.spin.y * dt; m.rotation.z += m.userData.spin.z * dt;
        m.material.opacity = confT < 0.7 ? 1 : 1 - (confT - 0.7) / 0.3;
        if (confT >= 1) m.visible = false;
      });
    }
    if (splashT < 1) {
      splashT = Math.min(1, splashT + dt * 2.2); busy = true;
      splash.forEach(function (m, i) {
        const a = m.userData.a, r = 0.4 + splashT * 1.6;
        m.position.set(splashAt.x + Math.cos(a) * r, splashAt.y + Math.sin(splashT * Math.PI) * (1.2 + (i % 3) * 0.4), splashAt.z + Math.sin(a) * r);
        m.scale.setScalar(1.3 - splashT * 0.7); m.material.opacity = 0.9 * (1 - splashT);
      });
    }
    wakes.forEach(function (w) {
      if (w.userData.t >= 1) return;
      w.userData.t = Math.min(1, w.userData.t + dt * 0.8); busy = true;
      w.scale.setScalar(1 + w.userData.t * 2.4); w.material.opacity = 0.7 * (1 - w.userData.t);
    });
    const chatting = talking(dt);

    let near = null;
    for (let i = 0; i < pois.length; i++) {
      if (Math.hypot(walker.position.x - pois[i].x, walker.position.z - pois[i].z) < 3) { near = pois[i]; break; }
    }
    if (near !== current) {
      if (near && near.secret) {
        // 紙吹雪とばんざい。スマホはカードが上に出て紙吹雪を隠すので、紙吹雪を見せてからカードを出す
        burst(walker.position); jump();
        if (small && !reduced) { current = near; setTimeout(function () { if (current === near) { showCard(near); kick(); } }, 1400); }
        else showCard(near);
      } else showCard(near);
    }

    const zooming = zoom(dt);
    lookGoal.copy(walker.position).add(lookShift); lookGoal.y = Math.max(0, ground) * 0.5;
    camGoal.copy(lookGoal).add(camOff);
    const k = reduced ? 1 : 1 - Math.exp(-dt * 3.2);
    look.lerp(lookGoal, k);
    camera.position.lerp(camGoal, k);
    camera.lookAt(look);
    return moving || busy || zooming || swing > 0 || hop > 0 || chatting || camera.position.distanceToSquared(camGoal) > 0.0004;
  }

  // ---------- 動き続けるもの（波・目印・人と船） ----------
  let t = 0;
  function ambient(dt) {
    t += dt;
    waves(t);
    pois.forEach(function (p, i) {
      p.gem.rotation.y += dt * 1.4;
      p.gem.position.y = p.y + 2.4 + Math.sin(t * 2 + i) * 0.2;
    });
    playground(t);
  }
  ambient(0);

  // ---------- 大きさ・表示中かどうか ----------
  let drawnOnce = false;
  function resize() {
    const w = stage.clientWidth, h = stage.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.fov = w / h < 0.8 ? 46 : 34;
    camera.updateProjectionMatrix();
    // 大きさを変えると絵が消えるので、次のコマを待たずにその場で描き直す（待つと1コマ黒くなる・2026-12-28）
    if (drawnOnce) draw();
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
  document.addEventListener("journey", function (e) {
    held = !e.detail.island; last = performance.now(); kick();
    if (!held) { draw(); drawnOnce = true; } // 見え始めの1コマ目から絵がある状態にする
  });
  // 地図の間に、見えない所で1回描いておく。強くフリックして一気に島へ来ても、描く準備の待ちで空の画面を見せない
  if (held) setTimeout(function () {
    const warm = function () { if (!drawnOnce) { draw(); drawnOnce = true; } };
    if (renderer.compileAsync) renderer.compileAsync(scene, camera).then(warm, warm); else warm();
  }, 700);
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
    draw();
    placeSay();
    drawnOnce = true;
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

// 3D のデータは、ページの読み込みが終わってから取りに行く。遅い回線で、見出しの文字が先に出るように（2026-12-29）
function afterLoad(fn) {
  let done = false; const go = () => { if (!done) { done = true; fn(); } };
  if (document.readyState === "complete") return go();
  addEventListener("load", go, { once: true });
  setTimeout(go, 2500);
}
if (stage && heroEl && webglOK()) {
  afterLoad(function () { boot().catch(function (e) { console.warn("island3d:", e); }); });
}
