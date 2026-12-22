/* =====================================================================
   LoEntrego · Celebraciones (archivo independiente: sirve en la app, en los formularios de registro y en Únete)
   ---------------------------------------------------------------------
   Cómo está pensado (diseño + un poco de psicología):
   · Proporcional al logro. Lo rutinario (crear un pedido) recibe una CHISPA: corta, no tapa nada y no hay que
     cerrarla, para no cansar ni frenar a quien crea 30 pedidos seguidos. Lo que cierra algo importante (entregar,
     registrarse, un pedido redondo del día: el 1.º, el 10.º, el 25.º…) recibe la FIESTA completa.
   · Anticipación y alivio: el botón se "carga" un instante y de ahí sale todo (la causa y el premio en el mismo
     lugar: el cerebro lo conecta con lo que uno hizo).
   · Varios sentidos a la vez: color que inunda desde el botón, confeti con física, el número que sube contando,
     vibración que acompaña el conteo y un acorde suave (solo en la fiesta, a volumen bajo).
   · Final fuerte (regla pico-final): el último mensaje dice el valor de lo que pasó y el siguiente paso.
   · Nunca atrapa: se cierra sola, con un toque o con Enter/Escape; con "reducir movimiento" no hay animación.
   API:  Celebra.fiesta({ desde, numero, unidad, titulo, duracion }) → Promise (≈2 s; número + una palabra, con el isotipo)
         Celebra.chispa({ desde, texto, sub })   (no bloquea)
   ===================================================================== */
