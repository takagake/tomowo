// 最初の画面の「道のり」：スクロールに合わせて、尾道港から百島の宿までの地図を進める。
// 宿に着いたら、人物が歩ける 3D の島（island3d.js）に切り替える。上へ戻すと地図も巻き戻る。
// - 地図は journeymap.js がプログラムで描く。ここはスクロールから進み具合 u（0〜1）を計算して "journey-frame" で渡す
// - 地図を描けないとき（"journeymap-fail"、または描画の部品が動かないとき）は、予備の動画 media/journey-*.mp4 を使う
// - 動きを減らす設定のとき、JavaScript が無いときは、今までどおり島だけを出す
// - 地図はドラッグで回せる（"journey-orbit" で角度を渡す）。回した角度のまま、スクロールで進む。「向きを戻す」で元の角度へ
// - 3D の島へは CustomEvent "journey"（detail.island = 島を描いてよいか）で知らせる
(function () {
  "use strict";
  var hero = document.querySelector("[data-journey]");
  var track = document.querySelector("[data-journey-track]");
  if (!hero || !track) return;
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;

  var film = hero.querySelector(".journey-film");
  var video = hero.querySelector(".journey-film video");
  var stage = hero.querySelector(".island-stage");
  var veil = hero.querySelector(".hero-veil");
  var rail = Array.prototype.slice.call(hero.querySelectorAll(".journey-rail li"));
  var header = document.querySelector(".site-header");
  // 丸いワイプの縁（オレンジの輪）
  var ring = document.createElement("div");
  ring.className = "jm-wipe";
  ring.setAttribute("aria-hidden", "true");
  hero.appendChild(ring);

  // 地図の進み具合（スクロールの割合 p）と、島への切り替えの位置
  var FILM_END = 0.72;   // p がここまでで地図が最後まで進む（宿に着いて DESTINATION が出る）
  var FADE_FROM = 0.75;  // 少し止めてから、ここで丸いワイプを始める
  var FADE_TO = 0.86;    // ここでワイプが広がり切り、島に切り替え終わる（残りは島を操作できる区間）

  var small = innerWidth < 760;
  hero.classList.add("is-journey");
  var off = false;
  var mode = "wait";     // wait → map（地図）または video（予備の動画）

  // 道のりをやめて、今までどおり島だけにする
  function stop() {
    off = true;
    hero.classList.remove("is-journey", "is-moving");
    hero.classList.add("is-arrived");
    hero.style.top = ""; hero.style.minHeight = ""; track.style.height = "";
    film.style.opacity = "0"; stage.style.opacity = ""; stage.style.clipPath = ""; stage.style.zIndex = ""; ring.style.opacity = "0";
    document.dispatchEvent(new CustomEvent("journey", { detail: { island: true } }));
  }

  // 予備の動画に切り替える
  function useVideo() {
    if (mode !== "wait" || off) return;
    if (!video || !video.canPlayType || !video.canPlayType("video/mp4")) return stop();
    mode = "video";
    film.classList.add("use-video");
    var conn = navigator.connection;
    video.src = small || (conn && conn.saveData) ? video.dataset.srcSm : video.dataset.srcLg;
    video.preload = "auto";
    video.load();
    video.addEventListener("error", stop);
    // iPhone の Safari は、一度再生してからでないとコマを描かないことがあるので、最初の操作で一瞬だけ再生して止める
    var primed = false;
    function prime() {
      if (primed) return;
      primed = true;
      var pr = video.play();
      if (pr && pr.then) pr.then(function () { video.pause(); }).catch(function () {});
    }
    ["touchstart", "pointerdown", "wheel", "keydown"].forEach(function (t) {
      addEventListener(t, prime, { once: true, passive: true });
    });
  }
  document.addEventListener("journeymap-ready", function () { if (mode === "wait") { mode = "map"; lastU = -1; } });
  document.addEventListener("journeymap-fail", useVideo);
  // 描画の部品（module）が動かないブラウザでは、知らせが来ないので動画にする
  setTimeout(function () { if (mode === "wait" && !window.__journeyMapLoading) useVideo(); }, 1500);

  // スクロールの長さと、見出しを貼り付けておく位置
  // スマホでは、アドレスバーが出ているときの高さ（100svh）で固定する。フリックでバーが伸び縮みするたびに
  // 大きさを変えると、地図と島が描き直しになってチラつくため（2026-12-28）
  var probe = null;
  if (matchMedia("(hover: none)").matches && window.CSS && CSS.supports && CSS.supports("height", "100svh")) {
    probe = document.createElement("div");
    probe.setAttribute("aria-hidden", "true");
    probe.style.cssText = "position:absolute;left:0;top:0;width:0;height:100svh;visibility:hidden;pointer-events:none";
    document.body.appendChild(probe);
  }
  function layout() {
    if (off) return;
    var vh = (probe && probe.offsetHeight) || innerHeight;
    var hh = header ? header.offsetHeight : 0;
    // 貼り付けている間、最初の画面が画面の高さいっぱいになるようにする（下に白い余白を出さない）
    hero.style.minHeight = vh - hh + "px";
    var heroH = hero.offsetHeight;
    var top = Math.min(hh, vh - heroH);
    hero.style.top = top + "px";
    track.style.height = heroH + Math.round(vh * (small ? 1.7 : 2.2)) + "px";
  }
  layout();
  addEventListener("resize", layout);
  // 文字（フォント）や画像が読み込まれて高さが変わったら、測り直す
  addEventListener("load", layout);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(layout);
  if ("ResizeObserver" in window) {
    var lastH = 0;
    new ResizeObserver(function () {
      if (hero.offsetHeight !== lastH) { lastH = hero.offsetHeight; layout(); }
    }).observe(hero);
  }

  function clamp(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }
  function wipe(f) {
    var w = hero.offsetWidth, h = hero.offsetHeight;
    var cx = parseFloat(hero.style.getPropertyValue("--wipe-x")), cy = parseFloat(hero.style.getPropertyValue("--wipe-y"));
    if (!(cx >= 0 && cx <= w)) cx = w * 0.7;
    if (!(cy >= 0 && cy <= h)) cy = h * 0.55;
    // 中心から一番遠い角まで届けば、画面全体が島になる
    var far = Math.max(Math.hypot(cx, cy), Math.hypot(w - cx, cy), Math.hypot(cx, h - cy), Math.hypot(w - cx, h - cy));
    var e = f * f * (3 - 2 * f);
    var r = e * far;
    if (f <= 0) {
      film.style.opacity = "1"; stage.style.opacity = "0"; stage.style.clipPath = ""; stage.style.zIndex = ""; ring.style.opacity = "0";
    } else if (f >= 1) {
      film.style.opacity = "0"; stage.style.opacity = "1"; stage.style.clipPath = ""; stage.style.zIndex = ""; ring.style.opacity = "0";
    } else {
      film.style.opacity = "1"; stage.style.opacity = "1"; stage.style.zIndex = "1";
      stage.style.clipPath = "circle(" + r.toFixed(1) + "px at " + cx.toFixed(1) + "px " + cy.toFixed(1) + "px)";
      ring.style.left = cx + "px"; ring.style.top = cy + "px";
      ring.style.width = ring.style.height = (2 * r).toFixed(1) + "px";
      ring.style.opacity = String(1 - 0.7 * e);
    }
  }
  function progress() {
    var r = track.getBoundingClientRect();
    var len = track.offsetHeight - hero.offsetHeight;
    var top = parseFloat(hero.style.top) || 0;
    return len > 0 ? clamp((top - r.top) / len) : 0;
  }

  // ---------- ドラッグで地図を回す ----------
  var orbit = { yaw: 0, tilt: 0 }, grab = null;
  var reset = hero.querySelector(".journey-reset");
  function mark() { var on = !!(orbit.yaw || orbit.tilt); hero.classList.toggle("has-turned", on); if (reset) reset.hidden = !on; }
  function turn() { document.dispatchEvent(new CustomEvent("journey-orbit", { detail: orbit })); mark(); }
  film.addEventListener("pointerdown", function (e) {
    if (mode !== "map" || off || grab || e.button || hero.classList.contains("is-arrived")) return;
    grab = { id: e.pointerId, x: e.clientX, y: e.clientY, yaw: orbit.yaw, tilt: orbit.tilt, on: false };
    film.setPointerCapture(e.pointerId);
  });
  film.addEventListener("pointermove", function (e) {
    if (!grab || e.pointerId !== grab.id) return;
    var dx = e.clientX - grab.x, dy = e.clientY - grab.y;
    if (!grab.on) {
      if (Math.hypot(dx, dy) < 6) return;
      if (e.pointerType === "touch" && Math.abs(dy) >= Math.abs(dx)) { grab = null; return; } // 指の縦の動きは、ページを進める操作
      grab.on = true; cancelAnimationFrame(back);
      film.classList.add("is-turning");
    }
    orbit.yaw = grab.yaw - (dx / film.clientWidth) * 200;
    orbit.tilt = Math.max(-30, Math.min(60, grab.tilt + (dy / film.clientHeight) * 90));
    turn();
  });
  function drop(e) { if (grab && e.pointerId === grab.id) { grab = null; film.classList.remove("is-turning"); } }
  film.addEventListener("pointerup", drop);
  film.addEventListener("pointercancel", drop);
  // 「向きを戻す」：近いほうの回り方で、なめらかに元の角度へ
  var back = 0;
  function unturn() {
    orbit.yaw *= 0.86; orbit.tilt *= 0.86;
    if (Math.abs(orbit.yaw) < 0.05 && Math.abs(orbit.tilt) < 0.05) orbit.yaw = orbit.tilt = 0;
    else back = requestAnimationFrame(unturn);
    turn();
  }
  if (reset) reset.addEventListener("click", function () {
    orbit.yaw = ((orbit.yaw + 180) % 360 + 360) % 360 - 180;
    cancelAnimationFrame(back); unturn();
  });

  var shown = null;      // 島を描かせているか
  var smooth = 0;        // 画面に出している地図の位置（0〜1）
  var lastP = -1, lastU = -1;
  function frame() {
    if (off) return;
    requestAnimationFrame(frame);
    var p = progress();
    var goal = clamp(p / FILM_END);
    smooth += (goal - smooth) * 0.2;
    if (Math.abs(goal - smooth) < 0.0005) smooth = goal;

    if (mode === "map") {
      // 島に切り替え終わったら、地図は描かない
      if (smooth !== lastU && p < FADE_TO) {
        lastU = smooth;
        document.dispatchEvent(new CustomEvent("journey-frame", { detail: { u: smooth } }));
      }
    } else if (mode === "video") {
      // 動画のコマを合わせる（前のコマ合わせが終わってから次を頼む）
      var d = video.duration;
      if (d && !video.seeking && video.readyState >= 1) {
        var t = smooth * (d - 0.05);
        if (Math.abs(video.currentTime - t) > 1 / 48) video.currentTime = t;
      }
    }
    if (p === lastP && smooth === goal) return;
    lastP = p;

    // 島への切り替え：宿の位置（journeymap.js が --wipe-x / --wipe-y で渡す）から丸く広げる
    var f = clamp((p - FADE_FROM) / (FADE_TO - FADE_FROM));
    wipe(f);
    var arrived = f >= 1;
    hero.classList.toggle("is-arrived", arrived);
    hero.classList.toggle("is-moving", p > 0.02 && !arrived);
    var wantIsland = f > 0;
    if (wantIsland !== shown) {
      shown = wantIsland;
      document.dispatchEvent(new CustomEvent("journey", { detail: { island: wantIsland } }));
    }

    // 道のりの表示（いまの区間に印）
    var cur = 0;
    rail.forEach(function (li, i) { if (goal >= parseFloat(li.dataset.at)) cur = i; });
    rail.forEach(function (li, i) {
      li.classList.toggle("is-now", i === cur);
      li.classList.toggle("is-done", i < cur);
    });
    if (veil && !small) veil.style.opacity = String(0.75 + 0.25 * f);
  }
  requestAnimationFrame(frame);
})();
