/* Анимации интерфейса: появление ответа, «пилюля» у переключателей, прокрутка цифр отчёта,
   искры у звёздочки избранного и галочка у кнопки копирования.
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
      const k = Math.min(1, (t - t0) / dur);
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

  window.Motion = { reveal, countText, burst, copied, still };
})();