(() => {
  if (window.Celebra) return;
  const quieto = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  const COLORES = ['#B5DB2E', '#FFFFFF', '#8FD3FF', '#C3B9FF', '#7EE0C3', '#FFB547', '#FF6B83'];
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const vibrar = (p) => { try { navigator.vibrate?.(p); } catch { /* sin vibración */ } };

  // ---------- Estilos (se inyectan una vez: los formularios no necesitan CSS aparte) ----------
  const CSS = `
  .celebra{position:fixed;inset:0;z-index:2147483000;display:grid;place-items:center;align-content:center;gap:6px;padding:32px;color:#fff;cursor:pointer;font-family:'Outfit','Inter',system-ui,sans-serif;
    background:radial-gradient(110% 75% at 50% 42%,#4A36D6 0%,#3422A8 48%,#1E1670 100%);clip-path:circle(0 at var(--cx) var(--cy));transition:clip-path .7s cubic-bezier(.7,0,.2,1)}
  .celebra.activa{clip-path:circle(150vmax at var(--cx) var(--cy))}
  .celebra{transition-duration:.45s}
  .celebra.saliendo{clip-path:circle(150vmax at var(--cx) var(--cy));opacity:0;transform:scale(1.04);transition:opacity .3s ease,transform .3s ease}
  .celebra canvas{position:absolute;inset:0;width:100%;height:100%;pointer-events:none}
  .cel-escena{position:relative;width:min(250px,62vw);aspect-ratio:1}
  .cel-escena svg{position:absolute;left:0;right:0;bottom:0;width:100%;height:100%;overflow:visible}
  .cel-num{position:absolute;left:0;right:0;top:-52%;display:grid;place-items:center;font-size:clamp(5.6rem,27vw,8.5rem);font-weight:800;line-height:1;color:#B5DB2E;font-variant-numeric:tabular-nums;
    text-shadow:0 12px 40px rgba(181,219,46,.45);opacity:0}
  .celebra.con-num .cel-escena{margin-top:22vh}
  .cel-titulo{margin:0;font-size:clamp(2.1rem,8vw,3.2rem);font-weight:800;letter-spacing:-.02em;line-height:1;text-align:center;white-space:nowrap}
  .cel-titulo span{display:inline-block;opacity:0;transform:translateY(.6em) scale(.7)}
  .cel-unidad{margin:2px 0 0;font-size:1rem;font-weight:600;letter-spacing:.02em;color:rgba(255,255,255,.75);opacity:0;text-align:center}
  .celebra-barra{position:absolute;left:0;bottom:0;height:3px;width:100%;background:#B5DB2E;transform-origin:left;transform:scaleX(0);opacity:.6}
  .celebra.activa .celebra-barra{animation:cel-barra var(--dur,2.8s) linear forwards}
  @keyframes cel-barra{to{transform:scaleX(1)}}
  .chispa-capa{position:fixed;left:0;top:0;width:100%;height:100%;z-index:2147482000;pointer-events:none}
  /* chispa = ventanita que nace de arriba hacia abajo, con la caja que se abre adentro */
  .chispa-pill{position:fixed;z-index:2147482001;left:var(--px);top:var(--py);display:flex;align-items:center;gap:11px;padding:9px 18px 9px 10px;border-radius:16px;
    background:#3422A8;color:#fff;font-family:'Outfit','Inter',system-ui,sans-serif;box-shadow:0 20px 44px -18px rgba(20,14,90,.85),0 0 0 1px rgba(255,255,255,.08) inset;pointer-events:none;white-space:nowrap;
    transform:translateX(-50%);transform-origin:50% 0;clip-path:inset(0 0 100% 0 round 16px);animation:chi-nace .22s cubic-bezier(.2,.9,.25,1) forwards, chi-recoge .2s cubic-bezier(.6,0,.8,.4) var(--fin,1.3s) forwards}
  @keyframes chi-nace{0%{clip-path:inset(0 0 100% 0 round 16px);transform:translateX(-50%) translateY(-8px) scaleY(.9)}100%{clip-path:inset(0 0 0 0 round 16px);transform:translateX(-50%)}}
  @keyframes chi-recoge{0%{clip-path:inset(0 0 0 0 round 16px);opacity:1}100%{clip-path:inset(0 0 100% 0 round 16px);opacity:.4;transform:translateX(-50%) translateY(-6px)}}
  .chispa-pill .chi-caja{width:38px;height:38px;flex:none;overflow:visible;opacity:0;animation:chi-cae .24s .05s cubic-bezier(.3,1.5,.5,1) forwards}
  @keyframes chi-cae{0%{opacity:0;transform:translateY(-16px) scale(.7)}50%{opacity:1;transform:translateY(1px) scale(1.12,.86)}100%{opacity:1;transform:none}}
  .chispa-pill .chi-txt{display:flex;flex-direction:column;align-items:flex-start;gap:1px;opacity:0;animation:chi-txt .22s .1s cubic-bezier(.2,.8,.3,1) forwards}
  @keyframes chi-txt{from{opacity:0;transform:translateY(-5px)}to{opacity:1;transform:none}}
  .chispa-pill b{font-size:1rem;font-weight:800;line-height:1.15}.chispa-pill small{font-size:.78rem;opacity:.78;line-height:1.2}.chispa-pill i{font-style:normal;color:#B5DB2E}
  .cel-cargando{animation:cel-carga .18s ease}
  @keyframes cel-carga{50%{transform:scale(.95)}}
  @media (prefers-reduced-motion:reduce){.celebra,.celebra *,.chispa-pill,.chispa-pill *{transition-duration:.01s!important;transition-delay:0s!important;animation:none!important}.chispa-pill{clip-path:none}.chispa-pill *{opacity:1!important}}`;
  const estilo = () => { if (!document.getElementById('celebra-css')) { const s = document.createElement('style'); s.id = 'celebra-css'; s.textContent = CSS; document.head.append(s); } };

  // ---------- Sonido: un acorde suave hecho en el navegador (sin archivos), solo en la fiesta ----------
  let audio;
  function acorde(notas = [659.25, 783.99, 987.77, 1318.5], vol = 0.06) {
    try {
      audio = audio || new (window.AudioContext || window.webkitAudioContext)();
      const t0 = audio.currentTime + 0.02;
      notas.forEach((f, i) => {
        const o = audio.createOscillator(), g = audio.createGain();
        o.type = 'triangle'; o.frequency.value = f;
        g.gain.setValueAtTime(0, t0 + i * 0.075);
        g.gain.linearRampToValueAtTime(vol, t0 + i * 0.075 + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + i * 0.075 + 0.9);
        o.connect(g).connect(audio.destination);
        o.start(t0 + i * 0.075); o.stop(t0 + i * 0.075 + 1);
      });
    } catch { /* sin audio */ }
  }

  // ---------- Confeti en un canvas (física sencilla: gravedad, aire, giro y aleteo) ----------
  // Física por TIEMPO (no por cuadro): se ve igual a 60 Hz, a 120 Hz (iPhone Pro) o a 30 Hz (modo de bajo consumo).
  //  paleta: colores; sobre fondos claros (la app) se usan colores fuertes, porque blanco y pasteles no se ven.
  const VIVOS = ['#3422A8', '#B5DB2E', '#FF5A79', '#FFA51F', '#16B892', '#4F7CFF', '#8B5CF6'];
  function confeti(cv, { ox, oy, cantidad, lluvia = true, maxMs = 5200, paleta = COLORES, fuerza = 1, tam = 1, seguir = null, desdeAbajo = false, zona = null }) {
    // zona: { top, h } → el confeti vive solo en esa franja horizontal de la pantalla (no se sale de ella)
    const ctx = cv.getContext('2d'), dpr = Math.min(2, devicePixelRatio || 1), W = innerWidth, H = zona ? zona.h : innerHeight;
    // tamaño exacto de lo que se ve (en iPhone 100vh es más alto que la pantalla visible y estiraba el dibujo)
    cv.width = W * dpr; cv.height = H * dpr; ctx.scale(dpr, dpr);
    if (cv.classList.contains('chispa-capa')) Object.assign(cv.style, { width: `${W}px`, height: `${H}px`, top: `${zona ? zona.top : 0}px` });
    const pieza = (i, x, y, vx, vy, demora) => ({ x, y, vx, vy, rot: Math.random() * 6.3, vr: (Math.random() - 0.5) * 0.35,
      w: (6 + Math.random() * 7) * tam, h: (3 + Math.random() * 4) * tam, c: paleta[i % paleta.length], punto: Math.random() < 0.25, osc: Math.random() * 6.3, demora });
    // desdeAbajo: explota desde el borde de abajo de la pantalla hacia arriba, con fuerza para llegar alto
    //  (cada papelito apunta a una altura entre la mitad y el borde de arriba de la pantalla)
    const piezas = desdeAbajo
      ? Array.from({ length: cantidad }, (_, i) => { const x = W * (0.5 + (Math.random() - 0.5) * 0.94), alto = H * (zona ? 0.45 + Math.random() * 0.5 : 0.5 + Math.random() * 0.5);
        const vy = -Math.sqrt(2 * 0.32 * alto) * (zona ? 1.04 : 1.3), vx = (W / 2 - x) * 0.004 + (Math.random() - 0.5) * 5;
        return pieza(i, x, H + 16, vx, vy, Math.random() * 200); })
      : Array.from({ length: cantidad }, (_, i) => { const a = -Math.PI / 2 + (Math.random() - 0.5) * 2.4, v = (6 + Math.random() * 11) * fuerza;
        return pieza(i, ox, oy, Math.cos(a) * v, Math.sin(a) * v, Math.random() * 60); });
    if (lluvia) piezas.push(...Array.from({ length: Math.round(cantidad * 0.7) }, (_, i) =>
      pieza(i + 3, Math.random() * W, -20 - Math.random() * 120, (Math.random() - 0.5) * 2, 1 + Math.random() * 2, 500 + Math.random() * 900)));
    const t0 = performance.now();
    let raf = 0, vivo = true, antes = t0;
    const dibujar = (t) => {
      const dt = t - t0, k = Math.min(3, Math.max(0.25, (t - antes) / 16.67)); antes = t;   // k = cuántos "cuadros de 60 Hz" pasaron
      let quedan = 0;
      ctx.clearRect(0, 0, W, H);
      const alfa = dt > maxMs - 450 ? Math.max(0, (maxMs - dt) / 450) : 1;   // se desvanece al final, nunca se corta de golpe
      const o = seguir?.();   // si lo que lo lanzó se mueve (scroll, la lista se acomoda), el confeti se mueve con él
      ctx.save(); if (o) ctx.translate(o.x - ox, o.y - oy);
      for (const p of piezas) {
        if (dt < p.demora) { quedan++; continue; }
        const roce = Math.pow(0.985, k);
        p.vy += (p.vy > 3.2 ? 0.04 : 0.32) * k; p.vx *= roce; p.vy *= roce; p.osc += 0.12 * k;
        p.x += (p.vx + Math.sin(p.osc) * 0.6) * k; p.y += p.vy * k; p.rot += p.vr * k;
        if (p.y < H + 30) quedan++;
        // desde abajo: nacen transparentes en el borde y se ven de a poco en los primeros 90 px (no aparecen de golpe)
        let borde = desdeAbajo ? Math.max(0, Math.min(1, (H - p.y) / (zona ? 40 : 90))) : 1;
        if (zona) borde *= Math.max(0, Math.min(1, p.y / 36));   // en la franja también se desvanecen al acercarse al borde de arriba
        ctx.save(); ctx.globalAlpha = alfa * borde; ctx.translate(p.x, p.y); ctx.rotate(p.rot); ctx.fillStyle = p.c;
        if (p.punto) { ctx.beginPath(); ctx.arc(0, 0, p.h, 0, 6.3); ctx.fill(); }
        else { const q = Math.abs(Math.cos(p.osc)); ctx.fillRect(-p.w / 2, -p.h / 2 * q, p.w, p.h * q + 0.5); }
        ctx.restore();
      }
      ctx.restore();
      if (vivo && quedan && dt < maxMs) raf = requestAnimationFrame(dibujar); else ctx.clearRect(0, 0, W, H);
    };
    raf = requestAnimationFrame(dibujar);
    return () => { vivo = false; cancelAnimationFrame(raf); };
  }
  const centro = (el, def) => { const r = el?.getBoundingClientRect?.(); return r && r.width ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : def; };

  // ---------- FIESTA: corta y casi sin texto (motion design con el isotipo de LoEntrego) ----------
  //  0 ms   el color inunda desde el botón
  //  ~120   la caja (el isotipo, vectorizado en sus 4 piezas) cae
  //  ~400   aterriza: se aplasta, las solapas se abren de golpe, anillo, rayos y confeti desde la caja
  //  ~520   el número sale de adentro de la caja y cuenta; la palabra entra letra por letra
  //  ~2 s   se va sola (o con un toque)
  //  Perillas: CAE (ms de la caída), duracion (tiempo en pantalla).
  const ISO = {   // isotipo de LoEntrego (img/isotipo-*.png) en vector, viewBox 0 0 553 544
    caraIzq: 'M242 534C226 526 197 512 183 505C174 501 159 494 148 488C137 483 124 477 120 474C73 453 10 421 9 419C8 418 8 383 8 300L8 183L11 181C14 180 15 180 43 194C59 203 113 230 163 255C213 280 254 301 255 302C256 303 256 328 256 420L256 536L253 537C252 538 251 538 251 538C251 538 247 536 242 534Z', caraDer: 'M300 536C299 535 299 507 299 417L299 299L302 297C304 295 374 259 387 253C388 253 388 282 388 318L388 382L391 384C393 385 394 385 410 378C434 366 449 358 451 356C453 355 453 350 453 288L454 222L458 219C466 215 501 198 514 193C521 189 529 185 532 184C539 181 544 180 546 182C547 184 548 416 546 419C545 421 508 439 486 450C482 452 470 457 461 462C451 467 443 471 442 471C441 471 437 473 416 484C409 487 401 491 398 492C390 496 378 502 337 522C306 537 303 538 300 536Z', solapaIzq: 'M271 265C264 263 19 141 17 138C15 136 15 136 16 134C17 132 18 131 19 131C20 131 29 126 41 121C74 104 117 85 120 85C121 85 129 88 137 92C146 96 156 101 160 103C164 105 175 110 183 114C192 119 199 122 199 122C200 122 213 128 228 136C244 144 257 150 257 150C258 150 271 156 286 164C302 172 315 178 315 178C316 178 332 186 371 205C377 208 382 211 382 211C382 214 378 216 327 241C281 264 275 267 271 265Z', solapaDer: 'M426 176C417 171 406 166 402 163C385 156 377 152 366 147C321 125 283 107 283 107C282 107 275 104 267 100C243 88 227 81 209 73C179 60 173 57 172 56C172 55 176 53 224 30C236 25 249 18 253 16C257 14 263 11 266 10C270 9 273 7 273 7C274 6 277 6 279 6C284 6 286 7 316 21C322 24 341 33 358 41C446 83 538 131 540 135C541 137 535 141 516 149C496 159 477 168 456 178C449 181 444 184 443 184C443 184 436 180 426 176Z',
  };
  // ---------- La caja en piezas, con solapas que se levantan en 3D (una y después la otra) ----------
  //  Las caras salen del isotipo; cada solapa gira sobre su bisagra real (proyección isométrica del logo),
  //  así se ve cómo se levanta, pasa por el canto y cae hacia afuera mostrando su cara interna.
  //  Perillas: ABRE_A / ABRE_B (grados finales), T_SOL (ms que tarda cada solapa), ENTRE (ms entre una y otra).
  const ABRE_A = 212, ABRE_B = 196, T_SOL = 360, ENTRE = 120;
  const SOL = {   // bisagra (h0→h1), vector de la solapa hacia su borde libre (r) y su largo en 3D (alto) en px del logo
    a: { h0: [15, 136], h1: [275, 267], r: [104, -52], alto: 116 },
    b: { h0: [274, 6], h1: [541, 137], r: [-100, 48], alto: 111 },
  };
  const BOCA = [[15, 136], [274, 6], [541, 137], [275, 267]];   // la boca de la caja (lo que tapan las solapas)
  const pts = (l) => l.map((p) => p.map((v) => v.toFixed(1)).join(',')).join(' ');
  const encoger = (l, d) => { const cx = l.reduce((s, p) => s + p[0], 0) / l.length, cy = l.reduce((s, p) => s + p[1], 0) / l.length;
    return l.map(([x, y]) => { const dx = cx - x, dy = cy - y, n = Math.hypot(dx, dy) || 1; return [x + dx / n * d, y + dy / n * d]; }); };
  function solapa(k, grados) {
    const s = SOL[k], t = grados * Math.PI / 180, c = Math.cos(t), sn = Math.sin(t);
    const v = [s.r[0] * c, s.r[1] * c - s.alto * sn];
    return encoger([s.h0, s.h1, [s.h1[0] + v[0], s.h1[1] + v[1]], [s.h0[0] + v[0], s.h0[1] + v[1]]], 7);
  }
  let idCaja = 0;
  function cajaSVG(clase = '') {
    const id = `cj${++idCaja}`, D = 118, [L, T, R, F] = BOCA;
    const bajo = (p) => [p[0], p[1] + D];
    return `<svg class="${clase}" viewBox="0 0 553 544" aria-hidden="true" data-caja="${id}" style="overflow:visible">
      <defs><clipPath id="${id}-boca"><polygon points="${pts(encoger(BOCA, 6))}"/></clipPath></defs>
      <g class="cj-adentro" opacity="0" clip-path="url(#${id}-boca)">
        <polygon points="${pts(BOCA)}" fill="#6D5FD8"/>
        <polygon points="${pts([L, T, bajo(T), bajo(L)])}" fill="#C9C1FF"/>
        <polygon points="${pts([T, R, bajo(R), bajo(T)])}" fill="#A99EF4"/>
      </g>
      <polygon class="cj-sol cj-b" points="${pts(solapa('b', 0))}" fill="#fff" stroke="#fff" stroke-width="14" stroke-linejoin="round"/>
      <path d="${ISO.caraIzq}" fill="#fff"/><path d="${ISO.caraDer}" fill="#fff"/>
      <polygon class="cj-sol cj-a" points="${pts(solapa('a', 0))}" fill="#fff" stroke="#fff" stroke-width="14" stroke-linejoin="round"/>
    </svg>`;
  }
  const rebote = (k) => { const c1 = 1.5, c3 = c1 + 1; return 1 + c3 * Math.pow(k - 1, 3) + c1 * Math.pow(k - 1, 2); };   // ease-out-back
  // Abre las solapas: la de adelante primero y la de atrás después. Devuelve una promesa al terminar.
  function abrirCaja(svg, { espera = 0, tSol = T_SOL, entre = ENTRE, alAbrir } = {}) {
    const a = svg.querySelector('.cj-a'), b = svg.querySelector('.cj-b'), adentro = svg.querySelector('.cj-adentro');
    if (quieto()) { a.setAttribute('points', pts(solapa('a', ABRE_A))); b.setAttribute('points', pts(solapa('b', ABRE_B))); adentro.setAttribute('opacity', 1); svg.querySelector('defs').after(b); return Promise.resolve(); }
    const t0 = performance.now() + espera;
    let avisado = false;
    return new Promise((ok) => {
      const pinta = (el, k, g) => { el.setAttribute('points', pts(solapa(k, g)));
        const cara = Math.cos(g * Math.PI / 180) < 0 ? '#D9D3FF' : '#fff';   // pasada la vertical se ve su cara interna
        el.setAttribute('fill', cara); el.setAttribute('stroke', cara); };
      const paso = (t) => {
        const ka = Math.max(0, Math.min(1, (t - t0) / tSol)), kb = Math.max(0, Math.min(1, (t - t0 - entre) / tSol));
        const ga = ABRE_A * rebote(ka), gb = ABRE_B * rebote(kb);
        pinta(a, 'a', ga); pinta(b, 'b', gb);
        adentro.setAttribute('opacity', Math.min(1, ka * 3).toFixed(2));
        // la solapa de atrás: encima de la boca mientras está acostada, detrás de la caja cuando ya pasó la vertical
        const detras = gb > 90;
        const defs = svg.querySelector('defs');
        if (detras) { if (b.previousElementSibling !== defs) defs.after(b); } else if (b.previousElementSibling !== adentro) adentro.after(b);
        if (!avisado && ka > 0.35) { avisado = true; alAbrir?.(); }
        if (kb < 1) requestAnimationFrame(paso); else ok();
      };
      requestAnimationFrame(paso);
    });
  }
  const CAE = 300;
  function fiesta(op = {}) {
    estilo();
    document.querySelector('.celebra')?.remove();
    const c = centro(op.desde, { x: innerWidth / 2, y: innerHeight * 0.7 });
    if (op.desde?.classList) { op.desde.classList.add('cel-cargando'); setTimeout(() => op.desde.classList?.remove('cel-cargando'), 200); }
    const dur = op.duracion || 1900, hayNum = op.numero != null, q = quieto();
    const el = document.createElement('div');
    el.className = 'celebra' + (hayNum ? ' con-num' : '');
    el.setAttribute('role', 'status'); el.setAttribute('aria-live', 'assertive');
    el.setAttribute('aria-label', [hayNum ? op.numero : '', op.titulo, op.unidad].filter(Boolean).join(' '));
    el.style.setProperty('--cx', `${c.x}px`); el.style.setProperty('--cy', `${c.y}px`); el.style.setProperty('--dur', `${dur + CAE}ms`);
    const rayos = Array.from({ length: 10 }, (_, i) => { const a = (i / 10) * Math.PI * 2 - Math.PI / 2;
      return `<line x1="${276 + Math.cos(a) * 250}" y1="${272 + Math.sin(a) * 250}" x2="${276 + Math.cos(a) * 340}" y2="${272 + Math.sin(a) * 340}" stroke="${i % 2 ? '#FFFFFF' : '#B5DB2E'}" stroke-width="16" stroke-linecap="round"/>`; }).join('');
    el.innerHTML = `<canvas aria-hidden="true"></canvas>
      <div class="cel-escena" aria-hidden="true">
        <svg viewBox="0 0 553 544">
          <circle class="cel-anillo" cx="276" cy="272" r="230" fill="none" stroke="#B5DB2E" stroke-width="8" opacity="0"/>
          <g class="cel-rayos" opacity="0">${rayos}</g>
        </svg>
        ${cajaSVG('cel-caja')}
        ${hayNum ? `<b class="cel-num">0</b>` : ''}
      </div>
      <h2 class="cel-titulo">${[...String(op.titulo || '¡Listo!')].map((ch) => `<span>${ch === ' ' ? '&nbsp;' : esc(ch)}</span>`).join('')}</h2>
      ${op.unidad ? `<p class="cel-unidad">${esc(op.unidad)}</p>` : ''}
      <span class="celebra-barra" aria-hidden="true"></span>`;
    const $ = (sel) => el.querySelector(sel), $$ = (sel) => [...el.querySelectorAll(sel)];
    const vb = (n, o) => { if (n) { n.style.transformBox = 'view-box'; n.style.transformOrigin = o; } return n; };
    const caja = $('.cel-caja'); caja.style.transformOrigin = '50% 100%';   // se aplasta contra el piso
    vb($('.cel-anillo'), '276px 272px'); vb($('.cel-rayos'), '276px 272px');
    const anim = (n, k, o) => n?.animate(k, { fill: 'forwards', ...o });
    let parar = () => {};
    const timers = [];
    const luego = (ms, fn) => timers.push(setTimeout(fn, ms));

    const aterrizar = () => {
      vibrar([20, 40, 26]);
      if (op.sonido !== false) acorde();
      // squash & stretch al tocar el piso
      anim(caja, [{ transform: 'translateY(0) scale(1.12,.78)' }, { transform: 'translateY(0) scale(.94,1.08)' }, { transform: 'translateY(0) scale(1.02,.98)' }, { transform: 'translateY(0) scale(1)' }],
        { duration: 420, easing: 'cubic-bezier(.3,1.3,.5,1)' });
      // las solapas se levantan: la de adelante y enseguida la de atrás; el confeti sale de la boca de la caja
      abrirCaja(caja, { espera: 70, alAbrir: () => { if (!q) { const r = caja.getBoundingClientRect();
        parar = confeti(el.querySelector('canvas'), { ox: r.left + r.width / 2, oy: r.top + r.height * 0.25, cantidad: Math.min(170, Math.round(innerWidth / 4.5)), lluvia: false, maxMs: 2200 }); } } });
      anim($('.cel-anillo'), [{ opacity: .95, transform: 'scale(.5)' }, { opacity: 0, transform: 'scale(1.5)' }], { duration: 600, easing: 'cubic-bezier(.2,.7,.3,1)' });
      anim($('.cel-rayos'), [{ opacity: 1, transform: 'scale(.55)' }, { opacity: 0, transform: 'scale(1.1)' }], { duration: 480, easing: 'cubic-bezier(.2,.8,.3,1)' });
      if (hayNum) {
        // el número sale de adentro de la caja
        const num = $('.cel-num'), meta = Number(op.numero) || 0;
        anim(num, [{ opacity: 0, transform: 'translateY(95%) scale(.3)' }, { opacity: 1, transform: 'translateY(-8%) scale(1.1)' }, { opacity: 1, transform: 'translateY(0) scale(1)' }], { duration: 520, delay: 260, easing: 'cubic-bezier(.3,1.5,.5,1)' });
        const t0 = performance.now() + 260, d = Math.min(480, 200 + meta * 40);
        let ultimo = 0;
        const paso = (t) => { const k = Math.max(0, Math.min(1, (t - t0) / d)), v = Math.round(meta * (1 - Math.pow(1 - k, 3)));
          num.textContent = String(v); if (v !== ultimo && meta <= 12) { vibrar(6); ultimo = v; } if (k < 1) requestAnimationFrame(paso); };
        requestAnimationFrame(paso);
      }
      $$('.cel-titulo span').forEach((sp, i) => anim(sp, [{ opacity: 0, transform: 'translateY(.55em) scale(.7)' }, { opacity: 1, transform: 'translateY(-.06em) scale(1.05)' }, { opacity: 1, transform: 'none' }],
        { duration: 420, delay: 120 + i * 24, easing: 'cubic-bezier(.3,1.5,.5,1)' }));
      anim($('.cel-unidad'), [{ opacity: 0, transform: 'translateY(5px)' }, { opacity: 1, transform: 'none' }], { duration: 320, delay: 330, easing: 'ease-out' });
    };

    setTimeout(() => {
      document.body.append(el);
      requestAnimationFrame(() => el.classList.add('activa'));
      if (q) { luego(0, aterrizar); return; }
      // la caja cae desde arriba con aceleración (gravedad) y aterriza
      anim(caja, [{ transform: 'translateY(-420px) scale(.9,1.08)', opacity: 0 }, { transform: 'translateY(-420px) scale(.9,1.08)', opacity: 1, offset: .05 }, { transform: 'translateY(0) scale(.92,1.08)', opacity: 1 }],
        { duration: CAE, delay: 120, easing: 'cubic-bezier(.55,0,1,.45)' });
      luego(120 + CAE, aterrizar);
    }, q ? 0 : 90);

    return new Promise((resolve) => {
      let hecho = false;
      const tecla = (e) => { if (e.key === 'Escape' || e.key === 'Enter') cerrar(); };
      const cerrar = () => {
        if (hecho) return; hecho = true; parar(); timers.forEach(clearTimeout); removeEventListener('keydown', tecla);
        el.classList.remove('activa'); el.classList.add('saliendo');
        setTimeout(() => { el.remove(); resolve(); }, 320);
      };
      el.addEventListener('click', cerrar);
      addEventListener('keydown', tecla);
      setTimeout(cerrar, dur + (q ? 0 : 120 + CAE));
    });
  }

  // ---------- CHISPA: corta y sin bloquear (para lo rutinario) ----------
  //  Una ventanita que nace de arriba hacia abajo pegada a un elemento real de la página (ancla): en cada cuadro
  //  lee dónde está ese elemento y se mueve con él (scroll, la lista que se reacomoda, una hoja que se anima).
  //  lado: 'centro' (un poco más abajo del centro del ancla), 'abajo' (debajo del ancla) o 'arriba' (encima del ancla).
  //  Perillas: FIN (ms en pantalla antes de recogerse), BAJA (px bajo el centro), SEP (px de separación arriba/abajo).
  const FIN = 950, BAJA = 6, SEP = 10, CONFETI = 110;
  function chispa(op = {}) {
    estilo();
    document.querySelectorAll('.chispa-pill').forEach((x) => x.remove());
    const ancla = op.desde, lado = op.lado || 'centro';
    const pill = document.createElement('div');
    pill.className = 'chispa-pill'; pill.setAttribute('role', 'status');
    pill.style.setProperty('--fin', `${FIN}ms`);
    pill.innerHTML = `${cajaSVG('chi-caja')}<span class="chi-txt"><b>${op.texto || '¡Listo!'}</b>${op.sub ? `<small>${esc(op.sub)}</small>` : ''}</span>`;
    document.body.append(pill);
    // dónde va según el ancla AHORA (si el ancla ya no está en la página, se queda donde iba)
    let ultimo = { x: innerWidth / 2, y: innerHeight / 2 };
    // banda: la ventanita va centrada dentro de una franja de abajo de la pantalla y el confeti no sale de esa franja.
    //  Perillas: BANDA_PCT (alto de la franja según la pantalla), BANDA_MIN / BANDA_MAX (px).
    const BANDA_PCT = 0.3, BANDA_MIN = 170, BANDA_MAX = 300;
    const banda = () => { const h = Math.round(Math.min(BANDA_MAX, Math.max(BANDA_MIN, innerHeight * BANDA_PCT))); return { top: innerHeight - h, h }; };
    const donde = () => {
      if (op.banda) { const b = banda(), alto = pill.offsetHeight || 56; return (ultimo = { x: innerWidth / 2, y: b.top + (b.h - alto) / 2 }); }
      const r = ancla?.isConnected === false ? null : ancla?.getBoundingClientRect?.();
      if (r && (r.width || r.height || ancla?.isConnected === undefined)) {
        const alto = pill.offsetHeight || 56;
        const y = lado === 'arriba' ? r.top - alto - SEP : lado === 'abajo' ? r.bottom + SEP : r.top + r.height / 2 + BAJA;
        const cx = op.centrarEn?.getBoundingClientRect?.();   // centrado en esta zona (la lista, la pantalla) y no al costado del ancla
        const x = cx && cx.width ? cx.left + cx.width / 2 : r.left + r.width / 2, media = Math.min(innerWidth / 2 - 8, (pill.offsetWidth || 240) / 2 + 8);
        ultimo = { x: Math.min(innerWidth - media, Math.max(media, x)), y: Math.min(innerHeight - alto - 8, Math.max(8, y)) };
      }
      return ultimo;
    };
    let vivo = true;
    const mover = () => { if (!vivo) return; const d = donde(); pill.style.setProperty('--px', `${d.x}px`); pill.style.setProperty('--py', `${d.y}px`); requestAnimationFrame(mover); };
    mover();
    const caja = pill.querySelector('.chi-caja');
    vibrar(12);
    abrirCaja(caja, { espera: 170, tSol: 230, entre: 70, alAbrir: () => {
      vibrar([10, 30, 14]);
      if (quieto()) return;
      // el confeti explota desde abajo de la pantalla hacia arriba (detrás de la ventanita)
      const capa = document.createElement('canvas');
      capa.className = 'chispa-capa'; capa.setAttribute('aria-hidden', 'true');
      document.body.append(capa);
      confeti(capa, { cantidad: op.banda ? Math.round(Math.min(170, Math.max(90, innerWidth / 8))) : CONFETI, lluvia: false, desdeAbajo: true, maxMs: op.banda ? 1600 : 1900, paleta: VIVOS, tam: op.banda ? 1.25 : 1.3, zona: op.banda ? banda() : null });
      setTimeout(() => capa.remove(), 2000);
    } });
    setTimeout(() => { vivo = false; pill.remove(); }, FIN + 240);
  }

  window.Celebra = { fiesta, chispa, acorde };
})();
