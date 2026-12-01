/* Signal: маскот агента. Векторный SVG, три состояния: idle, thinking, success.
   Использование:
     const s = Signal.create(document.getElementById("slot"), { size: 200, state: "idle" });
     s.setState("thinking");   // расчёт
     s.setState("success");    // прыжок и вспышка кольца, через 1,8 с сам вернётся в idle
   Уважает prefers-reduced-motion: движения выключаются, смена выражения лица остаётся. */
(function (global) {
  "use strict";

  const CSS = `
  .sg { display: inline-block; line-height: 0; }
  .sg svg { width: 100%; height: 100%; overflow: visible; }
  .sg .sg-float { transform-origin: 100px 110px; animation: sg-bob 4.8s ease-in-out infinite; }
  .sg .sg-eyes { transform-origin: 110px 104px; animation: sg-blink 5.6s ease-in-out infinite; }
  .sg .sg-eye { transition: opacity .35s ease, transform .35s ease; transform-box: fill-box; transform-origin: center; }
  .sg .sg-orbit { animation: sg-orbit var(--sg-orbit, 7s) linear infinite; }
  .sg .sg-ring-glow { transition: opacity .5s ease; opacity: .35; }
  .sg .sg-ball { transform-box: fill-box; transform-origin: center; }
  .sg .sg-ball-glow { opacity: .55; transition: opacity .4s ease; }

  /* выражения лица */
  .sg .e-smile { opacity: 1; }
  .sg .e-oval, .sg .e-joy { opacity: 0; transform: scale(.6); }
  .sg[data-state="thinking"] .e-smile, .sg[data-state="success"] .e-smile { opacity: 0; transform: scale(.6); }
  .sg[data-state="thinking"] .e-oval { opacity: 1; transform: none; }
  .sg[data-state="success"] .e-joy { opacity: 1; transform: none; }

  /* thinking: кольцо быстрее, антенна пульсирует, глаза чуть «смотрят» */
  .sg[data-state="thinking"] { --sg-orbit: 2.6s; }
  .sg[data-state="thinking"] .sg-ball { animation: sg-pulse 1.1s ease-in-out infinite; }
  .sg[data-state="thinking"] .sg-ball-glow { animation: sg-glow 1.1s ease-in-out infinite; }
  .sg[data-state="thinking"] .sg-eyes { animation: sg-look 2.2s ease-in-out infinite; }

  /* success: прыжок и вспышка кольца */
  .sg[data-state="success"] .sg-float { animation: sg-jump 1.1s cubic-bezier(.3,.7,.4,1) 1, sg-bob 4.8s ease-in-out 1.1s infinite; }
  .sg[data-state="success"] .sg-ring-glow { opacity: 1; }
  .sg[data-state="success"] .sg-ball-glow { opacity: 1; }

  /* дыхание, антенна, блик на стекле, слежение за курсором, искры */
  .sg .sg-hat { display: none; } html.season .sg .sg-hat { display: inline; } html.season .sg .sg-ant { display: none; }   /* антенна спрятана под шапкой */
  .sg .sg-ant { transform-origin: 112px 46px; animation: sg-sway 5.2s ease-in-out infinite; }
  .sg .sg-track { transition: transform .35s cubic-bezier(.22,1,.36,1); }
  .sg .sg-sheen { animation: sg-sheen 7s ease-in-out infinite; }
  .sg .sg-sparks .sp { opacity: 0; transform-box: fill-box; transform-origin: center; }
  .sg[data-state="thinking"] .sg-ant { animation: sg-sway 1.3s ease-in-out infinite; }
  .sg[data-state="thinking"] .sg-ring-glow { animation: sg-glow 1.1s ease-in-out infinite; }
  .sg[data-state="thinking"] .sg-float { animation: sg-bob 2.4s ease-in-out infinite; }
  .sg[data-state="success"] .sg-sparks .sp { animation: sg-spark .9s cubic-bezier(.22,1,.36,1) both; }
  .sg[data-state="success"] .sg-sparks .s2 { animation-delay: .12s; } .sg[data-state="success"] .sg-sparks .s3 { animation-delay: .22s; }
  .sg[data-state="success"] .sg-ant { animation: sg-sway .5s ease-in-out 3; }
  .sg:not(.sg-mini)[data-state="idle"]:hover .e-smile { opacity: 0; transform: scale(.6); }
  .sg:not(.sg-mini)[data-state="idle"]:hover .e-joy { opacity: 1; transform: none; }
  .sg:not(.sg-mini)[data-state="idle"]:hover .sg-ring-glow { opacity: .8; }
  .sg:not(.sg-mini) { cursor: default; }
  .sg-mini .sg-sheen, .sg-mini .sg-sparks { display: none; }
  /* реакции: data-face на время заменяет обычное лицо, состояние (idle, thinking, success) не трогает */
  .sg .e-money, .sg .e-love, .sg .e-star, .sg .e-wink, .sg .e-sad, .sg .e-sleep, .sg .e-wow { opacity: 0; transform: scale(.4); }
  .sg[data-face] .e-smile, .sg[data-face] .e-oval, .sg[data-face] .e-joy,
  .sg[data-face]:hover .e-smile, .sg[data-face]:hover .e-joy { opacity: 0 !important; transform: scale(.6) !important; }
  .sg[data-face] .sg-eyes { animation: none; }
  .sg[data-face] .sg-eye { transition: opacity .25s ease, transform .45s cubic-bezier(.34,1.56,.64,1); }
  .sg[data-face="money"] .e-money, .sg[data-face="love"] .e-love, .sg[data-face="star"] .e-star, .sg[data-face="wink"] .e-wink,
  .sg[data-face="sad"] .e-sad, .sg[data-face="sleep"] .e-sleep, .sg[data-face="wow"] .e-wow { opacity: 1; transform: none; }
  .sg .ey { transform-box: fill-box; transform-origin: center; }
  /* доллары выпадают, как барабан игрового автомата, и подпрыгивают */
  .sg[data-face="money"] .e-money .ey { animation: sg-reel .7s cubic-bezier(.3,1.5,.5,1) both, sg-hop .9s ease-in-out .7s infinite; }
  .sg[data-face="money"] .e-money .ey + .ey { animation-delay: .12s, .82s; }
  .sg[data-face="love"] .e-love .ey { animation: sg-beat .8s ease-in-out infinite; }
  .sg[data-face="love"] .e-love .ey + .ey { animation-delay: .1s; }
  .sg[data-face="star"] .e-star .ey { animation: sg-twinkle 1.6s ease-in-out infinite; }
  .sg[data-face="star"] .e-star .ey + .ey { animation-delay: -.8s; }
  .sg .e-sad .tear { transform-box: fill-box; transform-origin: top; opacity: 0; }
  .sg[data-face="sad"] .e-sad .tear { animation: sg-tear 1.8s ease-in .3s infinite; }
  .sg[data-face="wow"] .e-wow { transform: scale(1.08); }
  .sg-fx { pointer-events: none; }
  .sg .sg-fx .fl, .sg .sg-fx .fz { opacity: 0; transform-box: fill-box; transform-origin: center; }
  .sg[data-face="love"] .fx-love .fl { animation: sg-float 1.6s ease-out infinite; }
  .sg[data-face="love"] .fx-love .f2 { animation-delay: .5s; } .sg[data-face="love"] .fx-love .f3 { animation-delay: 1s; }
  .sg[data-face="sleep"] .fx-sleep .fz { animation: sg-zzz 2.7s ease-in-out infinite; }
  .sg[data-face="sleep"] .fx-sleep .z2 { animation-delay: .9s; } .sg[data-face="sleep"] .fx-sleep .z3 { animation-delay: 1.8s; }
  .sg[data-face="sleep"] .sg-float { animation-duration: 7s; }
  .sg-mini .sg-fx { display: none; }
  /* маленькая аватарка в сообщении на время реакции подрастает, иначе лицо в 26 px не разглядеть */
  .sg.sg-mini { transition: transform .5s cubic-bezier(.34,1.56,.64,1); transform-origin: 50% 60%; }
  .sg.sg-mini[data-face] { transform: scale(1.7); }
  @keyframes sg-reel { 0% { transform: translateY(-14px) scaleY(.2); opacity: 0; } 60% { transform: translateY(2px) scaleY(1.1); opacity: 1; } 100% { transform: none; } }
  @keyframes sg-hop { 0%, 100% { transform: none; } 40% { transform: translateY(-2.5px) rotate(-6deg); } 70% { transform: translateY(0) rotate(4deg); } }
  @keyframes sg-beat { 0%, 100% { transform: scale(1); } 15% { transform: scale(1.22); } 30% { transform: scale(.96); } 45% { transform: scale(1.12); } }
  @keyframes sg-twinkle { 0%, 100% { transform: rotate(0) scale(1); } 50% { transform: rotate(36deg) scale(1.15); } }
  @keyframes sg-tear { 0% { opacity: 0; transform: translateY(-3px) scale(.6); } 20% { opacity: 1; transform: none; } 85% { opacity: 1; transform: translateY(10px); } 100% { opacity: 0; transform: translateY(13px); } }
  @keyframes sg-float { 0% { opacity: 0; transform: translateY(6px) scale(.5); } 25% { opacity: 1; transform: translateY(0) scale(1); } 100% { opacity: 0; transform: translateY(-26px) scale(.8) rotate(12deg); } }
  @keyframes sg-zzz { 0% { opacity: 0; transform: translate(-6px, 8px) scale(.6); } 30% { opacity: .9; } 100% { opacity: 0; transform: translate(10px, -16px) scale(1.1); } }

  /* сам по себе: раз в несколько секунд наклоняет голову, подпрыгивает, оглядывается или покачивается */
  .sg .sg-act { transform-box: view-box; transform-origin: 110px 150px; }
  .sg[data-act="tilt"] .sg-act { animation: sg-tilt 1.6s cubic-bezier(.45,0,.3,1); }
  .sg[data-act="hop"] .sg-act { animation: sg-hop2 .95s cubic-bezier(.3,.7,.4,1); }
  .sg[data-act="hop"] .sg-hat-sway { animation: sg-hatjump .95s cubic-bezier(.3,.7,.4,1); }
  .sg[data-act="hop"] .sg-pom, .sg[data-act="wiggle"] .sg-pom { animation: sg-pomjump 1.2s cubic-bezier(.3,.7,.4,1); }
  .sg[data-act="wiggle"] .sg-act { animation: sg-wiggle 1s ease-in-out; }
  .sg[data-act="look"] .sg-eyes { animation: sg-look2 1.9s ease-in-out; }
  .sg[data-act="look"] .sg-act { animation: sg-lookhead 1.9s ease-in-out; }
  @keyframes sg-tilt { 0%, 100% { transform: none; } 30%, 70% { transform: rotate(-8deg); } }
  @keyframes sg-hop2 { 0% { transform: none; } 22% { transform: translateY(2px) scale(1.04, .95); } 48% { transform: translateY(-12px) scale(.97, 1.04); }
    72% { transform: translateY(1px) scale(1.05, .94); } 86% { transform: translateY(-2px); } 100% { transform: none; } }
  @keyframes sg-wiggle { 0%, 100% { transform: none; } 20% { transform: rotate(5deg); } 40% { transform: rotate(-4deg); } 60% { transform: rotate(3deg); } 80% { transform: rotate(-1.5deg); } }
  @keyframes sg-look2 { 0%, 100% { transform: none; } 20%, 42% { transform: translateX(-6px); } 58%, 80% { transform: translateX(6px); } }
  @keyframes sg-lookhead { 0%, 100% { transform: none; } 20%, 42% { transform: rotate(-3deg); } 58%, 80% { transform: rotate(3deg); } }

  /* у крупного Signal штрих заменён спутником с хвостом, его двигает JS */
  .sg.sg-live .sg-orbit { display: none; }
  /* шапка отстаёт от головы на долю секунды, помпон раскачивается ещё позже: так ткань ощущается мягкой */
  .sg .sg-hat-sway { transform-box: view-box; transform-origin: 108px 66px; animation: sg-hat 4.8s ease-in-out infinite; }
  .sg .sg-pom { transform-box: view-box; transform-origin: 47px 43px; animation: sg-pom 4.8s ease-in-out -.7s infinite; }
  .sg[data-state="thinking"] .sg-hat-sway { animation-duration: 2.4s; }
  .sg[data-state="thinking"] .sg-pom { animation-duration: 1.2s; }
  .sg[data-state="success"] .sg-hat-sway { animation: sg-hatjump 1.1s cubic-bezier(.3,.7,.4,1) 1, sg-hat 4.8s ease-in-out 1.1s infinite; }
  .sg[data-state="success"] .sg-pom { animation: sg-pomjump 1.3s cubic-bezier(.3,.7,.4,1) 1, sg-pom 4.8s ease-in-out 1.3s infinite; }
  /* голова идёт вверх: шапку придавливает к ней; голова тормозит наверху: шапка по инерции подлетает и вытягивается;
     голова идёт вниз: шапка чуть отстаёт; внизу садится обратно с лёгким сжатием */
  @keyframes sg-hat {
    0%, 100% { transform: translateY(.8px) scale(1.02, .965); }
    22% { transform: translateY(1.1px) rotate(-1deg) scale(1.025, .96); }
    50% { transform: translateY(-2px) rotate(2deg) scale(.985, 1.035); }
    72% { transform: translateY(-1.2px) rotate(1deg) scale(.99, 1.02); }
  }
  @keyframes sg-pom { 0%, 100% { transform: rotate(-11deg); } 50% { transform: rotate(13deg); } }
  @keyframes sg-hatjump { 0% { transform: none; } 32% { transform: translateY(3px) rotate(-1deg); } 48% { transform: translateY(-5px) rotate(2.5deg); }
    66% { transform: translateY(1.5px) rotate(-1deg); } 82% { transform: translateY(-1px); } 100% { transform: none; } }
  @keyframes sg-pomjump { 0% { transform: rotate(0); } 30% { transform: rotate(22deg); } 52% { transform: rotate(-26deg); } 70% { transform: rotate(12deg); } 86% { transform: rotate(-5deg); } 100% { transform: rotate(0); } }
  @keyframes sg-sway { 0%, 100% { transform: rotate(-3deg); } 50% { transform: rotate(4deg); } }
  @keyframes sg-sheen { 0%, 78% { opacity: 0; transform: skewX(-18deg) translateX(0); } 82% { opacity: .22; } 92% { opacity: .12; } 96%, 100% { opacity: 0; transform: skewX(-18deg) translateX(110px); } }
  @keyframes sg-spark { 0% { opacity: 0; transform: scale(.2) rotate(-30deg); } 35% { opacity: 1; transform: scale(1.15) rotate(10deg); } 100% { opacity: 0; transform: scale(.6) translateY(-10px) rotate(30deg); } }
  @keyframes sg-bob { 0%, 100% { transform: translateY(0) rotate(0deg) scale(1); } 50% { transform: translateY(-4px) rotate(-1.2deg) scale(1.012); } }
  @keyframes sg-blink { 0%, 46%, 50%, 91%, 100% { transform: scaleY(1); } 48% { transform: scaleY(.08); } 93% { transform: scaleY(.08); } 95% { transform: scaleY(1); } 97% { transform: scaleY(.08); } }
  @keyframes sg-look { 0%, 100% { transform: translateX(0); } 30% { transform: translateX(-3px); } 65% { transform: translateX(3px); } }
  @keyframes sg-orbit { to { stroke-dashoffset: -400; } }
  @keyframes sg-pulse { 0%, 100% { transform: scale(1); } 50% { transform: scale(1.25); } }
  @keyframes sg-glow { 0%, 100% { opacity: .45; } 50% { opacity: 1; } }
  @keyframes sg-jump { 0% { transform: translateY(0); } 30% { transform: translateY(-16px) rotate(-3deg); }
    55% { transform: translateY(0) scale(1.03, .97); } 75% { transform: translateY(-4px); } 100% { transform: translateY(0); } }

  /* дальняя половина кольца светится слабее ближней: правила в конце, чтобы перебить общие для свечения */
  .sg .sg-ring-glow-b { opacity: .16; }
  .sg[data-state="success"] .sg-ring-glow-b, .sg:not(.sg-mini)[data-state="idle"]:hover .sg-ring-glow-b { opacity: .4; }
  .sg[data-state="thinking"] .sg-ring-glow-b { animation: sg-glowb 1.1s ease-in-out infinite; }
  @keyframes sg-glowb { 0%, 100% { opacity: .14; } 50% { opacity: .38; } }

  @media (prefers-reduced-motion: reduce) {
    .sg .sg-ant, .sg .sg-sheen, .sg .sg-sparks .sp, .sg[data-state] .sg-ant, .sg[data-state] .sg-ring-glow, .sg[data-state] .sg-sparks .sp,
    .sg .ey, .sg .tear, .sg .sg-fx .fl, .sg .sg-fx .fz, .sg[data-face] .ey, .sg[data-face] .tear, .sg[data-face] .sg-fx .fl, .sg[data-face] .sg-fx .fz,
    .sg .sg-act, .sg[data-act] .sg-act, .sg[data-act] .sg-eyes,
    .sg .sg-float, .sg .sg-eyes, .sg .sg-orbit, .sg .sg-ball, .sg .sg-ball-glow, .sg .sg-hat-sway, .sg .sg-pom, .sg[data-state] .sg-hat-sway, .sg[data-state] .sg-pom,
    .sg[data-state] .sg-float, .sg[data-state] .sg-eyes, .sg[data-state] .sg-ball, .sg[data-state] .sg-ball-glow { animation: none !important; }
  }`;

  let injected = false, counter = 0;
  function injectCss() {
    if (injected) return;
    const st = document.createElement("style");
    st.textContent = CSS;
    document.head.appendChild(st);
    injected = true;
  }

  // Одна модель для всех состояний: меняются только глаза, скорость кольца и свечение.
  function svg(id) {
    const u = (n) => `${id}-${n}`;
    return `
<svg viewBox="0 0 220 200" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Signal, агент для проверки стратегий">
  <defs>
    <radialGradient id="${u("shell")}" cx="38%" cy="28%" r="80%">
      <stop offset="0" stop-color="#2f6b52"/><stop offset=".35" stop-color="#143a2b"/>
      <stop offset=".75" stop-color="#0a1a14"/><stop offset="1" stop-color="#030c08"/>
    </radialGradient>
    <linearGradient id="${u("rim")}" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#e3ffef" stop-opacity=".55"/><stop offset=".45" stop-color="#7affb4" stop-opacity=".12"/>
      <stop offset="1" stop-color="#7affb4" stop-opacity=".5"/>
    </linearGradient>
    <radialGradient id="${u("glass")}" cx="40%" cy="30%" r="85%">
      <stop offset="0" stop-color="#14231d"/><stop offset=".55" stop-color="#050b08"/><stop offset="1" stop-color="#000"/>
    </radialGradient>
    <linearGradient id="${u("gloss")}" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#e3ffef" stop-opacity=".55"/><stop offset="1" stop-color="#e3ffef" stop-opacity="0"/>
    </linearGradient>
    <radialGradient id="${u("ear")}" cx="35%" cy="35%" r="70%">
      <stop offset="0" stop-color="#2b5c47"/><stop offset=".7" stop-color="#0c2219"/><stop offset="1" stop-color="#040d09"/>
    </radialGradient>
    <radialGradient id="${u("ball")}" cx="35%" cy="30%" r="70%">
      <stop offset="0" stop-color="#ffffff"/><stop offset=".35" stop-color="#e3ffef"/><stop offset="1" stop-color="#7affb4"/>
    </radialGradient>
    <radialGradient id="${u("bloom")}" cx="50%" cy="50%" r="50%">
      <stop offset="0" stop-color="#7affb4" stop-opacity=".22"/><stop offset=".6" stop-color="#7affb4" stop-opacity=".05"/>
      <stop offset="1" stop-color="#7affb4" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="${u("ring")}" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0" stop-color="#7affb4" stop-opacity=".05"/><stop offset=".5" stop-color="#e3ffef" stop-opacity=".75"/>
      <stop offset="1" stop-color="#7affb4" stop-opacity=".05"/>
    </linearGradient>
    <filter id="${u("glow")}" x="-60%" y="-60%" width="220%" height="220%">
      <feGaussianBlur stdDeviation="2.4" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge>
    </filter>
    <radialGradient id="${u("hbody")}" cx="32%" cy="22%" r="90%">
      <stop offset="0" stop-color="#f45a66"/><stop offset=".3" stop-color="#d82638"/><stop offset=".62" stop-color="#a8152b"/>
      <stop offset=".85" stop-color="#740b1c"/><stop offset="1" stop-color="#4a0612"/>
    </radialGradient>
    <linearGradient id="${u("htip")}" x1="1" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#d42639"/><stop offset=".6" stop-color="#9b1226"/><stop offset="1" stop-color="#5c0816"/>
    </linearGradient>
    <radialGradient id="${u("fur")}" cx="38%" cy="28%" r="80%">
      <stop offset="0" stop-color="#ffffff"/><stop offset=".5" stop-color="#f1f6f4"/><stop offset=".82" stop-color="#d3e0dc"/><stop offset="1" stop-color="#aebfba"/>
    </radialGradient>
    <clipPath id="${u("head")}"><ellipse cx="110" cy="104" rx="72" ry="58"/></clipPath>
    <filter id="${u("hblur")}" x="-30%" y="-100%" width="160%" height="300%"><feGaussianBlur stdDeviation="3.5"/></filter>
    <filter id="${u("hsheen")}" x="-30%" y="-60%" width="160%" height="220%"><feGaussianBlur stdDeviation="2.2"/></filter>
    <filter id="${u("hsoft")}" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="1.1"/></filter>
    <!-- мех: край рвётся мелкой бахромой, внутри видны отдельные ворсинки -->
    <filter id="${u("fuzz")}" x="-15%" y="-25%" width="130%" height="150%" color-interpolation-filters="sRGB">
      <feTurbulence type="fractalNoise" baseFrequency="1.9" numOctaves="3" seed="7" result="n"/>
      <feDisplacementMap in="SourceGraphic" in2="n" scale="2.4" xChannelSelector="R" yChannelSelector="G" result="d"/>
      <feTurbulence type="fractalNoise" baseFrequency="2.8 1.4" numOctaves="2" seed="11" result="f"/>
      <feColorMatrix in="f" values="0 0 0 0 .74  0 0 0 0 .8  0 0 0 0 .79  0 0 0 -1.5 .7" result="fa0"/>
      <feGaussianBlur in="fa0" stdDeviation=".35" result="fa"/>
      <feComposite in="fa" in2="d" operator="in" result="ft"/>
      <feMerge><feMergeNode in="d"/><feMergeNode in="ft"/></feMerge>
    </filter>
    <!-- бархат: едва заметный ворс на красной ткани -->
    <filter id="${u("velvet")}" x="0" y="0" width="100%" height="100%" color-interpolation-filters="sRGB">
      <feTurbulence type="fractalNoise" baseFrequency="1.6" numOctaves="2" seed="4" result="n"/>
      <feColorMatrix in="n" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 -1.6 .9" result="na"/>
      <feComposite in="na" in2="SourceGraphic" operator="in" result="nt"/>
      <feComponentTransfer in="nt" result="nt2"><feFuncA type="linear" slope=".14"/></feComponentTransfer>
      <feMerge><feMergeNode in="SourceGraphic"/><feMergeNode in="nt2"/></feMerge>
    </filter>
    <radialGradient id="${u("pom")}" cx="34%" cy="30%" r="78%">
      <stop offset="0" stop-color="#ffffff"/><stop offset=".42" stop-color="#f3f7f5"/><stop offset=".74" stop-color="#cfdcd8"/><stop offset="1" stop-color="#93a7a1"/>
    </radialGradient>
    <filter id="${u("soft")}" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="5"/></filter>
    <!-- кольцо делится на заднюю и переднюю половины мягко: маски перетекают друг в друга по оси кольца,
         поэтому свечение не упирается в прямую линию среза -->
    <linearGradient id="${u("mgf")}" gradientUnits="userSpaceOnUse" x1="0" y1="102" x2="0" y2="118">
      <stop offset="0" stop-color="#000"/><stop offset="1" stop-color="#fff"/></linearGradient>
    <linearGradient id="${u("mgb")}" gradientUnits="userSpaceOnUse" x1="0" y1="102" x2="0" y2="118">
      <stop offset="0" stop-color="#fff"/><stop offset="1" stop-color="#000"/></linearGradient>
    <mask id="${u("front")}" maskUnits="userSpaceOnUse" x="-60" y="-60" width="340" height="340"><rect x="-60" y="-60" width="340" height="340" fill="url(#${u("mgf")})"/></mask>
    <mask id="${u("back")}" maskUnits="userSpaceOnUse" x="-60" y="-60" width="340" height="340"><rect x="-60" y="-60" width="340" height="340" fill="url(#${u("mgb")})"/></mask>
    <clipPath id="${u("plate")}"><ellipse cx="118" cy="104" rx="47" ry="34"/></clipPath>
  </defs>

  <!-- мягкое свечение под персонажем -->
  <ellipse cx="110" cy="112" rx="96" ry="78" fill="url(#${u("bloom")})"/>

  <g class="sg-float"><g class="sg-act">
    <!-- кольцо: задняя половина за корпусом -->
    <g transform="rotate(-18 110 110)" mask="url(#${u("back")})">
      <ellipse class="sg-ring-glow sg-ring-glow-b" cx="110" cy="110" rx="100" ry="30" fill="none" stroke="#7affb4" stroke-width="5"
        filter="url(#${u("soft")})"/>
      <ellipse cx="110" cy="110" rx="100" ry="30" fill="none" stroke="url(#${u("ring")})" stroke-width="1.4" opacity=".55"/>
      <!-- тот же штрих на задней половине: не обрывается на краю, а уходит за голову -->
      <ellipse class="sg-orbit" cx="110" cy="110" rx="100" ry="30" fill="none" stroke="#e3ffef" stroke-width="2.2"
        stroke-linecap="round" stroke-dasharray="26 374" filter="url(#${u("glow")})" opacity=".45"/>
    </g>
    <!-- спутник на дальней стороне орбиты: прячется за голову -->
    <g class="sg-sat sg-sat-b" transform="rotate(-18 110 110)" filter="url(#${u("glow")})"></g>

    <!-- антенна: покачивается от основания -->
    <g class="sg-ant">
    <path d="M112 46 C 113 34, 121 27, 127 22" fill="none" stroke="#1d4636" stroke-width="4" stroke-linecap="round"/>
    <path d="M112 46 C 113 34, 121 27, 127 22" fill="none" stroke="#7affb4" stroke-opacity=".35" stroke-width="1.2" stroke-linecap="round"/>
    <circle class="sg-ball-glow" cx="128" cy="19" r="11" fill="#7affb4" filter="url(#${u("soft")})"/>
    <circle class="sg-ball" cx="128" cy="19" r="6.5" fill="url(#${u("ball")})"/>
    </g>

    <!-- корпус-голова -->
    <ellipse cx="110" cy="104" rx="72" ry="58" fill="url(#${u("shell")})"/>
    <ellipse cx="110" cy="104" rx="72" ry="58" fill="none" stroke="url(#${u("rim")})" stroke-width="1.6"/>
    <path d="M58 82 C 72 54, 118 40, 150 54" fill="none" stroke="#e3ffef" stroke-opacity=".28" stroke-width="5" stroke-linecap="round"/>

    <!-- «наушники» -->
    <g>
      <ellipse cx="44" cy="106" rx="13" ry="20" fill="url(#${u("ear")})" stroke="#7affb4" stroke-opacity=".45" stroke-width="1.2"/>
      <ellipse cx="44" cy="106" rx="7" ry="12" fill="none" stroke="#7affb4" stroke-width="2.4" opacity=".85" filter="url(#${u("glow")})"/>
      <ellipse cx="180" cy="104" rx="7" ry="14" fill="url(#${u("ear")})" stroke="#7affb4" stroke-opacity=".3" stroke-width="1"/>
    </g>

    <!-- новогодняя шапка: видна только с классом season у <html> -->
    <g class="sg-hat" transform="translate(108 52) rotate(-5) scale(.95) translate(-108 -52)"><g class="sg-hat-sway">
      <!-- мягкая тень шапки на корпусе -->
      <g clip-path="url(#${u("head")})">
        <ellipse cx="108" cy="67" rx="52" ry="8" fill="#000" opacity=".5" filter="url(#${u("hblur")})"/>
      </g>
      <!-- шапка одним куском: конус, кончик свисает влево к помпону -->
      <path d="M60 64 C 62 50, 70 39, 82 31 C 71 34, 60 40, 50 47 C 45 50, 40 47, 43 42
        C 55 28, 76 15, 104 14 C 129 13, 148 26, 156 52 C 132 44, 94 48, 60 64 Z" fill="url(#${u("hbody")})" filter="url(#${u("velvet")})"/>
      <!-- тень на сгибе и под свисающим кончиком -->
      <path d="M82 31 C 71 34, 60 40, 50 47" fill="none" stroke="#2c030a" stroke-opacity=".5" stroke-width="3.2" stroke-linecap="round" filter="url(#${u("hsoft")})"/>
      <path d="M84 30 C 92 24, 100 20, 110 19" fill="none" stroke="#3a040d" stroke-opacity=".35" stroke-width="2.4" stroke-linecap="round" filter="url(#${u("hsoft")})"/>
      <!-- бархатный отблеск и мятный контровой свет, как на корпусе Signal -->
      <path d="M94 42 C 100 32, 112 25, 126 24" fill="none" stroke="#ffc9cf" stroke-opacity=".32" stroke-width="5" stroke-linecap="round" filter="url(#${u("hsheen")})"/>
      <path d="M58 33 C 70 24, 84 19, 98 17" fill="none" stroke="#ffc9cf" stroke-opacity=".22" stroke-width="3" stroke-linecap="round" filter="url(#${u("hsheen")})"/>
      <path d="M132 21 C 144 28, 152 39, 155.5 50" fill="none" stroke="#7affb4" stroke-opacity=".42" stroke-width="1.2" stroke-linecap="round"/>
      <!-- меховая опушка: один валик с неровным верхом -->
      <g filter="url(#${u("fuzz")})">
        <path d="M53 69 C 51 62, 57 57, 65 55 C 69 52, 75 52, 79 52.5 C 84 49, 91 49, 95 49.5 C 100 46.5, 107 46.5, 111 47
          C 116 44.5, 123 44.5, 127 45.5 C 132 43.5, 139 44, 143 45.5 C 151 45, 159 49, 160 56 C 161 62, 155 64, 149 63
          C 124 59, 92 63, 66 72 C 59 74.5, 54 73.5, 53 69 Z" fill="url(#${u("fur")})"/>
      </g>
      <path d="M60 70 C 66 62, 110 50, 154 54" fill="none" stroke="#fff" stroke-opacity=".7" stroke-width="2.4" stroke-linecap="round" filter="url(#${u("hsoft")})"/>
      <path d="M59 73 C 86 64, 124 59, 157 62" fill="none" stroke="#5f7b74" stroke-opacity=".5" stroke-width="2.2" stroke-linecap="round" filter="url(#${u("hsoft")})"/>
      <!-- помпон: шар из меха на кончике, кончик уходит под него -->
      <g class="sg-pom">
      <ellipse cx="44" cy="44.5" rx="4.5" ry="2.2" fill="#2c030a" opacity=".45" filter="url(#${u("hsoft")})"/>
      <g filter="url(#${u("fuzz")})"><circle cx="41.5" cy="50.5" r="8.6" fill="url(#${u("pom")})"/></g>
      <path d="M36 55.5 C 40 59, 46 58.5, 49 54" fill="none" stroke="#6f8780" stroke-opacity=".45" stroke-width="2.4" stroke-linecap="round" filter="url(#${u("hsoft")})"/>
      <ellipse cx="38.5" cy="47" rx="2.6" ry="1.8" fill="#fff" opacity=".9" filter="url(#${u("hsoft")})"/>
      </g>
    </g></g>

    <!-- стеклянная лицевая панель -->
    <ellipse cx="118" cy="104" rx="47" ry="34" fill="url(#${u("glass")})"/>
    <ellipse cx="118" cy="104" rx="47" ry="34" fill="none" stroke="#7affb4" stroke-opacity=".22" stroke-width="1"/>
    <g clip-path="url(#${u("plate")})">
      <ellipse cx="104" cy="80" rx="40" ry="11" fill="url(#${u("gloss")})" opacity=".35"/>
    </g>

    <!-- глаза: три выражения одной модели -->
    <g class="sg-track"><g class="sg-eyes" filter="url(#${u("glow")})" fill="none" stroke="#7affb4" stroke-linecap="round">
      <g class="sg-eye e-smile" stroke-width="4.2">
        <path d="M94 108 Q 102 97, 110 108"/><path d="M126 108 Q 134 97, 142 108"/>
      </g>
      <g class="sg-eye e-oval" fill="#7affb4" stroke="none">
        <ellipse cx="103" cy="104" rx="4.6" ry="8"/><ellipse cx="133" cy="104" rx="4.6" ry="8"/>
      </g>
      <g class="sg-eye e-joy" stroke-width="4.6">
        <path d="M92 108 Q 102 92, 112 108"/><path d="M124 108 Q 134 92, 144 108"/>
      </g>
      <!-- дополнительные лица: показываются через data-face, на время реакции -->
      <g class="sg-eye e-money" stroke-width="3.4"><g class="ey"><path d="M108 98 C 106 95, 98 95, 98 99.5 C 98 103.5, 108 104.5, 108 108.5 C 108 113, 100 113, 98 110 M103 92.5 V 115.5"/></g><g class="ey"><path d="M139 98 C 137 95, 129 95, 129 99.5 C 129 103.5, 139 104.5, 139 108.5 C 139 113, 131 113, 129 110 M134 92.5 V 115.5"/></g></g>
      <g class="sg-eye e-love" fill="#ff6f91" stroke="none"><g class="ey"><path d="M103 112 C 93 105, 93.5 96, 99 96 C 101 96, 102.4 97.4, 103 99 C 103.6 97.4, 105 96, 107 96 C 112.5 96, 113 105, 103 112 Z"/></g><g class="ey"><path d="M134 112 C 124 105, 124.5 96, 130 96 C 132 96, 133.4 97.4, 134 99 C 134.6 97.4, 136 96, 138 96 C 143.5 96, 144 105, 134 112 Z"/></g></g>
      <g class="sg-eye e-star" fill="#ffd76a" stroke="none"><g class="ey"><path d="M103.0 95.0 L105.2 100.9 L111.6 101.2 L106.6 105.2 L108.3 111.3 L103.0 107.8 L97.7 111.3 L99.4 105.2 L94.4 101.2 L100.8 100.9 Z"/></g><g class="ey"><path d="M134.0 95.0 L136.2 100.9 L142.6 101.2 L137.6 105.2 L139.3 111.3 L134.0 107.8 L128.7 111.3 L130.4 105.2 L125.4 101.2 L131.8 100.9 Z"/></g></g>
      <g class="sg-eye e-wink" stroke-width="4.4"><path d="M94 108 Q 102 97, 110 108"/><path d="M126 104 Q 134 109, 142 104"/></g>
      <g class="sg-eye e-sad"><path d="M93 94 L 108 90" stroke-width="3"/><path d="M127 90 L 142 94" stroke-width="3"/>
        <ellipse cx="102" cy="106" rx="4" ry="5.6" fill="#7affb4" stroke="none"/><ellipse cx="134" cy="106" rx="4" ry="5.6" fill="#7affb4" stroke="none"/>
        <path class="tear" d="M138 112 C 136 116, 136.5 119, 138.5 119.5 C 140.5 119, 141 116, 138 112 Z" fill="#9ad8ff" stroke="none"/></g>
      <g class="sg-eye e-sleep" stroke-width="3.6"><path d="M94 105 Q 102 111, 110 105"/><path d="M126 105 Q 134 111, 142 105"/></g>
      <g class="sg-eye e-wow" stroke-width="3.4"><circle cx="102" cy="104" r="7.5"/><circle cx="134" cy="104" r="7.5"/></g>
    </g></g>

    <!-- блик пробегает по стеклу -->
    <g clip-path="url(#${u("plate")})"><rect class="sg-sheen" x="60" y="60" width="16" height="90" fill="#e3ffef" opacity="0" transform="skewX(-18)"/></g>

    <!-- эффекты лиц: сердечки улетают из-за головы, во сне поднимаются z -->
    <g class="sg-fx fx-love" fill="#ff6f91">
      <g class="fl f1"><path d="M176 69 C 170 65, 170.5 60, 173.7 60 C 175 60, 175.7 60.8, 176 61.8 C 176.3 60.8, 177 60, 178.3 60 C 181.5 60, 182 65, 176 69 Z"/></g><g class="fl f2"><path d="M190 89.75 C 185.5 86.75, 185.875 83.0, 188.275 83.0 C 189.25 83.0, 189.775 83.6, 190 84.35 C 190.225 83.6, 190.75 83.0, 191.725 83.0 C 194.125 83.0, 194.5 86.75, 190 89.75 Z"/></g><g class="fl f3"><path d="M44 74.25 C 38.9 70.85, 39.325 66.6, 42.045 66.6 C 43.15 66.6, 43.745 67.28, 44 68.13 C 44.255 67.28, 44.85 66.6, 45.955 66.6 C 48.675 66.6, 49.1 70.85, 44 74.25 Z"/></g>
    </g>
    <g class="sg-fx fx-sleep" fill="#7affb4" font-family="Inter, Helvetica, Arial, sans-serif" font-weight="700">
      <text class="fz z1" x="170" y="70" font-size="13">z</text><text class="fz z2" x="182" y="56" font-size="17">z</text><text class="fz z3" x="196" y="40" font-size="21">z</text>
    </g>
    <!-- искры успеха -->
    <g class="sg-sparks" fill="#e3ffef">
      <path class="sp s1" d="M40 44 l2.2 6 6 2.2 -6 2.2 -2.2 6 -2.2 -6 -6 -2.2 6 -2.2z"/>
      <path class="sp s2" d="M176 40 l1.8 5 5 1.8 -5 1.8 -1.8 5 -1.8 -5 -5 -1.8 5 -1.8z"/>
      <path class="sp s3" d="M196 84 l1.4 4 4 1.4 -4 1.4 -1.4 4 -1.4 -4 -4 -1.4 4 -1.4z"/>
    </g>

    <!-- кольцо: передняя половина поверх корпуса, по ней бежит светящийся штрих -->
    <g transform="rotate(-18 110 110)" mask="url(#${u("front")})">
      <ellipse cx="110" cy="110" rx="100" ry="30" fill="none" stroke="url(#${u("ring")})" stroke-width="1.6"/>
      <ellipse class="sg-orbit" cx="110" cy="110" rx="100" ry="30" fill="none" stroke="#e3ffef" stroke-width="2.2"
        stroke-linecap="round" stroke-dasharray="26 374" filter="url(#${u("glow")})" opacity=".85"/>
      <ellipse class="sg-ring-glow" cx="110" cy="110" rx="100" ry="30" fill="none" stroke="#7affb4" stroke-width="5"
        filter="url(#${u("soft")})"/>
    </g>
    <!-- спутник на ближней стороне орбиты: поверх корпуса -->
    <g class="sg-sat sg-sat-f" transform="rotate(-18 110 110)" filter="url(#${u("glow")})"></g>
  </g></g>
</svg>`;
  }

  // ---------- спутник на орбите ----------
  // Точка идёт по кругу, который мы видим под углом, поэтому на экране это эллипс.
  // Глубина z = sin(угла): спереди спутник крупнее и ярче и лежит поверх головы, сзади меньше, тусклее и уходит за неё.
  // Хвост из точек повторяет путь с отставанием. Скорость меняется плавно: «думает» разгоняет, «успех» даёт рывок.
  const NS = "http://www.w3.org/2000/svg", TRAIL = 14, LAG = .055;
  const SPEED = { idle: 2 * Math.PI / 7, thinking: 2 * Math.PI / 2.2, success: 2 * Math.PI / 1.1 };
  const sats = new Set();
  let satRaf = 0, satLast = 0;
  function satAdd(el, size) {
    const back = el.querySelector(".sg-sat-b"), front = el.querySelector(".sg-sat-f");
    const mk = (attrs) => { const c = document.createElementNS(NS, "circle"); for (const k in attrs) c.setAttribute(k, attrs[k]); return c; };
    const ballId = el.querySelector("radialGradient[id$='-ball']").id;
    const parts = [];
    for (let i = TRAIL; i >= 1; i--) parts.push({ lag: i * LAG, r: 2.6 * (1 - i / (TRAIL + 2)), a: .55 * Math.pow(1 - i / (TRAIL + 1), 1.4), node: mk({ fill: "#e3ffef" }) });
    parts.push({ lag: 0, r: 9, a: .28, halo: true, node: mk({ fill: "#7affb4" }) });
    parts.push({ lag: 0, r: 3.8, a: 1, node: mk({ fill: `url(#${ballId})` }) });
    const s = { el, back, front, parts, th: Math.PI * .35, w: SPEED.idle, still: matchMedia("(prefers-reduced-motion: reduce)").matches };
    parts.forEach((p) => front.appendChild(p.node));
    el.classList.add("sg-live");
    sats.add(s); satDraw(s);
    if (!s.still && !satRaf) satRaf = requestAnimationFrame(satLoop);
  }
  function satDraw(s) {
    let moved = false;
    for (const p of s.parts) {
      const a = s.th + p.lag, z = Math.sin(a), depth = (z + 1) / 2;   // 0 сзади, 1 спереди
      const k = .62 + .38 * depth;                                       // перспектива: дальнее меньше
      const n = p.node;
      n.setAttribute("cx", (110 + 100 * Math.cos(a)).toFixed(2));
      n.setAttribute("cy", (110 + 30 * z).toFixed(2));
      n.setAttribute("r", (p.r * k).toFixed(2));
      n.setAttribute("opacity", (p.a * (.35 + .65 * depth)).toFixed(3));
      p.want = z >= 0 ? s.front : s.back;
      if (n.parentNode !== p.want) moved = true;
    }
    // точка перешла на другую сторону: переставляем все по порядку, чтобы хвост не лёг поверх спутника
    if (moved) for (const p of s.parts) p.want.appendChild(p.node);
  }
  function satLoop(t) {
    const dt = Math.min(.05, (t - (satLast || t)) / 1000); satLast = t;
    for (const s of sats) {
      if (!s.el.isConnected) { sats.delete(s); continue; }
      const target = SPEED[s.el.dataset.state] || SPEED.idle;
      s.w += (target - s.w) * Math.min(1, dt * 2.5);                   // плавный разгон и торможение
      s.th -= s.w * dt;                                                  // спереди слева направо
      if (!document.hidden) satDraw(s);
    }
    satRaf = sats.size ? requestAnimationFrame(satLoop) : 0;
    if (!satRaf) satLast = 0;
  }

  function create(container, opts = {}) {
    injectCss();
    const id = "sg" + (++counter);
    const size = opts.size || 160;
    const el = document.createElement("span");
    el.className = "sg";
    el.style.width = size + "px";
    el.style.height = Math.round(size * 200 / 220) + "px";
    el.innerHTML = svg(id);
    container.appendChild(el);
    let timer = null, faceTimer = null;
    const api = {
      el,
      get state() { return el.dataset.state; },
      setState(s) {
        if (!["idle", "thinking", "success"].includes(s)) s = "idle";
        clearTimeout(timer);
        el.dataset.state = s;
        if (s === "success") timer = setTimeout(() => (el.dataset.state = "idle"), opts.successMs || 1800);
        return api;
      },
      // реакция лицом: money, love, star, wink, sad, sleep, wow. ms = 0 держит лицо, пока не вызовут react(null)
      react(face, ms = 2400) {
        clearTimeout(faceTimer);
        if (!face) { delete el.dataset.face; return api; }
        delete el.dataset.face; void el.offsetWidth;                   // перезапуск анимации, если то же лицо подряд
        el.dataset.face = face;
        if (ms) faceTimer = setTimeout(() => { delete el.dataset.face; }, ms);
        return api;
      },
    };
    api.setState(opts.state || "idle");
    if (size >= 80) satAdd(el, size);
    // мелкие действия без дела: только у крупного Signal, только когда он спокоен и без реакции на лице
    if (size >= 80 && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
      const ACTS = [["tilt", 1600], ["hop", 950], ["look", 1900], ["wiggle", 1000]];
      let last = "";
      const next = () => setTimeout(() => {
        if (!el.isConnected) return;
        const r = el.getBoundingClientRect();
        if (el.dataset.state === "idle" && !el.dataset.face && !document.hidden && r.width && !el.matches(":hover")) {
          let a; do a = ACTS[(Math.random() * ACTS.length) | 0]; while (a[0] === last);   // одно и то же подряд не повторяет
          last = a[0]; el.dataset.act = a[0];
          setTimeout(() => { delete el.dataset.act; }, a[1]);
        }
        next();
      }, 5000 + Math.random() * 5000);
      next();
    }                                  // в маленькой аватарке спутника не видно, там остаётся штрих
    if (size >= 80 && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
      const track = el.querySelector(".sg-track"); let raf = 0;
      const onMove = (e) => {
        if (raf || !el.isConnected) { if (!el.isConnected) document.removeEventListener("pointermove", onMove); return; }
        raf = requestAnimationFrame(() => {
          raf = 0;
          const r = el.getBoundingClientRect(); if (!r.width) return;
          const dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 2), d = Math.hypot(dx, dy) || 1;
          const k = Math.min(1, d / 320);                              // чем дальше курсор, тем сильнее взгляд, но не больше 7 единиц
          track.style.transform = `translate(${(dx / d * 7 * k).toFixed(1)}px, ${(dy / d * 4.5 * k).toFixed(1)}px)`;
        });
      };
      document.addEventListener("pointermove", onMove, { passive: true });
    }
    return api;
  }

  global.Signal = { create, FACES: ["money", "love", "star", "wink", "sad", "sleep", "wow"] };
})(window);
