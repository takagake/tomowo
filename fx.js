// TAKAGAKE の動き（2026-12-23 追加）
// 1. 見出しが、AI の返答のように1文字ずつ書き出される
// 2. （2026-12-23 の午後に、最初の画面は 3D の島 island3d.js に替えた）
// 3. 業務の見本：元の文のどこを使ったかを光らせながら、仕上がりを書き出す
// 動きを減らす設定の人には、どれも動かさずに最後の状態で出す。
document.documentElement.classList.add("js");

(function () {
  var reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  document.addEventListener("DOMContentLoaded", function () {
    streamHeadline();
    demo();
  });

  // ---------- 1. 見出しの書き出し ----------
  function streamHeadline() {
    var h1 = document.querySelector("h1.stream");
    if (!h1 || reduced) return;
    // 1文字ずつに分けても、読み上げでは1つの見出しとして読まれるようにする
    h1.setAttribute("aria-label", h1.textContent.replace(/\s+/g, ""));
    var chars = [];
    Array.prototype.forEach.call(h1.querySelectorAll("span"), function (line) {
      Array.prototype.slice.call(line.childNodes).forEach(function (node) {
        if (node.nodeType !== 3) return;
        var frag = document.createDocumentFragment();
        Array.from(node.textContent).forEach(function (c) {
          var s = document.createElement("span");
          s.className = "ch";
          s.textContent = c;
          frag.appendChild(s);
          chars.push(s);
        });
        line.replaceChild(frag, node);
      });
    });
    var caret = document.createElement("span");
    caret.className = "caret";
    caret.setAttribute("aria-hidden", "true");
    h1.classList.add("is-streaming");
    var i = 0;
    function next() {
      if (i >= chars.length) {
        setTimeout(function () { caret.classList.add("is-done"); }, 2400);
        return;
      }
      chars[i].classList.add("on");
      chars[i].after(caret);
      var c = chars[i].textContent;
      i++;
      setTimeout(next, /[、。，]/.test(c) ? 260 : 46);
    }
    setTimeout(next, 450);
  }

  // ---------- 3. 業務の見本 ----------
  function demo() {
    var root = document.querySelector("[data-demo]");
    if (!root) return;
    var tabs = Array.prototype.slice.call(root.querySelectorAll('[role="tab"]'));
    var run = root.querySelector("[data-run]");
    var token = 0;

    function panel() { return root.querySelector('[role="tabpanel"]:not([hidden])'); }
    function clear(p) {
      Array.prototype.forEach.call(p.querySelectorAll("[data-v]"), function (el) {
        el.textContent = ""; el.classList.remove("is-done", "is-typing");
      });
      Array.prototype.forEach.call(p.querySelectorAll("mark"), function (m) { m.classList.remove("is-hot", "is-used"); });
    }
    function fillAll(p) {
      Array.prototype.forEach.call(p.querySelectorAll("[data-v]"), function (el) {
        el.textContent = el.getAttribute("data-v"); el.classList.add("is-done");
      });
      Array.prototype.forEach.call(p.querySelectorAll("mark"), function (m) { m.classList.add("is-used"); });
    }
    function start() {
      var p = panel();
      var my = ++token;
      clear(p);
      if (reduced) { fillAll(p); run.textContent = "もう一度"; return; }
      var outs = Array.prototype.slice.call(p.querySelectorAll("[data-v]"));
      var out = p.querySelector(".demo-out");
      out.setAttribute("aria-busy", "true");
      run.disabled = true; run.textContent = "書き出し中…";
      var k = 0;
      function field() {
        if (my !== token) return;
        if (k >= outs.length) {
          out.removeAttribute("aria-busy");
          run.disabled = false; run.textContent = "もう一度";
          return;
        }
        var el = outs[k++];
        var mark = p.querySelector('mark[data-k="' + el.getAttribute("data-k") + '"]');
        if (mark) mark.classList.add("is-hot");
        el.classList.add("is-typing");
        var text = Array.from(el.getAttribute("data-v")), n = 0;
        setTimeout(function type() {
          if (my !== token) return;
          el.textContent = text.slice(0, ++n).join("");
          if (n < text.length) { setTimeout(type, 26); return; }
          el.classList.remove("is-typing"); el.classList.add("is-done");
          if (mark) { mark.classList.remove("is-hot"); mark.classList.add("is-used"); }
          setTimeout(field, 260);
        }, 380);
      }
      field();
    }
    function select(tab) {
      token++;
      tabs.forEach(function (t) {
        var on = t === tab;
        t.setAttribute("aria-selected", on ? "true" : "false");
        t.tabIndex = on ? 0 : -1;
        document.getElementById(t.getAttribute("aria-controls")).hidden = !on;
      });
      clear(panel());
      run.disabled = false; run.textContent = "AI に渡す";
    }
    tabs.forEach(function (t, i) {
      t.addEventListener("click", function () { select(t); });
      t.addEventListener("keydown", function (e) {
        var d = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
        if (!d) return;
        var nt = tabs[(i + d + tabs.length) % tabs.length];
        select(nt); nt.focus(); e.preventDefault();
      });
    });
    run.addEventListener("click", start);
    clear(panel());
    // 画面に入ったら、最初の1回だけ自動で動かす
    if (!reduced && "IntersectionObserver" in window) {
      var io = new IntersectionObserver(function (en) {
        if (en[0].isIntersecting) { io.disconnect(); start(); }
      }, { threshold: 0.45 });
      io.observe(root);
    }
  }
})();
