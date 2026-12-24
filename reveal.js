// reveal.js：写真を「粗い画素から、くっきりへ」解像させて見せる（写真そのものは加工しない）
// - John Maeda の計算的な表現にならい、画素の粒が 1 段ずつ細かくなって写真に落ち着く
// - 対象は <figure data-reveal><img ...></figure>。最後は元の img をそのまま表示する
// - 画面に入ったとき 1 回だけ。動きを減らす設定では、最初から写真を出す
(() => {
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const STEPS = [64, 40, 24, 14, 8, 4, 2];   // 画素の粒の大きさ（CSS px）。粗い→細かい
  const HOLD = 95;                           // 1 段あたりの時間（ms）

  function setup(fig) {
    const img = fig.querySelector("img");
    if (!img || reduce) return;
    fig.classList.add("is-waiting");
    const start = () => {
      const W = fig.clientWidth, H = Math.round(W * img.naturalHeight / img.naturalWidth);
      if (!W || !H) { fig.classList.remove("is-waiting"); return; }
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const cvs = document.createElement("canvas");
      cvs.setAttribute("aria-hidden", "true");
      cvs.width = W * dpr; cvs.height = H * dpr;
      cvs.className = "reveal-canvas";
      cvs.style.width = W + "px"; cvs.style.height = H + "px";
      fig.appendChild(cvs);
      const ctx = cvs.getContext("2d");
      const tmp = document.createElement("canvas"), tx = tmp.getContext("2d");
      ctx.imageSmoothingEnabled = false;
      // 1 段描く：小さく縮めてから、ぼかさずに拡大すると、四角い画素の粒になる
      const draw = (px) => {
        const w = Math.max(1, Math.round(W / px)), h = Math.max(1, Math.round(H / px));
        tmp.width = w; tmp.height = h;
        tx.drawImage(img, 0, 0, w, h);
        ctx.clearRect(0, 0, cvs.width, cvs.height);
        ctx.drawImage(tmp, 0, 0, w, h, 0, 0, cvs.width, cvs.height);
      };
      fig.classList.remove("is-waiting");
      fig.classList.add("is-revealing");
      let i = 0, last = 0;
      const tick = (t) => {
        if (!last) last = t;
        if (t - last >= HOLD || i === 0) {
          if (i < STEPS.length) { draw(STEPS[i]); i++; last = t; }
          else {
            // 最後は元の写真へ。canvas は薄く消す
            fig.classList.remove("is-revealing");
            fig.classList.add("is-revealed");
            setTimeout(() => cvs.remove(), 700);
            return;
          }
        }
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    };
    const ready = () => {
      const io = new IntersectionObserver((es) => {
        if (es.some((e) => e.isIntersecting)) { io.disconnect(); start(); }
      }, { threshold: 0.25 });
      io.observe(fig);
    };
    if (img.complete && img.naturalWidth) ready(); else img.addEventListener("load", ready, { once: true });
  }

  const init = () => document.querySelectorAll("[data-reveal]").forEach(setup);
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
})();
