/* Пружинная физика интерфейса и пять живых элементов на ней:
   поле ввода, «думает» у Signal, большие цифры отчёта, кнопка отправки и переключатели в настройках.
   Жёсткость и затухание пружин заданы парами «жёсткость затухание» в CSS-переменных ниже,
   один цикл requestAnimationFrame двигает все пружины сразу.
   При системной настройке «уменьшить движение» пружины не раскачиваются: затухание становится критическим. */
(() => {
  "use strict";
  const root = document.documentElement;
  const still = matchMedia("(prefers-reduced-motion: reduce)");
  const fine = matchMedia("(hover: hover) and (pointer: fine)");

  const css = `
  :root {
    --spring-follow: 900 50; --spring-settle: 280 22; --spring-soft: 260 24; --spring-lead: 620 36;
    --spring-trail: 190 19; --spring-pop: 520 16; --spring-fade: 420 32;
    --input-caret: 700 32; --input-morph: 300 20;
    --goo-out: 230 15; --goo-in: 520 34; --goo-stagger: 45; --goo-blur: 10;
    --tile-pull: 12; --tile-open: 300 24;
  }

  /* поле ввода: мятное кольцо фокуса вырастает на пружине, при отправке поле коротко сжимается */
  .input-row.sp { transform: translateY(calc(var(--lift, 0) * -1px)) scale(var(--sq, 1));
    box-shadow: 0 0 0 calc(var(--ring, 0) * 3px) color-mix(in srgb, var(--accent) calc(var(--ring, 0) * 16%), transparent),
                0 calc(var(--ring, 0) * 8px) calc(var(--ring, 0) * 24px) -12px color-mix(in srgb, var(--accent) 45%, transparent); }

  /* «думает»: три капли сливаются и расходятся, как ртуть */
  .goo { display: inline-block; width: 30px; height: 12px; vertical-align: -2px; margin-right: 6px; filter: url(#sp-goo); }
  .goo i { position: absolute; left: 0; top: 0; width: 7px; height: 7px; margin: 2.5px 0 0 11.5px; border-radius: 50%; background: var(--accent);
    transform: translateX(calc(var(--x, 0) * 1px)) scale(var(--s, 1)); }
  .goo { position: relative; }
  .msg.agent:not(.thinking) .goo { visibility: hidden; }

  /* большие цифры отчёта: выезжают по очереди, под курсором приподнимаются и чуть наклоняются */
  .hk.sp { transform: perspective(700px) translateY(calc(var(--y, 0) * 1px)) rotateX(calc(var(--rx, 0) * 1deg)) rotateY(calc(var(--ry, 0) * 1deg)) scale(var(--sc, 1));
    opacity: var(--o, 1); will-change: transform;
    box-shadow: 0 calc(var(--h, 0) * 14px) calc(var(--h, 0) * 30px) -16px color-mix(in srgb, var(--accent) 40%, transparent);
    border-color: color-mix(in srgb, var(--accent) calc(var(--h, 0) * 35%), var(--line)); }

  /* кнопка отправки тянется к курсору, как магнит */
  .send.sp { transform: translate(calc(var(--mx, 0) * 1px), calc(var(--my, 0) * 1px)) scale(var(--ms, 1)); }
  .send.sp svg { transform: translate(calc(var(--mx, 0) * .35px), calc(var(--my, 0) * .35px)); }

  /* переключатель: шарик едет на пружине и вытягивается в движении */
  .switch.sp::after { transition: background .2s !important; transform-origin: center;
    transform: translateX(calc(var(--kx, 0) * 1px)) scaleX(var(--kw, 1)) scaleY(calc(2 - var(--kw, 1))) !important; }
  `;
  const style = document.createElement("style");
  style.textContent = css;
  document.head.appendChild(style);

  // фильтр для капель: размытие склеивает их, резкая альфа возвращает чёткий край
  const defs = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  defs.setAttribute("width", "0"); defs.setAttribute("height", "0"); defs.setAttribute("aria-hidden", "true");
  // общее правило svg в app.css задаёт размер 18px, поэтому прячем жёстко, иначе страница получает лишние 18px и уезжает вверх
  defs.style.cssText = "position:fixed;left:0;top:0;width:0;height:0;overflow:hidden;pointer-events:none";
  defs.innerHTML = `<filter id="sp-goo"><feGaussianBlur in="SourceGraphic" stdDeviation="2.4" result="b"/>
    <feColorMatrix in="b" values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 18 -7"/></filter>`;
  const addDefs = () => document.body.appendChild(defs);

  // ---------- движок ----------
  const pair = (name) => {
    const [k, c] = getComputedStyle(root).getPropertyValue(name).trim().split(/\s+/).map(Number);
    return { k: k || 300, c: c || 24 };
  };
  const num = (name, d) => parseFloat(getComputedStyle(root).getPropertyValue(name)) || d;
  // пружина: значение, скорость, цель, жёсткость и затухание
  const S = (x = 0, token = "--spring-settle") => { const s = { x, v: 0, t: x }; tune(s, token); return s; };
  function tune(s, token) {
    const p = pair(token);
    s.token = token; s.k = p.k; s.c = still.matches ? 2 * Math.sqrt(p.k) : p.c;
    return s;
  }
  const step = (s, dt) => { const a = -s.k * (s.x - s.t) - s.c * s.v; s.v += a * dt; s.x += s.v * dt; };
  const resting = (s) => Math.abs(s.v) < 0.01 && Math.abs(s.x - s.t) < 0.005;

  const items = new Set();      // { springs: [...], render() }
  let raf = 0, last = 0;
  function loop(t) {
    const dt = Math.min(1 / 30, (t - (last || t)) / 1000); last = t;
    const sub = dt / 4;
    for (const it of items) {
      if (!it.el.isConnected) { items.delete(it); continue; }
      if (it.tick) it.tick(dt);
      for (let i = 0; i < 4; i++) for (const s of it.springs) step(s, sub);
      it.render();
      if (!it.keep && it.springs.every(resting)) { it.springs.forEach((s) => { s.x = s.t; s.v = 0; }); it.render(); items.delete(it); }
    }
    raf = items.size ? requestAnimationFrame(loop) : 0;
    if (!raf) last = 0;
  }
  const wake = (it) => { items.add(it); if (!raf) raf = requestAnimationFrame(loop); };
  const set = (el, k, v) => el.style.setProperty(k, v.toFixed(3));

  // ---------- 1. поле ввода ----------
  function promptBox(row) {
    if (!row || row._sp) return;
    row.classList.add("sp");
    const ring = S(0, "--input-morph"), lift = S(0, "--input-morph"), sq = S(1, "--input-caret");
    const it = row._sp = { el: row, springs: [ring, lift, sq], render() {
      set(row, "--ring", Math.max(0, ring.x)); set(row, "--lift", lift.x); set(row, "--sq", sq.x); } };
    row.addEventListener("focusin", () => { ring.t = 1; lift.t = 1; wake(it); });
    row.addEventListener("focusout", () => { if (!row.contains(document.activeElement)) { ring.t = 0; lift.t = 0; wake(it); } });
    row.addEventListener("submit", () => { sq.x = 0.975; sq.v = -0.6; wake(it); });
  }

  // ---------- 2. «думает» ----------
  // капли по очереди выходят из центра и возвращаются: выход мягкий (--goo-out), возврат быстрый (--goo-in)
  function gooThinking(box) {
    if (box._goo) return;
    box.classList.add("goo");
    box.innerHTML = "<i></i><i></i><i></i>";
    const dots = [...box.children], xs = dots.map(() => S(0, "--goo-out")), ss = dots.map(() => S(1, "--goo-out"));
    const stagger = num("--goo-stagger", 45) / 1000, POS = [-10, 0, 10];
    let clock = 0;
    const it = box._goo = { el: box, keep: true, springs: [...xs, ...ss],
      tick(dt) {
        if (!box.closest(".msg.agent.thinking")) { it.keep = false; return; }   // ответ пришёл, капли успокаиваются
        clock += dt;
        dots.forEach((_, i) => {
          const local = clock - i * stagger;                       // волна идёт с задержкой между каплями
          if (local < 0) return;
          const out = Math.floor(local / 0.7) % 2 === 0;           // 0.7 с врозь, 0.7 с вместе
          if (xs[i]._out === out) return;
          xs[i]._out = out;
          const tk = out ? "--goo-out" : "--goo-in";
          tune(xs[i], tk); tune(ss[i], tk);
          xs[i].t = out ? POS[i] : 0;
          ss[i].t = out ? (i === 1 ? 1.15 : 0.9) : (i === 1 ? 1.35 : 0.8);   // вместе средняя капля набухает
        });
      },
      render() { dots.forEach((d, i) => { set(d, "--x", xs[i].x); set(d, "--s", Math.max(0.2, ss[i].x)); }); } };
    wake(it);
  }

  // ---------- 3. большие цифры отчёта ----------
  function statCard(card, i) {
    if (card._sp) return;
    card.classList.add("sp");
    const y = S(18, "--spring-settle"), o = S(0, "--spring-fade"), sc = S(0.96, "--spring-settle");
    const h = S(0, "--spring-soft"), rx = S(0, "--spring-soft"), ry = S(0, "--spring-soft");
    const it = card._sp = { el: card, springs: [y, o, sc, h, rx, ry], render() {
      set(card, "--y", y.x - h.x * 3); set(card, "--o", Math.min(1, Math.max(0, o.x))); set(card, "--sc", sc.x);
      set(card, "--h", Math.max(0, h.x)); set(card, "--rx", rx.x); set(card, "--ry", ry.x); } };
    it.render();
    setTimeout(() => { y.t = 0; o.t = 1; sc.t = 1; wake(it); }, 70 * i);       // карточки выезжают друг за другом
    if (!fine.matches) return;
    card.addEventListener("pointermove", (e) => {
      const r = card.getBoundingClientRect(), px = (e.clientX - r.left) / r.width - 0.5, py = (e.clientY - r.top) / r.height - 0.5;
      h.t = 1; ry.t = px * 6; rx.t = -py * 6; wake(it);
    });
    card.addEventListener("pointerleave", () => { h.t = 0; rx.t = 0; ry.t = 0; wake(it); });
  }

  // ---------- 4. кнопка отправки ----------
  function magnetic(btn) {
    if (!btn || btn._sp) return;
    btn.classList.add("sp");
    const mx = S(0, "--spring-lead"), my = S(0, "--spring-lead"), ms = S(1, "--spring-pop");
    const pull = num("--tile-pull", 12), RADIUS = 70;
    const it = btn._sp = { el: btn, springs: [mx, my, ms], render() {
      set(btn, "--mx", mx.x); set(btn, "--my", my.x); set(btn, "--ms", ms.x); } };
    const release = () => { tune(mx, "--spring-pop"); tune(my, "--spring-pop"); mx.t = 0; my.t = 0; wake(it); };
    document.addEventListener("pointermove", (e) => {
      if (!fine.matches || btn.disabled) { if (mx.t || my.t) release(); return; }
      const r = btn.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      const dx = e.clientX - cx, dy = e.clientY - cy, d = Math.hypot(dx, dy);
      if (d > RADIUS) { if (mx.t || my.t) release(); return; }
      const k = 1 - d / RADIUS;                                      // ближе к центру, сильнее тянет
      tune(mx, "--spring-lead"); tune(my, "--spring-lead");
      mx.t = (dx / RADIUS) * pull * (0.4 + k); my.t = (dy / RADIUS) * pull * (0.4 + k); wake(it);
    }, { passive: true });
    btn.addEventListener("pointerdown", () => { ms.t = 0.9; wake(it); });
    const up = () => { ms.t = 1; wake(it); };
    btn.addEventListener("pointerup", up); btn.addEventListener("pointercancel", up); btn.addEventListener("pointerleave", up);
  }

  // ---------- 5. переключатели ----------
  const TRAVEL = 16;
  function toggle(sw) {
    if (sw._sp) return;
    sw.classList.add("sp");
    const on = () => sw.getAttribute("aria-checked") === "true";
    // pop перелетал за край дорожки на 5 px, поэтому шарик едет на lead
    const kx = S(on() ? TRAVEL : 0, "--spring-lead"), kw = S(1, "--spring-follow");
    const it = sw._sp = { el: sw, springs: [kx, kw], render() {
      set(sw, "--kx", kx.x);
      // шарик вытягивается по скорости и сжимается по высоте, объём сохраняется
      kw.t = 1 + Math.min(0.35, Math.abs(kx.v) / 500);
      set(sw, "--kw", kw.x); } };
    it.render();
    new MutationObserver(() => { kx.t = on() ? TRAVEL : 0; wake(it); })
      .observe(sw, { attributes: true, attributeFilter: ["aria-checked"] });
  }

  // ---------- подключение ----------
  function scan(node) {
    if (node.nodeType !== 1) return;
    const q = (sel, fn) => { if (node.matches(sel)) fn(node, 0); node.querySelectorAll(sel).forEach(fn); };
    q(".input-row", promptBox);
    q(".send", magnetic);
    q(".switch", toggle);
    q(".st-goo", gooThinking);
    node.querySelectorAll(".hero").forEach((h) => h.querySelectorAll(".hk").forEach(statCard));
    if (node.matches(".hero")) node.querySelectorAll(".hk").forEach(statCard);
  }
  function boot() {
    addDefs(); scan(document.body);
    new MutationObserver((ms) => ms.forEach((m) => {
      m.addedNodes.forEach(scan);
    })).observe(document.body, { childList: true, subtree: true });
  }
  still.addEventListener("change", () => items.forEach((it) => it.springs.forEach((s) => tune(s, s.token))));
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot); else boot();

  window.Spring = { S, tune, step, wake };
})();
