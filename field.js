// TAKAGAKE の背景（2026-12-24 作り直し・6版目：『MAEDA@MEDIA』の4原則を、ピクセル単位の細かさで描く）
// 原則（00.wiki/raw/2026-12/2026-12-24_JohnMaeda_プログラムによるデザインの要点.md）
//   - 数理の骨格：点を黄金角（約137.5°）で並べる向日葵の配置
//   - 少ない色の重なり：黄・赤・青・黒の4色だけを乗算で重ね、重なった所に緑や紺が出る
//   - 触ると反応：ふだんは灰色の細かな点。なでた所だけ下の色が現れ、尾を引いて消える
//   - 抑える：紙の白を大きく残す。強い色を使うのは1場面だけ。本文の下はさらに薄くする
// 描き方：画面の画素（Retina では物理の画素）を配列で持ち、何万もの点を1粒ずつ、縁をなめらかにして
//         乗算で直に書き込む（キャンバスの図形命令は使わない）。点は 0.5〜数px と細かい。
// 場面は3つを16秒ずつ巡る：0. なでると色が出る点  1. 向日葵  2. 4色の点の広がり（強い色はここだけ）
// - 動きを減らす設定では向日葵の止まった1枚。タブが裏にあるときは止める
// - 確認用：URL に ?fieldscene=番号(0-2)&fieldsec=秒 を付けると、その場面をその秒で止める
(function () {
  var reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var SCENE_SEC = 16, FADE_SEC = 1.4;
  var PAPER = [251, 250, 246];
  var Y = [245, 196, 0], M = [228, 48, 76], C = [30, 143, 214], K = [26, 28, 36];
  var PLATES = [Y, M, C, K];
  var PICK = [Y, Y, M, M, C, C, K];                // 黒を減らし、黄・赤・青を澄ませる
  var GA = 137.50776 * Math.PI / 180;               // 黄金角

  function hash(x, y) { var h = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return h - Math.floor(h); }
  function noise(x, y) {
    var ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
    var ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
    var a = hash(ix, iy), b = hash(ix + 1, iy), c = hash(ix, iy + 1), d = hash(ix + 1, iy + 1);
    return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
  }
  function rnd(a, b) { return a + Math.random() * (b - a); }
  function gauss() { return (Math.random() + Math.random() + Math.random() + Math.random() - 2) / 2; }
  function mix(a, b, t) { return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]; }
  var RAMP = [Y, M, C, K, Y];
  function ramp(u) { u = (u % 1 + 1) % 1 * 4; var i = Math.floor(u); return mix(RAMP[i], RAMP[i + 1], u - i); }

  // ---------- 画素に直に描く道具 ----------
  // P.dot(x, y, r, 色, 濃さ)：CSS の座標で点を1つ、縁をなめらかにして乗算で重ねる
  var P = { w: 0, h: 0, k: 1, d: null, A: 1 };
  P.clear = function () {
    var d = P.d, n = d.length;
    for (var i = 0; i < n; i += 4) { d[i] = PAPER[0]; d[i + 1] = PAPER[1]; d[i + 2] = PAPER[2]; d[i + 3] = 255; }
  };
  P.dot = function (x, y, r, c, a) {
    var k = P.k, X = x * k, Yy = y * k, R = Math.max(0.55, r * k), al = a * P.A;
    if (al <= 0.003) return;
    var x0 = Math.max(0, Math.floor(X - R - 1)), x1 = Math.min(P.w - 1, Math.ceil(X + R + 1));
    var y0 = Math.max(0, Math.floor(Yy - R - 1)), y1 = Math.min(P.h - 1, Math.ceil(Yy + R + 1));
    if (x0 > x1 || y0 > y1) return;
    var cr = c[0] / 255, cg = c[1] / 255, cb = c[2] / 255, d = P.d, w = P.w, R2o = (R + 1) * (R + 1);
    for (var py = y0; py <= y1; py++) {
      var dy = py + 0.5 - Yy, dy2 = dy * dy, row = py * w;
      for (var px = x0; px <= x1; px++) {
        var dx = px + 0.5 - X, dd = dx * dx + dy2;
        if (dd > R2o) continue;
        var cov = R + 0.5 - Math.sqrt(dd); if (cov <= 0) continue; if (cov > 1) cov = 1;
        var m = al * cov, i = (row + px) * 4;
        d[i] *= 1 - m + m * cr; d[i + 1] *= 1 - m + m * cg; d[i + 2] *= 1 - m + m * cb;
      }
    }
  };

  function makeScenes(S) {
    // 0. なでると色が出る点（細かな灰色の点の下に、なめらかな色が隠れている）
    var gx, gy, rev, gN = 0, ax = 0, ay = 0;
    var brush = {
      init: function () {
        var gap = S.W < 760 ? 6 : 7, list = [];
        for (var j = 0, y = gap / 2; y < S.H + gap; y += gap * 0.866, j++)
          for (var x = (j % 2 ? gap / 2 : 0) + gap / 2; x < S.W + gap; x += gap) list.push(x, y);
        gN = list.length / 2; gx = new Float32Array(gN); gy = new Float32Array(gN); rev = new Float32Array(gN);
        for (var k = 0; k < gN; k++) { gx[k] = list[k * 2]; gy[k] = list[k * 2 + 1]; }
        ax = S.W * 0.5; ay = S.H * 0.5;
      },
      step: function (dt, t) {
        // 触っていないときは、見えないブラシがゆっくり画面をなでる
        var tx = S.mOn > 0 ? S.mx : S.W * (0.5 + 0.4 * Math.sin(t * 0.21 + 0.7)),
            ty = S.mOn > 0 ? S.my : S.H * (0.5 + 0.36 * Math.sin(t * 0.29 + 2.1));
        var follow = S.mOn > 0 ? 14 : 2.2;
        ax += (tx - ax) * Math.min(1, dt * follow); ay += (ty - ay) * Math.min(1, dt * follow);
        var R = S.W < 760 ? 80 : 110, R2 = R * R, gray = [120, 122, 128];
        for (var k = 0; k < gN; k++) {
          var x = gx[k], y = gy[k], dx = x - ax, dy = y - ay, d2 = dx * dx + dy * dy;
          if (d2 < R2) rev[k] += (1 - rev[k]) * Math.min(1, dt * 9) * (1 - d2 / R2);
          else if (rev[k] > 0) rev[k] = Math.max(0, rev[k] - dt * 0.3);    // ゆっくり消える＝尾を引く
          var r = rev[k];
          if (r < 0.03) { P.dot(x, y, 0.75, gray, 0.32); continue; }
          var u = noise(x * 0.0024 + t * 0.03, y * 0.0024) * 1.6 + t * 0.012;
          P.dot(x, y, 0.75 + r * 2.1, mix(gray, ramp(u), Math.min(1, r * 1.5)), 0.32 + r * 0.6);
        }
      }
    };

    // 1. 向日葵（黄金角の細かな点。外ほど大きく、中心は黒・外は黄。青の版をずらして重ね、重なりに緑が出る）
    var sN = 0, sx, sy, svx, svy;
    function sHome() { return S.W < 760 ? { x: S.W * 0.5, y: S.H * 0.36 } : { x: S.W * 0.8, y: S.H * 0.46 }; }
    var sunflower = {
      init: function () {
        sN = Math.round(Math.min(9000, Math.max(3000, S.W * S.H / 120)));
        sx = new Float32Array(sN); sy = new Float32Array(sN); svx = new Float32Array(sN); svy = new Float32Array(sN);
      },
      step: function (dt, t) {
        var h = sHome(), Rm = Math.max(S.W, S.H) * (S.W < 760 ? 0.6 : 0.62), c = Rm / Math.sqrt(sN);
        var ga = GA + 0.0011 * Math.sin(t * 0.18);          // 角度をわずかに揺らすと、渦の腕が組み替わる
        var rot = t * 0.035, step = Math.min(2, dt * 60), damp = Math.pow(0.88, step);
        var sxo = Math.cos(t * 0.35) * 1.4, syo = Math.sin(t * 0.35) * 1.4;  // 版のずれ
        var smax = S.W < 760 ? 1.6 : 2.0;
        for (var i = 1; i < sN; i++) {
          var rr = c * Math.sqrt(i), a = i * ga + rot, q = rr / Rm;
          var x = h.x + Math.cos(a) * rr, y = h.y + Math.sin(a) * rr;
          var fx = -sx[i] * 0.05, fy = -sy[i] * 0.05;         // ばねで元へ
          if (S.mOn > 0) {
            var dx = x + sx[i] - S.mx, dy = y + sy[i] - S.my, d2 = dx * dx + dy * dy;
            if (d2 < 19600) { var d = Math.sqrt(d2) + 0.5, f = (1 - d2 / 19600) * 2.2 * S.mOn; fx += dx / d * f; fy += dy / d * f; }
          }
          svx[i] = (svx[i] + fx * step) * damp; svy[i] = (svy[i] + fy * step) * damp;
          sx[i] += svx[i] * step; sy[i] += svy[i] * step;
          x += sx[i]; y += sy[i];
          if (x < -6 || y < -6 || x > S.W + 6 || y > S.H + 6) continue;
          var s = 0.85 + q * smax;
          P.dot(x, y, s, mix(K, Y, Math.min(1, q * 1.15)), 0.95);              // 中心は黒、外へ黄
          if (i % 2 === 0) P.dot(x + sxo, y + syo, s * 0.7, C, 0.45);         // 青の版（重なりに緑）
        }
      }
    };

    // 2. 4色の点の広がり（強い色はこの場面だけ。中心は密で大きく、外へ流れて小さな点々になる）
    var parts = [], cl = { x: 0, y: 0 };
    function cHome() { return S.W < 760 ? { x: S.W * 0.5, y: S.H * 0.4 } : { x: S.W * 0.68, y: S.H * 0.48 }; }
    function spawn(p, fresh) {
      var sw = S.W < 760 ? 0.14 : 0.08;
      p.x = cl.x + gauss() * S.W * sw * (fresh ? 3.5 : 1); p.y = cl.y + gauss() * S.H * 0.28;
      var dir = p.x >= cl.x ? 1 : -1; p.vx = dir * rnd(10, 60); p.vy = rnd(-1.5, 1.5);
      p.col = PICK[(Math.random() * PICK.length) | 0]; p.k = Math.pow(Math.random(), 1.6) * 0.9 + 0.25;
      p.ox = rnd(-1.2, 1.2); p.oy = rnd(-1.2, 1.2);   // 版のずれ（重なりの縁に別の色がのぞく）
      p.c2 = PICK[(Math.random() * PICK.length) | 0];
    }
    var four = {
      init: function () {
        var h = cHome(); cl.x = h.x; cl.y = h.y; parts = [];
        var n = Math.round(Math.min(3200, Math.max(1400, S.W * S.H / 330)));
        for (var i = 0; i < n; i++) { var p = {}; spawn(p, true); parts.push(p); }
      },
      step: function (dt, t) {
        var h = cHome(), tx = S.mOn > 0 ? S.mx : h.x, ty = S.mOn > 0 ? S.my : h.y;
        cl.x += (tx - cl.x) * Math.min(1, dt * 1.2); cl.y += (ty - cl.y) * Math.min(1, dt * 1.2);  // 中心が遅れて付いてくる
        var spread = S.W * (S.W < 760 ? 0.3 : 0.17), s2 = 2 * spread * spread, big = S.W < 760 ? 5 : 7;
        for (var i = 0; i < parts.length; i++) {
          var p = parts[i];
          p.x += p.vx * dt * (1 + Math.abs(p.x - cl.x) / spread); p.y += p.vy * dt;
          var dx = p.x - cl.x, dy = (p.y - cl.y) * 1.5;
          var s = Math.max(0.5, big * p.k * Math.exp(-(dx * dx + dy * dy) / s2));
          if (p.x < -20 || p.x > S.W + 20 || (s < 0.55 && Math.random() < 0.01)) { spawn(p, false); continue; }
          P.dot(p.x, p.y, s, p.col, 0.9);
          if (s > 2.6 && p.c2 !== p.col && p.k > 0.8) P.dot(p.x + p.ox * s * 0.4, p.y + p.oy * s * 0.4, s * 0.85, p.c2, 0.75);
          if (s < 2.4) {        // 外側の小さな点は、流れの向きに点々と尾を引く
            var dir = p.vx > 0 ? -1 : 1, gap = s * 2.6 + 1.2;
            for (var e = 1; e <= 4; e++) P.dot(p.x + dir * gap * e, p.y, s * (1 - e * 0.18), p.col, 0.8 - e * 0.15);
          }
        }
      }
    };
    return [brush, sunflower, four];
  }

  document.addEventListener("DOMContentLoaded", function () {
    var cv = document.createElement("canvas");
    cv.className = "bg-field";
    cv.setAttribute("aria-hidden", "true");
    var ctx = cv.getContext("2d", { alpha: false });
    if (!ctx) return;
    document.body.insertBefore(cv, document.body.firstChild);

    var S = { W: 0, H: 0, mx: -1e4, my: -1e4, mOn: 0, mAt: -1e9 };
    var scenes = makeScenes(S), cur = 0, prev = -1, sceneT = 0, prevT = 0, last = 0, running = false, ready = false, img = null;

    function mask() {
      var m;
      if (document.body.hasAttribute("data-field-full")) m = "none";   // 埋め込みの見本（demo-field.html）：本文が無いので薄めない
      else if (S.W < 760) m = "linear-gradient(rgba(0,0,0,0.55), rgba(0,0,0,0.55))";
      else {
        var half = Math.min(S.W, 1120) / 2 - 30, L = S.W / 2 - half, R = S.W / 2 + half;
        m = "linear-gradient(90deg, #000 0px, #000 " + Math.max(0, L - 170) + "px, rgba(0,0,0,0.38) " + (L + 70) + "px, rgba(0,0,0,0.38) " + (L + 560) + "px, rgba(0,0,0,0.75) " + (L + 760) + "px, rgba(0,0,0,0.75) " + (R - 70) + "px, #000 " + (R + 170) + "px, #000 100%)";
      }
      cv.style.webkitMaskImage = m; cv.style.maskImage = m;
    }
    function size() {
      var w = window.innerWidth, h = window.innerHeight;
      if (w === S.W && Math.abs(h - S.H) < 120 && ready) return;   // スマホのアドレスバーの伸び縮みでは作り直さない
      S.W = w; S.H = h;
      var dpr = Math.min(2, window.devicePixelRatio || 1);
      cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
      img = ctx.createImageData(cv.width, cv.height);
      P.w = cv.width; P.h = cv.height; P.k = dpr; P.d = img.data;
      mask();
      for (var i = 0; i < scenes.length; i++) scenes[i].init();
      ready = true;
    }
    function draw(dt) {
      P.clear();
      var p = Math.min(1, sceneT / FADE_SEC);
      if (prev >= 0 && p < 1) { prevT += dt; P.A = 1 - p; scenes[prev].step(dt, prevT); }
      P.A = prev >= 0 ? p : 1; scenes[cur].step(dt, sceneT);
      P.A = 1;
      ctx.putImageData(img, 0, 0);
    }
    function loop(now) {
      if (document.hidden) { running = false; return; }
      var dt = Math.min(0.05, (now - last) / 1000 || 0.016); last = now;
      S.mOn = Math.max(0, Math.min(1, 1 - (performance.now() - S.mAt - 1500) / 1000));
      sceneT += dt;
      if (sceneT > SCENE_SEC) { prev = cur; prevT = sceneT; cur = (cur + 1) % scenes.length; scenes[cur].init(); sceneT = 0; }
      draw(dt);
      requestAnimationFrame(loop);
    }
    function start() { if (running || reduced) return; running = true; last = performance.now(); requestAnimationFrame(loop); }
    function still(sn, sec) {            // 止まった1枚：指定の場面を、指定の秒まで進めてから描く
      cur = sn; prev = -1; scenes[cur].init(); sceneT = 0;
      var n = Math.round(sec * 30);
      P.A = 0;
      for (var k = 0; k < n - 1; k++) { sceneT += 1 / 30; scenes[cur].step(1 / 30, sceneT); }
      sceneT += 1 / 30; draw(1 / 30);
    }

    size();
    var stillArgs = null;
    window.addEventListener("resize", function () { size(); if (stillArgs) still(stillArgs[0], stillArgs[1]); });
    window.addEventListener("pointermove", function (e) { S.mx = e.clientX; S.my = e.clientY; S.mAt = performance.now(); }, { passive: true });
    window.addEventListener("pointerdown", function (e) { S.mx = e.clientX; S.my = e.clientY; S.mAt = performance.now(); }, { passive: true });
    document.addEventListener("visibilitychange", function () { if (!document.hidden) start(); });
    // 埋め込みの見本から場面を切り替える：document に CustomEvent "field-scene"（detail.n = 0〜2）。今の場面を知らせる "field-scene-now"
    document.addEventListener("field-scene", function (e) {
      var n = e.detail && e.detail.n;
      if (typeof n !== "number" || n < 0 || n >= scenes.length || n === cur) return;
      prev = cur; prevT = sceneT; cur = n; scenes[cur].init(); sceneT = 0;
    });
    setInterval(function () { document.dispatchEvent(new CustomEvent("field-scene-now", { detail: { n: cur, t: sceneT } })); }, 250);

    var q = new URLSearchParams(location.search), qs = parseInt(q.get("fieldscene"), 10);
    if (!isNaN(qs) && qs >= 0 && qs < scenes.length) { reduced = true; stillArgs = [qs, parseFloat(q.get("fieldsec")) || 8]; still(stillArgs[0], stillArgs[1]); return; }
    if (reduced) { stillArgs = [1, 6]; still(1, 6); } else start();
  });
})();
