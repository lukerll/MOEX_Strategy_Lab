/* Сезонные праздники: снег за интерфейсом, шапки снега на кнопках, гирлянда под верхней панелью.
   Шапку Signal рисует signal.js, здесь только включение. Всё держится на классе season у <html>:
   снимите класс, и оформление исчезнет без перезагрузки.
   По умолчанию включается само с 1 декабря по 14 января, выбор человека в настройках важнее. */
(() => {
  "use strict";
  const root = document.documentElement;
  const KEY = "msa_season";
  const still = matchMedia("(prefers-reduced-motion: reduce)");

  const inSeason = (d = new Date()) => d.getMonth() === 11 || (d.getMonth() === 0 && d.getDate() <= 14);
  const stored = () => { try { return localStorage.getItem(KEY); } catch (_) { return null; } };
  const isOn = () => { const s = stored(); return s === null ? inSeason() : s === "1"; };

  // ---------- стили ----------
  // шапка снега: пологий сугроб с двумя каплями, белый с тонкой обводкой, чтобы читался и на светлом фоне
  // плитка сугроба 40×12: волнистый верх, ровный низ, иногда капля. Повторяется по ширине кнопки без растяжения
  const tile = (fill) => encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 12" width="40" height="12">
    <path d="M0 6.5 C 3 3.2, 8 2.4, 13 4 C 18 1.4, 25 1.2, 29.5 3.8 C 33.5 2.2, 37.5 3, 40 6.5 L 40 9.6
      C 35 9.8, 33 9.9, 30.6 9.8 C 30.2 11.6, 27.6 11.8, 27.2 9.8 L 9.8 9.9 C 7 10, 3 9.8, 0 9.6 Z" fill="${fill}"/></svg>`);
  const css = `
  .season-snow { position: fixed; inset: 0; width: 100%; height: 100%; pointer-events: none; z-index: 0; }
  html.season .top, html.season .shell { position: relative; z-index: 1; }
  html:not(.season) .season-snow, html:not(.season) .season-garland { display: none; }

  /* шапка снега: ряд сугробов разного размера на общей подложке и две сосульки-капли */
  html.season #newBtn::after, html.season .send::after, html.season .btn-mint::after, html.season .example::after {
    content: ""; position: absolute; pointer-events: none; left: 10px; right: 10px; top: -6px; height: 12px; z-index: 2;
    background: url("data:image/svg+xml,${tile("#f4f9fb")}") 0 0 / 40px 12px round;
    border-radius: 8px 8px 3px 3px;
    filter: drop-shadow(0 1px .6px rgba(30, 60, 80, .22)); opacity: .95; }
  html.season[data-theme="dark"] #newBtn::after, html.season[data-theme="dark"] .send::after, html.season[data-theme="dark"] .btn-mint::after, html.season[data-theme="dark"] .example::after { opacity: .82; }
  html.season[data-theme="light"] #newBtn::after, html.season[data-theme="light"] .send::after,
  html.season[data-theme="light"] .btn-mint::after, html.season[data-theme="light"] .example::after {
    filter: drop-shadow(0 0 .6px rgba(70, 105, 125, .55)) drop-shadow(0 1.5px 1px rgba(70, 105, 125, .18)); opacity: 1; }
  html.season .send, html.season .btn-mint, html.season .example { position: relative; }
  html.season .send::after { left: 5px; right: 5px; top: -5px; height: 10px; background-size: 28px 10px; }
  html.season .example::after { left: 16px; right: auto; width: 38%; }
  html.season .btn-mint::after { left: 8px; right: 8px; }
  html.rail.season #newBtn::after { left: 7px; right: 7px; }
  html.season .top { z-index: 2; }

  .season-garland { position: absolute; left: 0; right: 0; top: calc(100% - 9px); height: 26px; pointer-events: none; z-index: 6; overflow: visible; }
  .season-garland svg { display: block; width: 100%; height: 26px; overflow: visible; }
  .season-garland .gw { fill: none; stroke: var(--muted); stroke-opacity: .55; stroke-width: 1.2; }
  .season-garland .gb { animation: sg-twinkle 3.2s ease-in-out infinite; transform-box: fill-box; transform-origin: 50% 0; }
  .season-garland .gb .glow { opacity: .55; }
  @keyframes sg-twinkle { 0%, 100% { opacity: 1; } 50% { opacity: .45; } }
  @media (prefers-reduced-motion: reduce) { .season-garland .gb { animation: none; } }
  @media (max-width: 760px) { .season-garland { top: calc(100% - 7px); } }
  `;
  const style = document.createElement("style");
  style.textContent = css;
  document.head.appendChild(style);

  // ---------- гирлянда ----------
  const BULBS = ["#ff5a5f", "#ffcf5c", "#7affb4", "#6db8ff"];
  function garland(width) {
    const step = 64, n = Math.max(2, Math.ceil(width / step)), sag = 7;
    let d = "M0 2", bulbs = "";
    for (let i = 0; i < n; i++) {
      const x0 = i * step, x1 = x0 + step;
      d += ` Q ${x0 + step / 2} ${2 + sag * 2} ${x1} 2`;
      const bx = x0 + step / 2, by = 2 + sag;                       // лампочка в нижней точке провиса
      const c = BULBS[i % BULBS.length], delay = ((i * 0.37) % 3.2).toFixed(2);
      bulbs += `<g class="gb" style="animation-delay:-${delay}s">
        <circle class="glow" cx="${bx}" cy="${by + 8}" r="7" fill="${c}" opacity=".35" filter="url(#sgBlur)"/>
        <rect x="${bx - 2}" y="${by}" width="4" height="3" rx="1" fill="#6b7a80"/>
        <ellipse cx="${bx}" cy="${by + 8}" rx="3.6" ry="5.2" fill="${c}"/>
        <ellipse cx="${bx - 1.1}" cy="${by + 6}" rx="1" ry="1.8" fill="#fff" opacity=".7"/></g>`;
    }
    return `<svg viewBox="0 0 ${width} 26" preserveAspectRatio="none" aria-hidden="true">
      <defs><filter id="sgBlur" x="-1" y="-1" width="3" height="3"><feGaussianBlur stdDeviation="2.4"/></filter></defs>
      <path class="gw" d="${d}"/>${bulbs}</svg>`;
  }
  let gEl = null;
  function drawGarland() {
    const top = document.querySelector(".top");
    if (!top) return;
    if (!gEl) { gEl = document.createElement("div"); gEl.className = "season-garland"; top.appendChild(gEl); }
    gEl.innerHTML = garland(Math.round(top.clientWidth));
  }

  // ---------- снег ----------
  const canvas = document.createElement("canvas");
  canvas.className = "season-snow";
  canvas.setAttribute("aria-hidden", "true");
  const ctx = canvas.getContext("2d");
  let flakes = [], raf = 0, w = 0, h = 0, last = 0;

  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    w = innerWidth; h = innerHeight;
    canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const count = Math.round(Math.min(110, Math.max(30, (w * h) / 16000)));
    flakes = Array.from({ length: count }, () => newFlake(true));
    if (gEl || root.classList.contains("season")) drawGarland();
    if (still.matches) paint();
  }
  function newFlake(anywhere) {
    const r = 0.7 + Math.random() ** 2 * 2.4;                      // мелких больше, крупных мало
    return { x: Math.random() * w, y: anywhere ? Math.random() * h : -6, r,
             v: 12 + r * 14 + Math.random() * 8,                    // пикселей в секунду, крупные падают быстрее
             a: 0.35 + Math.random() * 0.5, ph: Math.random() * Math.PI * 2, sw: 8 + Math.random() * 18 };
  }
  function color() { return root.dataset.theme === "light" ? "168, 196, 218" : "232, 246, 240"; }
  function paint() {
    ctx.clearRect(0, 0, w, h);
    const c = color();
    for (const f of flakes) {
      const x = f.x + Math.sin(f.ph) * f.sw * 0.3;
      if (f.r > 1.8) {                                              // крупные хлопья мягкие по краю
        const g = ctx.createRadialGradient(x, f.y, 0, x, f.y, f.r * 1.8);
        g.addColorStop(0, `rgba(${c}, ${f.a})`); g.addColorStop(.55, `rgba(${c}, ${f.a * .7})`); g.addColorStop(1, `rgba(${c}, 0)`);
        ctx.fillStyle = g;
        ctx.beginPath(); ctx.arc(x, f.y, f.r * 1.8, 0, Math.PI * 2); ctx.fill();
      } else {
        ctx.fillStyle = `rgba(${c}, ${f.a})`;
        ctx.beginPath(); ctx.arc(x, f.y, f.r, 0, Math.PI * 2); ctx.fill();
      }
    }
  }
  function tick(t) {
    const dt = Math.min(0.05, (t - (last || t)) / 1000); last = t;
    for (let i = 0; i < flakes.length; i++) {
      const f = flakes[i];
      f.y += f.v * dt; f.ph += dt * (0.6 + f.r * 0.15); f.x += Math.sin(f.ph) * 0.15;
      if (f.y > h + 6) flakes[i] = newFlake(false);
    }
    paint();
    raf = requestAnimationFrame(tick);
  }
  function start() {
    if (!canvas.isConnected) document.body.prepend(canvas);
    resize();
    stop();
    if (!still.matches && !document.hidden) { last = 0; raf = requestAnimationFrame(tick); }
  }
  function stop() { cancelAnimationFrame(raf); raf = 0; }

  // ---------- включение ----------
  function apply(on) {
    root.classList.toggle("season", on);
    if (on) { start(); drawGarland(); }
    else { stop(); ctx.clearRect(0, 0, w, h); }
  }
  function set(on) {
    try { localStorage.setItem(KEY, on ? "1" : "0"); } catch (_) {}
    apply(on);
  }

  document.addEventListener("visibilitychange", () => { if (!root.classList.contains("season")) return; document.hidden ? stop() : start(); });
  let rt; addEventListener("resize", () => { clearTimeout(rt); rt = setTimeout(() => { if (root.classList.contains("season")) start(); }, 150); });
  still.addEventListener("change", () => { if (root.classList.contains("season")) start(); });
  new MutationObserver(() => { if (still.matches && root.classList.contains("season")) paint(); })
    .observe(root, { attributes: true, attributeFilter: ["data-theme"] });

  const boot = () => apply(isOn());
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot); else boot();

  window.Season = { isOn, set, inSeason };
})();
