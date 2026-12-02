/* Анимации интерфейса: появление ответа, «пилюля» у переключателей, прокрутка цифр отчёта,
   искры у звёздочки избранного и галочка у кнопки копирования, плавные раскрытия блоков,
   смена текста в строке статуса и рисование линий графика.
   При системной настройке «уменьшить движение» всё показывается сразу, без анимации. */
(() => {
  "use strict";
  const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
  const ease = (k) => 1 - Math.pow(1 - k, 4);

  const css = `
  /* ответ появляется по словам: быстро, весь текст за полсекунды-секунду */
  .mw { opacity: 0; display: inline; animation: mw-in .38s cubic-bezier(.2,.7,.2,1) forwards; animation-delay: var(--d, 0ms); }
  @keyframes mw-in { from { opacity: 0; filter: blur(3px); } to { opacity: 1; filter: none; } }

  /* ход анализа: новый этап выезжает, галочка рисуется */
  .steps li.enter { animation: st-in .32s cubic-bezier(.2,.7,.2,1) both; }
  @keyframes st-in { from { opacity: 0; transform: translateY(-4px); } to { opacity: 1; transform: none; } }
  .steps li.checked .ic svg { animation: st-pop .36s cubic-bezier(.34,1.56,.64,1) both; }
  .steps li.checked .ic svg path { stroke-dasharray: 18; stroke-dashoffset: 18; animation: st-draw .32s ease-out .04s forwards; }
  @keyframes st-pop { from { transform: scale(.4); opacity: 0; } to { transform: none; opacity: 1; } }
  @keyframes st-draw { to { stroke-dashoffset: 0; } }

  /* пилюля: подложка выбранного пункта переезжает к новому */
  .has-pill { position: relative; isolation: isolate; }
  .mpill { position: absolute; left: 0; top: 0; z-index: -1; border-radius: 999px; pointer-events: none;
    transition: transform .34s cubic-bezier(.3,1.25,.5,1), width .34s cubic-bezier(.3,1.25,.5,1), height .2s, opacity .15s; }
  .has-pill.no-anim .mpill { transition: none; }
  /* в легенде графика своё правило для <i> (2px углы), поэтому радиус и блок задаются с запасом специфичности */
  .has-pill > .mpill { display: block; border-radius: 999px; }
  .tabs.has-pill .tab[aria-selected="true"], .seg3.has-pill button[aria-pressed="true"],
  .pseg.has-pill button[aria-pressed="true"] { background: transparent; }
  .tabs.has-pill .tab, .seg3.has-pill button, .pseg.has-pill button { transition: color .2s; }
  .tabs > .mpill, .seg3 > .mpill { background: var(--mint); }
  .pseg > .mpill { background: var(--hover-strong); }

  /* переключатели двигает пружина из springs.js */

  /* искры у звёздочки */
  .mburst { position: relative; }
  .mburst svg { animation: mb-pop .5s cubic-bezier(.34,1.56,.64,1); }
  @keyframes mb-pop { 0% { transform: scale(.6); } 60% { transform: scale(1.25); } 100% { transform: none; } }
  .mspark { position: absolute; left: 50%; top: 50%; width: 5px; height: 5px; margin: -2.5px; border-radius: 50%;
    background: var(--c, var(--accent)); pointer-events: none; animation: ms-fly .6s cubic-bezier(.2,.7,.3,1) forwards; }
  @keyframes ms-fly { 0% { transform: rotate(var(--a)) translateX(4px) scale(1); opacity: 1; }
    100% { transform: rotate(var(--a)) translateX(22px) scale(.2); opacity: 0; } }

  /* копирование: иконка ненадолго становится галочкой */
  .mcopied svg { animation: mb-pop .45s cubic-bezier(.34,1.56,.64,1); color: var(--accent); }

  @media (prefers-reduced-motion: reduce) {
    .mw, .steps li.enter, .steps li.checked .ic svg, .steps li.checked .ic svg path, .mburst svg, .mcopied svg { animation: none !important; opacity: 1; stroke-dashoffset: 0; }
    .mpill { transition: none; } .mspark { display: none; }
  }`;
  const style = document.createElement("style");
  style.textContent = css;
  document.head.appendChild(style);

  // ---------- текст по словам ----------
  function reveal(root, { max = 900 } = {}) {
    if (still() || !root) return;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode: (n) => n.nodeValue.trim() && !n.parentElement.closest(".mw, button, svg, .full") ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT });
    const nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);
    const words = nodes.reduce((n, t) => n + t.nodeValue.split(/\s+/).filter(Boolean).length, 0);
    if (!words) return;
    const step = Math.min(28, max / words);                         // длинный текст появляется быстрее на слово
    let i = 0;
    for (const t of nodes) {
      const frag = document.createDocumentFragment();
      for (const part of t.nodeValue.split(/(\s+)/)) {
        if (!part) continue;
        if (/^\s+$/.test(part)) { frag.appendChild(document.createTextNode(part)); continue; }
        const s = document.createElement("span");
        s.className = "mw"; s.style.setProperty("--d", `${Math.round(i++ * step)}ms`); s.textContent = part;
        frag.appendChild(s);
      }
      t.replaceWith(frag);
    }
    // когда текст проявился, обёртки слов убираются: абзац снова обычный текст, его удобно выделять и копировать
    setTimeout(() => {
      if (!root.isConnected) return;
      root.querySelectorAll(".mw").forEach((s) => s.replaceWith(s.firstChild || ""));
      root.normalize();
    }, Math.round(i * step) + 450);
  }

  // ---------- цифры отчёта ----------
  function countText(el, dur = 900) {
    if (still() || el._counted) return;
    el._counted = true;
    const full = el.textContent;
    const m = full.match(/^(\D*?)(\d[\d\s\u00a0\u202f]*\d|\d)(?:,(\d+))?(.*)$/);
    if (!m) return;
    const sep = (m[2].match(/[\s\u00a0\u202f]/) || [" "])[0];
    const dec = m[3] ? m[3].length : 0;
    const target = parseFloat(m[2].replace(/[\s\u00a0\u202f]/g, "") + (dec ? "." + m[3] : ""));
    if (!isFinite(target)) return;
    const fmt = (v) => {
      const [int, frac] = v.toFixed(dec).split(".");
      return m[1] + int.replace(/\B(?=(\d{3})+(?!\d))/g, sep) + (frac ? "," + frac : "") + m[4];
    };
    const t0 = performance.now();
    const step = (t) => {
      const k = Math.min(1, Math.max(0, (t - t0) / dur));              // кадр может прийти со временем чуть раньше старта
      el.textContent = k < 1 ? fmt(target * ease(k)) : full;
      if (k < 1 && el.isConnected) requestAnimationFrame(step);
    };
    el.textContent = fmt(0);
    requestAnimationFrame(step);
  }

  // ---------- пилюля у групп переключателей ----------
  const GROUPS = [[".tabs", ".tab", "aria-selected"], [".seg3", "button", "aria-pressed"], [".pseg", "button", "aria-pressed"]];
  function pill(group, itemSel, attr) {
    if (group._pill) return;
    const p = document.createElement("i");
    p.className = "mpill";
    group.prepend(p); group.classList.add("has-pill", "no-anim");
    group._pill = p;
    const place = () => {
      const on = [...group.querySelectorAll(":scope > " + itemSel)].find((b) => b.getAttribute(attr) === "true");
      if (!on || !on.offsetWidth) { p.style.opacity = "0"; return; }
      p.style.opacity = "1";
      // дробные координаты: округление offsetLeft давало сдвиг на полпикселя и разные поля слева и справа
      // делим на масштаб, чтобы анимация открытия окна (scale) не сбивала расчёт
      const g = group.getBoundingClientRect(), r = on.getBoundingClientRect(), k = g.width / group.offsetWidth || 1;
      p.style.width = r.width / k + "px"; p.style.height = r.height / k + "px";
      p.style.transform = `translate(${(r.left - g.left) / k - group.clientLeft}px, ${(r.top - g.top) / k - group.clientTop}px)`;
    };
    place();
    requestAnimationFrame(() => group.classList.remove("no-anim"));
    new MutationObserver(place).observe(group, { subtree: true, attributes: true, attributeFilter: [attr] });
    new ResizeObserver(() => { group.classList.add("no-anim"); place(); requestAnimationFrame(() => group.classList.remove("no-anim")); }).observe(group);
  }
  function scan(root) {
    for (const [g, item, attr] of GROUPS) {
      if (root.matches && root.matches(g)) pill(root, item, attr);
      root.querySelectorAll && root.querySelectorAll(g).forEach((el) => pill(el, item, attr));
    }
  }
  new MutationObserver((ms) => ms.forEach((m) => m.addedNodes.forEach((n) => n.nodeType === 1 && scan(n))))
    .observe(document.documentElement, { childList: true, subtree: true });
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => scan(document));
  else scan(document);

  // ---------- искры и галочка ----------
  const SPARK = ["#ffcf5c", "var(--accent)", "#ff8a65", "#6db8ff"];
  function burst(btn) {
    if (still() || !btn) return;
    btn.classList.remove("mburst"); void btn.offsetWidth; btn.classList.add("mburst");
    for (let i = 0; i < 8; i++) {
      const s = document.createElement("span");
      s.className = "mspark";
      s.style.setProperty("--a", `${i * 45 + 22}deg`); s.style.setProperty("--c", SPARK[i % SPARK.length]);
      btn.appendChild(s);
      setTimeout(() => s.remove(), 650);
    }
    setTimeout(() => btn.classList.remove("mburst"), 600);
  }
  function copied(btn) {
    if (!btn) return;
    const use = btn.querySelector("use"), was = use && use.getAttribute("href");
    if (use) use.setAttribute("href", "#i-check");
    btn.classList.add("mcopied");
    setTimeout(() => { if (use) use.setAttribute("href", was); btn.classList.remove("mcopied"); }, 1300);
  }

  // ---------- пыль: удалённая строка рассыпается, как от щелчка ----------
  // Строку перерисовываем на холст: фон с её скруглением и каждый кусок текста её шрифтом и цветом.
  // Каждый видимый пиксель с шагом в 2 px становится пылинкой своего цвета. Волна идёт слева направо,
  // пылинки срываются вверх и вправо, крутятся в потоке и гаснут. Потом место строки схлопывается.
  const opaque = (c) => c && c !== "transparent" && !/rgba?\([^)]*,\s*0\)$/.test(c);
  function snapshot(el, r, dpr) {
    const cv = document.createElement("canvas");
    cv.width = Math.ceil(r.width * dpr); cv.height = Math.ceil(r.height * dpr);
    const g = cv.getContext("2d"); g.scale(dpr, dpr);
    const cs = getComputedStyle(el);
    if (opaque(cs.backgroundColor)) {
      g.fillStyle = cs.backgroundColor;
      g.beginPath(); g.roundRect ? g.roundRect(0, 0, r.width, r.height, parseFloat(cs.borderTopLeftRadius) || 0) : g.rect(0, 0, r.width, r.height); g.fill();
    }
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const t = walker.currentNode, txt = t.nodeValue.trim(); if (!txt) continue;
      const p = t.parentElement, ps = getComputedStyle(p);
      if (ps.visibility === "hidden" || ps.display === "none" || +ps.opacity === 0) continue;
      const range = document.createRange(); range.selectNodeContents(t);
      const box = range.getBoundingClientRect(); if (!box.width) continue;
      g.font = `${ps.fontStyle} ${ps.fontWeight} ${ps.fontSize} ${ps.fontFamily}`;
      if ("letterSpacing" in g && ps.letterSpacing !== "normal") g.letterSpacing = ps.letterSpacing;
      g.fillStyle = ps.color; g.textBaseline = "middle";
      g.fillText(txt, box.left - r.left, box.top - r.top + box.height / 2, box.width + 2);
    }
    return { cv, img: g.getImageData(0, 0, cv.width, cv.height) };
  }
  function dust(el, { delay = 0 } = {}) {
    return new Promise((resolve) => {
      if (!el || !el.isConnected) return resolve();
      const r = el.getBoundingClientRect();
      const collapse = () => {                                         // место под строкой схлопывается, соседи подтягиваются
        const h = el.offsetHeight;
        el.style.cssText += `;height:${h}px;overflow:hidden;transition:height .32s cubic-bezier(.4,0,.2,1),margin .32s,padding .32s`;
        void el.offsetHeight;
        el.style.height = "0px"; el.style.paddingTop = el.style.paddingBottom = "0px"; el.style.marginTop = el.style.marginBottom = "0px";
        setTimeout(resolve, 340);
      };
      if (still() || !r.width || r.bottom < 0 || r.top > innerHeight) {
        el.style.transition = "opacity .2s"; el.style.opacity = "0"; return setTimeout(collapse, 200);
      }
      const dpr = Math.min(devicePixelRatio || 1, 2), { cv: snap, img } = snapshot(el, r, dpr);
      const PAD = 180, cv = document.createElement("canvas");             // холст шире строки: пыли есть куда лететь
      cv.width = Math.ceil((r.width + PAD) * dpr); cv.height = Math.ceil((r.height + PAD) * dpr);
      cv.style.cssText = `position:fixed;left:${r.left}px;top:${r.top - PAD}px;width:${r.width + PAD}px;height:${r.height + PAD}px;pointer-events:none;z-index:9999`;
      const g = cv.getContext("2d"); g.scale(dpr, dpr);
      // строка режется на клетки 2×2 px. Пока волна не дошла, клетка рисуется кусочком чёткого снимка,
      // поэтому текст до распада не выглядит пиксельным; дошла — клетка становится пылинкой своего цвета
      const parts = [], step = Math.max(1, Math.round(2 * dpr)), d = img.data, cell = step / dpr;
      for (let y = 0; y < img.height; y += step) for (let x = 0; x < img.width; x += step) {
        let best = -1, a = 0;
        for (let yy = y; yy < Math.min(y + step, img.height); yy++) for (let xx = x; xx < Math.min(x + step, img.width); xx++) {
          const i = (yy * img.width + xx) * 4; if (d[i + 3] > a) { a = d[i + 3]; best = i; }
        }
        if (a < 12) continue;
        const px = x / dpr, py = y / dpr;
        parts.push({ sx: x, sy: y, x: px, y: py + PAD, c: `rgba(${d[best]},${d[best + 1]},${d[best + 2]},${(a / 255).toFixed(2)})`,
          t0: delay + (px / r.width) * .55 + Math.random() * .3,            // волна слева направо с рваным краем
          vx: 30 + Math.random() * 90, vy: -(25 + Math.random() * 75), w: Math.random() * 6.28, s: 1.1 + Math.random() * .9, life: .7 + Math.random() * .6 });
      }
      document.body.appendChild(cv);
      el.style.visibility = "hidden";
      const start = performance.now();
      const frame = (now) => {
        const t = (now - start) / 1000; let alive = 0;
        g.clearRect(0, 0, r.width + PAD, r.height + PAD);
        for (const p of parts) {
          const k = t - p.t0;
          if (k < 0) { g.globalAlpha = 1; g.drawImage(snap, p.sx, p.sy, step, step, p.x, p.y, cell, cell); alive++; continue; }
          if (k > p.life) continue;
          alive++;
          const e = k / p.life, drift = Math.sin(p.w + k * 6) * 10 * e;   // завихрение: пылинку раскачивает потоком
          g.globalAlpha = (1 - e) * (1 - e);
          g.fillStyle = p.c;
          const sz = p.s * (1 - e * .6);
          g.fillRect(p.x + p.vx * k + k * k * 40 + drift, p.y + p.vy * k - k * k * 30, sz, sz);
        }
        if (alive) requestAnimationFrame(frame); else { cv.remove(); collapse(); }
      };
      requestAnimationFrame(frame);
    });
  }
  // отчёт в чате не дробим: в нём графики, их на холст не перенести; он коротко растворяется вверх
  function vanish(el) {
    return new Promise((resolve) => {
      if (!el || !el.isConnected) return resolve();
      if (still()) return resolve();
      el.style.transition = "opacity .45s ease, filter .45s ease, transform .45s cubic-bezier(.4,0,.2,1)";
      el.style.opacity = "0"; el.style.filter = "blur(6px)"; el.style.transform = "translateY(-8px) scale(.985)";
      setTimeout(resolve, 460);
    });
  }

  // ---------- плавные раскрытия, смена текста и уход блоков ----------
  const OUT = "cubic-bezier(.22,1,.36,1)", IO = "cubic-bezier(.65,0,.35,1)", IN = "cubic-bezier(.4,0,1,1)";
  const SHUT = { height: "0px", opacity: 0, marginTop: "0px", marginBottom: "0px", paddingTop: "0px", paddingBottom: "0px" };
  // прерывает раскрытие или сворачивание на полпути: блок остаётся в том виде, в каком нужен вызывающему
  function settle(el) {
    if (!el || !el._slide) return;
    const a = el._slide; el._slide = null; a.cancel(); el.style.overflow = "";
  }
  // блок раскрывается и сворачивается по высоте; hidden ставится в конце, поэтому соседи не прыгают
  function slide(el, show, { dur = 240 } = {}) {
    return new Promise((done) => {
      if (!el) return done();
      const cur = el._slide ? el.getBoundingClientRect().height : null;   // прервали на полпути: продолжаем с этой высоты
      settle(el);
      if (still() || !el.isConnected) { el.hidden = !show; return done(); }
      if (show) el.hidden = false;
      const cs = getComputedStyle(el), h = el.getBoundingClientRect().height;
      if (!h) { el.hidden = !show; return done(); }
      const open = { height: h + "px", opacity: 1, marginTop: cs.marginTop, marginBottom: cs.marginBottom, paddingTop: cs.paddingTop, paddingBottom: cs.paddingBottom };
      const from = show ? { ...SHUT } : open, to = show ? open : SHUT;
      if (cur != null) from.height = cur + "px";
      el.style.overflow = "hidden";
      const a = el._slide = el.animate([from, to], { duration: dur, easing: show ? OUT : IO });
      a.finished.then(() => {
        if (el._slide !== a) return done();
        el._slide = null; el.style.overflow = ""; if (!show) el.hidden = true; done();
      }, () => done());
    });
  }
  // содержимое блока меняется сразу, а его высота доезжает до новой
  function morph(el, mutate) {
    if (!el || still() || !el.isConnected) return mutate();
    const h0 = el.getBoundingClientRect().height;
    mutate();
    const h1 = el.getBoundingClientRect().height;
    if (!h0 || !h1 || Math.abs(h1 - h0) < 4) return;
    if (el._morph) el._morph.cancel();
    el.style.overflow = "hidden";
    const a = el._morph = el.animate([{ height: h0 + "px" }, { height: h1 + "px" }],
      { duration: Math.min(460, 220 + Math.abs(h1 - h0) * .25), easing: OUT });
    const end = () => { if (el._morph === a) { el._morph = null; el.style.overflow = ""; } };
    a.finished.then(end, end);
  }
  // строка статуса: старый текст уходит вверх, новый приходит снизу; частые смены не копятся в очередь
  function swap(el, text) {
    if (!el) return;
    if (still()) { el.textContent = text; return; }
    if (el._swTo === text || (el._swTo == null && el.textContent === text)) return;
    el._swTo = text;
    if (el._swOut) return;                                            // старый текст ещё уходит: покажем самый свежий
    if (el._swIn) el._swIn.cancel();
    const out = el._swOut = el.animate([{ opacity: 1, transform: "none" }, { opacity: 0, transform: "translateY(-5px)" }], { duration: 110, easing: IN });
    const next = () => {
      el._swOut = null; el.textContent = el._swTo; el._swTo = null;
      el._swIn = el.animate([{ opacity: 0, transform: "translateY(6px)" }, { opacity: 1, transform: "none" }], { duration: 240, easing: OUT });
    };
    out.finished.then(next, next);
  }
  // блок, который убирают: он выходит из потока, остаётся на своём месте и растворяется, соседи сразу занимают его место
  function leave(el, { dur = 200, y = -10 } = {}) {
    if (!el || el.hidden || el._leave) return;
    const r = el.getBoundingClientRect();
    if (still() || !el.isConnected || !r.width || !r.height) { el.hidden = true; return; }
    const keep = el.style.cssText;
    el.style.cssText += `;position:absolute;left:0;top:0;margin:0;width:${r.width}px;height:${r.height}px;pointer-events:none;z-index:4`;
    const r0 = el.getBoundingClientRect();                            // где оказался ноль опорного блока
    el.style.left = r.left - r0.left + "px"; el.style.top = r.top - r0.top + "px";
    el.inert = true;
    const a = el.animate([{ opacity: 1, transform: "none" }, { opacity: 0, transform: `translateY(${y}px) scale(.985)` }], { duration: dur, easing: IN, fill: "forwards" });
    el._leave = { a, keep };
    const end = () => { if (!el._leave || el._leave.a !== a) return; el.hidden = true; stay(el); };
    a.finished.then(end, end);
  }
  // отмена ухода: блок возвращается в поток в прежнем виде
  function stay(el) {
    if (!el || !el._leave) return;
    const { a, keep } = el._leave; el._leave = null;
    el.inert = false; el.style.cssText = keep; a.cancel();
  }
  // всплывающее меню, которое удаляют из DOM: сначала короткий уход, потом удаление
  function out(el, ms = 130) {
    if (!el) return;
    if (still()) { el.remove(); return; }
    el.classList.add("leaving"); el.inert = true;
    setTimeout(() => el.remove(), ms);
  }
  // линии графика рисуются слева направо, пунктир проявляется следом
  function drawLines(plot, dur = 1000) {
    if (still() || !plot) return;
    plot.querySelectorAll(".scatterlayer .trace").forEach((tr) => {
      const path = tr.querySelector("path.js-line"); if (!path) return;
      const dash = getComputedStyle(path).strokeDasharray;
      if (dash && dash !== "none") { tr.animate([{ opacity: 0 }, { opacity: 1 }], { duration: dur * .5, delay: dur * .45, easing: "ease-out", fill: "backwards" }); return; }
      const len = path.getTotalLength(); if (!len) return;
      path.animate([{ strokeDasharray: `${len}px`, strokeDashoffset: `${len}px` }, { strokeDasharray: `${len}px`, strokeDashoffset: "0px" }], { duration: dur, easing: IO });
    });
  }
  // «Ход анализа» под ответом: список разворачивается и сворачивается плавно, а не щелчком
  document.addEventListener("click", (e) => {
    const sum = e.target.closest && e.target.closest("details.steps > summary");
    if (!sum || still()) return;
    const det = sum.parentElement, body = det.querySelector(":scope > ol"); if (!body) return;
    e.preventDefault();
    if (det.open && !det.classList.contains("closing")) {
      det.classList.add("closing");
      slide(body, false, { dur: 200 }).then(() => {
        if (!det.classList.contains("closing")) return;               // успели открыть заново
        det.open = false; det.classList.remove("closing"); body.hidden = false;
      });
    } else { det.classList.remove("closing"); det.open = true; slide(body, true); }
  });

  window.Motion = { reveal, countText, burst, copied, still, dust, vanish, slide, settle, morph, swap, leave, stay, out, drawLines };
})();
