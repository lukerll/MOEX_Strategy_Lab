/* Сезонные праздники: снег за интерфейсом и гирлянда под верхней панелью.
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
  const light = () => root.dataset.theme === "light";

  const css = `
  .season-snow { position: fixed; inset: 0; width: 100%; height: 100%; pointer-events: none; z-index: 0; }
  html.season .top, html.season .shell { position: relative; z-index: 1; }
  html.season .top { z-index: 2; }
  html:not(.season) .season-snow, html:not(.season) .season-garland { display: none; }

  /* гирлянда в духе американских C9: витой тёмно-зелёный провод, крупные стеклянные лампы на зелёных цоколях.
     Шапка страницы продолжается до провода, поэтому её нижний край идёт фестонами, как навес. */
  html.season .top { border-bottom-color: transparent; }
  html.season .side-btn.primary { margin-top: 8px; }   /* лампы не задевают кнопку «Новый анализ» */
  /* лента чата начинается ниже ламп, а прокрученный текст растворяется до гирлянды, а не режется фестонами */
  html.season .feed { padding-top: 40px;
    -webkit-mask-image: linear-gradient(to bottom, transparent 0, transparent 16px, #000 44px);
            mask-image: linear-gradient(to bottom, transparent 0, transparent 16px, #000 44px); }
  .season-garland { position: absolute; left: 0; right: 0; top: calc(100% - 6px); height: 24px; pointer-events: none; z-index: 6; }
  .season-garland svg { display: block; width: 100%; height: 24px; overflow: visible; }
  .season-garland .awn { fill: var(--bg); }
  .season-garland .awn-sh { fill: none; stroke: #000; stroke-opacity: .1; stroke-width: 3; filter: blur(2px); }
  html[data-theme="dark"] .season-garland .awn-sh, html:not([data-theme]) .season-garland .awn-sh { stroke-opacity: .5; }
  .season-garland .w0 { fill: none; stroke: #0f2418; stroke-width: 1.9; stroke-linecap: round; }
  .season-garland .w1, .season-garland .w2 { fill: none; stroke: #2f5a3c; stroke-width: 1.1; stroke-dasharray: 2.6 2.6; stroke-linecap: round; }
  .season-garland .w2 { stroke: #1f4029; stroke-dashoffset: 2.6; }
  .season-garland .halo { mix-blend-mode: screen; animation: g-breathe var(--t, 3.4s) ease-in-out infinite; animation-delay: var(--d, 0s); }
  html[data-theme="light"] .season-garland .halo { mix-blend-mode: normal; opacity: .45; animation-name: g-breathe-l; }
  .season-garland .bulb { animation: g-bulb var(--t, 3.4s) ease-in-out infinite; animation-delay: var(--d, 0s); }
  /* гирлянду можно выключить кликом: ловят клик только лампы и провод, шапка под ними остаётся рабочей */
  .season-garland .hit { fill: none; stroke: transparent; stroke-width: 12; pointer-events: stroke; cursor: pointer; }
  .season-garland .lamp { pointer-events: auto; cursor: pointer; }
  /* выключенная лампа: поверх цветной проявляется серое стекло. Без CSS-фильтров, их Safari не применяет к частям SVG */
  .season-garland .halo, .season-garland .dark { transition: opacity .35s ease; transition-delay: var(--w, 0ms); }
  .season-garland .dark { opacity: 0; }
  .season-garland.off .dark { opacity: 1; }
  html[data-theme="dark"] .season-garland .dark, html:not([data-theme]) .season-garland .dark { fill: url(#goffd); }
  .season-garland.off .halo { opacity: 0 !important; animation: none; }
  @keyframes g-breathe { 0%, 100% { opacity: .85; } 50% { opacity: .35; } }
  @keyframes g-breathe-l { 0%, 100% { opacity: .45; } 50% { opacity: .18; } }
  @keyframes g-bulb { 0%, 100% { filter: none; } 50% { filter: brightness(.86) saturate(.9); } }

  /* логотип-олень: рога над куполом и красный нос, как у Рудольфа; бычий рынок, только северный */
  .brand .logo .lg-xmas { display: none; }
  html.season .brand .logo .lg-xmas { display: inline; }
  .lg-xmas .ant { fill: none; stroke: url(#lgAnt); stroke-width: 3.2; stroke-linecap: round; stroke-linejoin: round; }
  .lg-xmas .nose-glow { animation: lg-nose 2.6s ease-in-out infinite; transform-box: fill-box; transform-origin: center; }
  @keyframes lg-nose { 0%, 100% { opacity: .9; transform: scale(1); } 50% { opacity: .45; transform: scale(.8); } }
  @media (prefers-reduced-motion: reduce) { .lg-xmas .nose-glow { animation: none; } }
  html.season .brand .logo { margin-top: 6px; }
  @media (prefers-reduced-motion: reduce) { .season-garland .halo, .season-garland .bulb { animation: none; } }
  `;
  const style = document.createElement("style");
  style.textContent = css;
  document.head.appendChild(style);

  // ---------- гирлянда ----------
  // классические цвета американской гирлянды: красный, зелёный, синий, оранжевый, жёлтый
  const BULBS = [["#ff5a4e", "#d4141f", "#6e0710"], ["#5cf08a", "#16a54a", "#05451c"], ["#6fb2ff", "#1f63e0", "#0a2a73"],
                 ["#ffb259", "#f06a0a", "#7a2c02"], ["#ffe27a", "#f0b40c", "#7a5502"]];
  function garland(width) {
    const step = 72, n = Math.max(2, Math.ceil(width / step)), sag = 5, y0 = 1;
    let wire = `M0 ${y0}`, awn = `M0 -2 L0 ${y0}`, defs = "", bulbs = "";
    BULBS.forEach(([l, c, d], i) => {
      // стекло: светится изнутри у цоколя, к кончику темнеет, по краю тонкий тёмный кант
      defs += `<radialGradient id="gb${i}" cx="45%" cy="28%" r="80%"><stop offset="0" stop-color="#fff" stop-opacity=".95"/>
        <stop offset=".2" stop-color="${l}"/><stop offset=".62" stop-color="${c}"/><stop offset="1" stop-color="${d}"/></radialGradient>
        <radialGradient id="gh${i}"><stop offset="0" stop-color="${l}" stop-opacity=".75"/><stop offset=".45" stop-color="${c}" stop-opacity=".25"/><stop offset="1" stop-color="${c}" stop-opacity="0"/></radialGradient>`;
    });
    defs += `<radialGradient id="goff" cx="42%" cy="30%" r="80%"><stop offset="0" stop-color="#eef1f0"/><stop offset=".3" stop-color="#b9c1be"/>
      <stop offset=".7" stop-color="#7d8784"/><stop offset="1" stop-color="#4a5250"/></radialGradient>
      <radialGradient id="goffd" cx="42%" cy="30%" r="80%"><stop offset="0" stop-color="#c3cbc8"/><stop offset=".3" stop-color="#7f8986"/>
      <stop offset=".7" stop-color="#4f5856"/><stop offset="1" stop-color="#2c3331"/></radialGradient>`;
    defs += `<linearGradient id="gs" x1="0" x2="1"><stop offset="0" stop-color="#173a24"/><stop offset=".45" stop-color="#3f7a52"/><stop offset="1" stop-color="#12301d"/></linearGradient>`;
    for (let i = 0; i < n; i++) {
      const x0 = i * step, x1 = x0 + step, mx = x0 + step / 2;
      // плавная волна без изломов: у верхних и нижних точек касательная горизонтальная, стыков не видно
      const seg = ` C ${x0 + step * .22} ${y0}, ${mx - step * .26} ${y0 + sag}, ${mx} ${y0 + sag} C ${mx + step * .26} ${y0 + sag}, ${x1 - step * .22} ${y0}, ${x1} ${y0}`;
      wire += seg; awn += seg;
      const k = i % BULBS.length, by = y0 + sag, tilt = (i % 2 ? 1 : -1) * (5 + (i * 7) % 7);
      const t = (2.8 + ((i * 1.37) % 1.9)).toFixed(2), dl = ((i * 0.83) % 3).toFixed(2);
      bulbs += `<g class="lamp" data-i="${i}" transform="translate(${mx} ${by - .5}) rotate(${tilt})" style="--t:${t}s;--d:-${dl}s">
        <circle class="halo" cx="0" cy="9" r="13" fill="url(#gh${k})"/>
        <path class="bulb" d="M-3.1 3.4 C -4.3 5.6, -3.6 10.2, 0 14.2 C 3.6 10.2, 4.3 5.6, 3.1 3.4 Z" fill="url(#gb${k})"/>
        <path class="dark" d="M-3.1 3.4 C -4.3 5.6, -3.6 10.2, 0 14.2 C 3.6 10.2, 4.3 5.6, 3.1 3.4 Z" fill="url(#goff)"/>
        <path d="M-1.6 5 C -2.2 7.4, -1.6 10, 0 12.2" fill="none" stroke="#fff" stroke-opacity=".55" stroke-width=".7" stroke-linecap="round"/>
        <path d="M1.4 5.6 C 1.9 7.6, 1.5 9.6, .5 11.2" fill="none" stroke="#000" stroke-opacity=".18" stroke-width=".6" stroke-linecap="round"/>
        <rect x="-2.7" y="-.4" width="5.4" height="4.4" rx="1.1" fill="url(#gs)"/>
        <path d="M-2.7 1.1 H2.7 M-2.7 2.5 H2.7" stroke="#0b2014" stroke-opacity=".6" stroke-width=".45"/>
        <rect x="-2.2" y="-.1" width="1.2" height="3.8" rx=".5" fill="#fff" opacity=".18"/></g>`;
    }
    awn += ` L${n * step} -2 Z`;
    return `<svg viewBox="0 0 ${width} 24" preserveAspectRatio="none" aria-hidden="true"><defs>${defs}</defs>
      <path class="awn-sh" d="${wire}"/><path class="awn" d="${awn}"/>
      <path class="hit" d="${wire}"/><path class="w0" d="${wire}"/><path class="w1" d="${wire}"/><path class="w2" d="${wire}" transform="translate(0 .35)"/>${bulbs}</svg>`;
  }
  let gEl = null;
  const LIGHTS = "msa_garland";
  const lightsOn = () => { try { return localStorage.getItem(LIGHTS) !== "0"; } catch (_) { return true; } };
  // лампы гаснут и зажигаются волной от места клика, как у настоящей гирлянды
  function switchLights(fromX) {
    const on = gEl.classList.contains("off");
    gEl.querySelectorAll(".lamp").forEach((l) => {
      const x = l.getBoundingClientRect().left;
      l.style.setProperty("--w", `${Math.round(Math.abs(x - fromX) * 0.9)}ms`);
    });
    gEl.classList.toggle("off", !on);
    gEl.title = on ? "Выключить гирлянду" : "Включить гирлянду";
    try { localStorage.setItem(LIGHTS, on ? "1" : "0"); } catch (_) {}
  }
  function drawGarland() {
    const top = document.querySelector(".top");
    if (!top) return;
    if (!gEl) {
      gEl = document.createElement("div"); gEl.className = "season-garland"; top.appendChild(gEl);
      gEl.classList.toggle("off", !lightsOn());
      gEl.title = lightsOn() ? "Выключить гирлянду" : "Включить гирлянду";
      gEl.addEventListener("click", (e) => { if (e.target.closest(".lamp, .hit")) switchLights(e.clientX); });
    }
    gEl.innerHTML = garland(Math.round(top.clientWidth));
  }

  // ---------- снег ----------
  // Хлопья заранее рисуются в маленькие картинки: мягкие диски трёх размеров и снежинки-кристаллы.
  // Три слоя глубины: дальний мелкий и медленный, средний с кристаллами, ближний крупный и размытый.
  const canvas = document.createElement("canvas");
  canvas.className = "season-snow";
  canvas.setAttribute("aria-hidden", "true");
  const ctx = canvas.getContext("2d");
  let flakes = [], sprites = null, raf = 0, w = 0, h = 0, last = 0, clock = 0, spriteTheme = "";

  function disc(r, blur, isLight) {
    const s = Math.ceil((r + blur) * 2 + 4), c = document.createElement("canvas");
    c.width = c.height = s;
    const g = c.getContext("2d"), m = s / 2;
    const grad = g.createRadialGradient(m, m, 0, m, m, r + blur);
    const core = isLight ? "196,216,230" : "240,250,246";             // на светлой теме снег голубовато-серый, иначе его не видно
    grad.addColorStop(0, `rgba(${core},1)`);
    grad.addColorStop(Math.max(.05, r / (r + blur) * .7), `rgba(${core},.92)`);
    grad.addColorStop(1, `rgba(${core},0)`);
    if (isLight) { g.shadowColor = "rgba(90,125,155,.35)"; g.shadowBlur = 1.5; }
    g.fillStyle = grad; g.beginPath(); g.arc(m, m, r + blur, 0, Math.PI * 2); g.fill();
    return c;
  }
  function crystal(size, isLight) {
    const s = Math.ceil(size * 2 + 6), c = document.createElement("canvas");
    c.width = c.height = s;
    const g = c.getContext("2d"), m = s / 2;
    g.translate(m, m);
    g.strokeStyle = isLight ? "rgba(150,185,212,.95)" : "rgba(236,250,244,.95)";
    g.lineWidth = Math.max(.7, size / 9); g.lineCap = "round";
    if (isLight) { g.shadowColor = "rgba(255,255,255,.9)"; g.shadowBlur = 1.5; }
    else { g.shadowColor = "rgba(122,255,180,.35)"; g.shadowBlur = 3; }
    for (let i = 0; i < 6; i++) {
      g.save(); g.rotate(i * Math.PI / 3);
      g.beginPath(); g.moveTo(0, 0); g.lineTo(0, -size);
      const b = size * .55, l = size * .28;
      g.moveTo(0, -b); g.lineTo(-l, -b - l); g.moveTo(0, -b); g.lineTo(l, -b - l);
      g.moveTo(0, -size * .25); g.lineTo(-l * .6, -size * .25 - l * .6); g.moveTo(0, -size * .25); g.lineTo(l * .6, -size * .25 - l * .6);
      g.stroke(); g.restore();
    }
    return c;
  }
  function makeSprites() {
    const L = light();
    spriteTheme = L ? "light" : "dark";
    sprites = {
      far: [disc(.7, .6, L), disc(1, .8, L)],
      mid: [disc(1.4, 1, L), disc(1.8, 1.2, L)],
      cry: [crystal(4.5, L), crystal(6, L), crystal(7.5, L)],
      near: [disc(3.5, 5, L), disc(5, 7, L)],
    };
  }

  const LAYERS = {
    far: { share: .55, speed: [9, 15], alpha: [.35, .6], sway: [6, 12] },
    mid: { share: .33, speed: [17, 28], alpha: [.55, .9], sway: [10, 22] },
    near: { share: .12, speed: [34, 50], alpha: [.12, .26], sway: [16, 30] },
  };
  const rnd = (a, b) => a + Math.random() * (b - a);
  function newFlake(layer, anywhere) {
    const L = LAYERS[layer];
    const isCrystal = layer === "mid" && Math.random() < .28;
    const pool = isCrystal ? sprites.cry : sprites[layer];
    return { layer, img: pool[(Math.random() * pool.length) | 0], cry: isCrystal,
             x: Math.random() * w, y: anywhere ? Math.random() * h : -20,
             v: rnd(...L.speed), a: rnd(...L.alpha), sw: rnd(...L.sway),
             ph: Math.random() * Math.PI * 2, rot: Math.random() * Math.PI, spin: rnd(-.6, .6) };
  }
  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    w = innerWidth; h = innerHeight;
    canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    makeSprites();
    const total = Math.round(Math.min(140, Math.max(40, (w * h) / 11000)));
    flakes = [];
    for (const [k, L] of Object.entries(LAYERS)) for (let i = 0; i < Math.round(total * L.share); i++) flakes.push(newFlake(k, true));
    flakes.sort((a, b) => (a.layer === "far" ? 0 : a.layer === "mid" ? 1 : 2) - (b.layer === "far" ? 0 : b.layer === "mid" ? 1 : 2));
    if (root.classList.contains("season")) drawGarland();
    if (still.matches) paint();
  }
  function paint() {
    if ((light() ? "light" : "dark") !== spriteTheme) { makeSprites(); flakes.forEach((f) => { const p = f.cry ? sprites.cry : sprites[f.layer]; f.img = p[(Math.random() * p.length) | 0]; }); }
    ctx.clearRect(0, 0, w, h);
    const wind = Math.sin(clock * .11) * .6 + Math.sin(clock * .047 + 1.3) * .4;     // медленные порывы ветра
    for (const f of flakes) {
      const x = f.x + Math.sin(f.ph) * f.sw * .5 + wind * f.sw * .6;
      const fade = Math.min(1, (f.y + 20) / 80);                                    // появляются плавно сверху
      ctx.globalAlpha = f.a * fade;
      const s = f.img.width;
      if (f.cry) {
        ctx.save(); ctx.translate(x, f.y); ctx.rotate(f.rot); ctx.drawImage(f.img, -s / 2, -s / 2); ctx.restore();
      } else ctx.drawImage(f.img, x - s / 2, f.y - s / 2);
    }
    ctx.globalAlpha = 1;
  }
  function tick(t) {
    const dt = Math.min(.05, (t - (last || t)) / 1000); last = t; clock += dt;
    for (let i = 0; i < flakes.length; i++) {
      const f = flakes[i];
      f.y += f.v * dt; f.ph += dt * (.5 + f.v / 60); f.rot += f.spin * dt;
      if (f.y > h + 20) flakes[i] = newFlake(f.layer, false);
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


  // ---------- логотип ----------
  // рога растут из купола (верх купола около y 10 в координатах знака), нос сидит между свечами
  const ANTLER = `M24 13 C 22 7, 18 3, 12 -2 M21.3 7.6 C 23.4 4.6, 24.6 1.6, 24.2 -2.4 M16.8 2.6 C 15.9 -.4, 16.2 -3.2, 17.6 -6 M22.6 10.4 C 19.8 9.4, 17.2 8.8, 14.4 9.2`;
  function decorateLogo() {
    const svg = document.querySelector(".brand .logo");
    if (!svg || svg.querySelector(".lg-xmas")) return;
    const ns = "http://www.w3.org/2000/svg";
    const back = document.createElementNS(ns, "g"), front = document.createElementNS(ns, "g");
    back.setAttribute("class", "lg-xmas"); front.setAttribute("class", "lg-xmas");
    back.innerHTML = `<defs><linearGradient id="lgAnt" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="#6b4022"/><stop offset=".55" stop-color="#9c6a3e"/><stop offset="1" stop-color="#c99a69"/></linearGradient>
        <radialGradient id="lgNose" cx="35%" cy="30%" r="75%"><stop offset="0" stop-color="#ffd0cc"/><stop offset=".25" stop-color="#ff4a4a"/><stop offset=".75" stop-color="#c8101c"/><stop offset="1" stop-color="#6e0610"/></radialGradient>
        <radialGradient id="lgNoseG"><stop offset="0" stop-color="#ff3b3b" stop-opacity=".8"/><stop offset="1" stop-color="#ff3b3b" stop-opacity="0"/></radialGradient></defs>
      <path class="ant" d="${ANTLER}"/><path class="ant" d="${ANTLER}" transform="translate(64 0) scale(-1 1)"/>`;
    front.innerHTML = `<circle class="nose-glow" cx="32" cy="40" r="8" fill="url(#lgNoseG)"/>
      <circle cx="32" cy="40" r="3.6" fill="url(#lgNose)"/><circle cx="30.9" cy="38.8" r="1" fill="#fff" opacity=".85"/>`;
    svg.prepend(back); svg.appendChild(front);
  }

  // ---------- включение ----------
  function apply(on) {
    root.classList.toggle("season", on);
    if (on) { start(); drawGarland(); decorateLogo(); }
    else { stop(); ctx.clearRect(0, 0, w, h); }
  }
  function set(on) {
    try { localStorage.setItem(KEY, on ? "1" : "0"); } catch (_) {}
    apply(on);
  }

  document.addEventListener("visibilitychange", () => { if (!root.classList.contains("season")) return; document.hidden ? stop() : start(); });
  let rt; addEventListener("resize", () => { clearTimeout(rt); rt = setTimeout(() => { if (root.classList.contains("season")) start(); }, 150); });
  still.addEventListener("change", () => { if (root.classList.contains("season")) start(); });
  new MutationObserver(() => { if (root.classList.contains("season") && still.matches) paint(); })
    .observe(root, { attributes: true, attributeFilter: ["data-theme"] });

  const boot = () => apply(isOn());
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot); else boot();

  window.Season = { isOn, set, inSeason };
})();
