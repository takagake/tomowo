// スマートフォンのメニューの開け閉め
document.addEventListener("DOMContentLoaded", function () {
  var button = document.querySelector(".menu-toggle");
  var nav = document.getElementById("site-nav");
  if (!button || !nav) return;
  button.addEventListener("click", function () {
    var open = nav.classList.toggle("is-open");
    button.setAttribute("aria-expanded", open ? "true" : "false");
    button.textContent = open ? "閉じる" : "メニュー";
  });
});

// 最初の画面の動き（3D の島・動画）：止める・再生するボタン。動きを減らす設定の人には、止めた状態で出す
document.addEventListener("DOMContentLoaded", function () {
  var video = document.querySelector(".hero-video");
  var pause = document.querySelector(".hero-pause");
  if (!pause) return;
  var stoppedNow = false;
  function setState(stopped) {
    stoppedNow = stopped;
    if (video) { if (stopped) { video.pause(); } else { video.play().catch(function () {}); } }
    pause.setAttribute("aria-pressed", stopped ? "true" : "false");
    pause.textContent = stopped ? "動きを再生する" : "動きを止める";
    // 背景の流れ（fx.js）にも知らせる
    document.dispatchEvent(new CustomEvent("hero-motion", { detail: { stopped: stopped } }));
  }
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    if (video) video.removeAttribute("autoplay");
    setState(true);
  }
  pause.addEventListener("click", function () { setState(!stoppedNow); });
});
