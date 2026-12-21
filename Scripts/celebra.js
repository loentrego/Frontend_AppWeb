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
   API:  Celebra.fiesta({ desde, numero, unidad, titulo, duracion }) → Promise (al cerrarse; casi sin texto: número + una palabra)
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
  .celebra.saliendo{clip-path:circle(150vmax at var(--cx) var(--cy));opacity:0;transform:scale(1.04);transition:opacity .35s ease,transform .35s ease}
  .celebra canvas{position:absolute;inset:0;width:100%;height:100%;pointer-events:none}
  .cel-escena{position:relative;width:min(340px,84vw);aspect-ratio:1;margin-bottom:-18px}
  .cel-escena svg{position:absolute;inset:0;width:100%;height:100%;overflow:visible}
  .cel-num{position:absolute;inset:0;display:grid;place-items:center;font-size:clamp(5.5rem,24vw,8.5rem);font-weight:800;line-height:1;color:#B5DB2E;font-variant-numeric:tabular-nums;
    text-shadow:0 14px 44px rgba(181,219,46,.4);opacity:0;transform:scale(.2)}
  .cel-titulo{margin:0;font-size:clamp(2.1rem,8vw,3.2rem);font-weight:800;letter-spacing:-.02em;line-height:1;text-align:center;white-space:nowrap}
  .cel-titulo span{display:inline-block;opacity:0;transform:translateY(.6em) scale(.7)}
  .cel-unidad{margin:2px 0 0;font-size:1rem;font-weight:600;letter-spacing:.02em;color:rgba(255,255,255,.75);opacity:0;text-align:center}
  .celebra-barra{position:absolute;left:0;bottom:0;height:3px;width:100%;background:#B5DB2E;transform-origin:left;transform:scaleX(0);opacity:.6}
  .celebra.activa .celebra-barra{animation:cel-barra var(--dur,2.8s) linear forwards}
  @keyframes cel-barra{to{transform:scaleX(1)}}
  .chispa-capa{position:fixed;inset:0;z-index:2147482000;pointer-events:none}
  .chispa-pill{position:fixed;z-index:2147482001;left:var(--px);top:var(--py);transform:translate(-50%,-50%);display:flex;flex-direction:column;align-items:center;gap:2px;padding:10px 18px;border-radius:18px;
    background:#3422A8;color:#fff;font-family:'Outfit','Inter',system-ui,sans-serif;box-shadow:0 18px 40px -16px rgba(30,22,112,.8);pointer-events:none;animation:chispa-sube 1.9s cubic-bezier(.2,.8,.3,1) forwards;white-space:nowrap}
  .chispa-pill b{font-size:1rem;font-weight:800}.chispa-pill small{font-size:.78rem;opacity:.8}.chispa-pill i{font-style:normal;color:#B5DB2E}
  @keyframes chispa-sube{0%{opacity:0;transform:translate(-50%,-30%) scale(.7)}15%{opacity:1;transform:translate(-50%,-90%) scale(1.04)}25%{transform:translate(-50%,-95%) scale(1)}80%{opacity:1;transform:translate(-50%,-140%)}100%{opacity:0;transform:translate(-50%,-170%)}}
  .cel-cargando{animation:cel-carga .18s ease}
  @keyframes cel-carga{50%{transform:scale(.95)}}
  @media (prefers-reduced-motion:reduce){.celebra,.celebra *,.chispa-pill{transition-duration:.01s!important;transition-delay:0s!important;animation:none!important}.chispa-pill{opacity:1}}`;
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
  function confeti(cv, { ox, oy, cantidad, lluvia = true, maxMs = 5200 }) {
    const ctx = cv.getContext('2d'), dpr = Math.min(2, devicePixelRatio || 1), W = innerWidth, H = innerHeight;
    cv.width = W * dpr; cv.height = H * dpr; ctx.scale(dpr, dpr);
    const pieza = (i, x, y, vx, vy, demora) => ({ x, y, vx, vy, rot: Math.random() * 6.3, vr: (Math.random() - 0.5) * 0.35,
      w: 6 + Math.random() * 7, h: 3 + Math.random() * 4, c: COLORES[i % COLORES.length], punto: Math.random() < 0.25, osc: Math.random() * 6.3, demora });
    const piezas = Array.from({ length: cantidad }, (_, i) => { const a = -Math.PI / 2 + (Math.random() - 0.5) * 1.9, v = 8 + Math.random() * 13;
      return pieza(i, ox, oy, Math.cos(a) * v, Math.sin(a) * v, Math.random() * 90); });
    if (lluvia) piezas.push(...Array.from({ length: Math.round(cantidad * 0.7) }, (_, i) =>
      pieza(i + 3, Math.random() * W, -20 - Math.random() * 120, (Math.random() - 0.5) * 2, 1 + Math.random() * 2, 500 + Math.random() * 900)));
    const t0 = performance.now();
    let raf = 0, vivo = true;
    const dibujar = (t) => {
      const dt = t - t0; let quedan = 0;
      ctx.clearRect(0, 0, W, H);
      for (const p of piezas) {
        if (dt < p.demora) { quedan++; continue; }
        p.vy += p.vy > 3.2 ? 0.04 : 0.32; p.vx *= 0.985; p.vy *= 0.985; p.osc += 0.12;
        p.x += p.vx + Math.sin(p.osc) * 0.6; p.y += p.vy; p.rot += p.vr;
        if (p.y < H + 30) quedan++;
        ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot); ctx.fillStyle = p.c;
        if (p.punto) { ctx.beginPath(); ctx.arc(0, 0, p.h, 0, 6.3); ctx.fill(); }
        else { const k = Math.abs(Math.cos(p.osc)); ctx.fillRect(-p.w / 2, -p.h / 2 * k, p.w, p.h * k + 0.5); }
        ctx.restore();
      }
      if (vivo && quedan && dt < maxMs) raf = requestAnimationFrame(dibujar); else ctx.clearRect(0, 0, W, H);
    };
    raf = requestAnimationFrame(dibujar);
    return () => { vivo = false; cancelAnimationFrame(raf); };
  }
  const centro = (el, def) => { const r = el?.getBoundingClientRect?.(); return r && r.width ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : def; };

  // ---------- FIESTA: pantalla completa, casi sin texto (motion design) ----------
  //  1) el color inunda desde el botón · 2) una ruta punteada se dibuja y un cometa lima la recorre (el viaje del pedido)
  //  3) llega a la caja de LoEntrego: la caja se aplasta y rebota, salen anillos, rayos y confeti
  //  4) si hay número, la caja se vuelve el número; abajo, una sola palabra que entra letra por letra.
  //  Perillas: duracion (total), VIAJE (ms del cometa), RUTA (forma del camino).
  const RUTA = 'M 34 372 C 96 352 66 282 128 262 C 200 240 250 318 296 268 C 330 232 266 196 200 200';
  const VIAJE = 820;
  const CAJA = `<g class="cel-caja" transform="translate(200 200) scale(1.45)">
      <g class="cel-caja-in">
        <path d="M0 -46 L40 -23 L0 0 L-40 -23 Z" fill="#B5DB2E"/>
        <path d="M-40 -23 L0 0 L0 46 L-40 23 Z" fill="#FFFFFF"/>
        <path d="M40 -23 L0 0 L0 46 L40 23 Z" fill="#C3B9FF"/>
        <path d="M-20 -34.5 L20 -11.5" stroke="#3422A8" stroke-width="5" stroke-linecap="round" opacity=".55"/>
      </g></g>`;
  function fiesta(op = {}) {
    estilo();
    document.querySelector('.celebra')?.remove();
    const c = centro(op.desde, { x: innerWidth / 2, y: innerHeight * 0.7 });
    if (op.desde?.classList) { op.desde.classList.add('cel-cargando'); setTimeout(() => op.desde.classList?.remove('cel-cargando'), 200); }
    const dur = op.duracion || 2900, hayNum = op.numero != null, q = quieto();
    const el = document.createElement('div');
    el.className = 'celebra';
    el.setAttribute('role', 'status'); el.setAttribute('aria-live', 'assertive');
    el.setAttribute('aria-label', [hayNum ? op.numero : '', op.titulo, op.unidad].filter(Boolean).join(' '));
    el.style.setProperty('--cx', `${c.x}px`); el.style.setProperty('--cy', `${c.y}px`); el.style.setProperty('--dur', `${dur}ms`);
    const rayos = Array.from({ length: 12 }, (_, i) => { const a = (i / 12) * Math.PI * 2;
      return `<line x1="${200 + Math.cos(a) * 96}" y1="${200 + Math.sin(a) * 96}" x2="${200 + Math.cos(a) * 150}" y2="${200 + Math.sin(a) * 150}" stroke="${i % 2 ? '#FFFFFF' : '#B5DB2E'}" stroke-width="6" stroke-linecap="round" class="cel-rayo"/>`; }).join('');
    el.innerHTML = `<canvas aria-hidden="true"></canvas>
      <div class="cel-escena" aria-hidden="true">
        <svg viewBox="0 0 400 400">
          <path class="cel-fondo" d="${RUTA}" fill="none" stroke="rgba(255,255,255,.22)" stroke-width="5" stroke-linecap="round" stroke-dasharray="2 14"/>
          <path class="cel-traza" d="${RUTA}" fill="none" stroke="#B5DB2E" stroke-width="6" stroke-linecap="round"/>
          <circle class="cel-anillo" cx="200" cy="200" r="80" fill="none" stroke="#B5DB2E" stroke-width="3" opacity="0"/>
          <circle class="cel-anillo" cx="200" cy="200" r="80" fill="none" stroke="#FFFFFF" stroke-width="2" opacity="0"/>
          <g class="cel-rayos" opacity="0">${rayos}</g>
          ${CAJA}
          <g class="cel-cometa"><circle r="20" fill="#B5DB2E" opacity=".25"/><circle r="9" fill="#B5DB2E"/></g>
        </svg>
        ${hayNum ? `<b class="cel-num">0</b>` : ''}
      </div>
      <h2 class="cel-titulo">${[...String(op.titulo || '¡Listo!')].map((ch, i) => `<span style="--i:${i}">${ch === ' ' ? '&nbsp;' : esc(ch)}</span>`).join('')}</h2>
      ${op.unidad ? `<p class="cel-unidad">${esc(op.unidad)}</p>` : ''}
      <span class="celebra-barra" aria-hidden="true"></span>`;
    const $ = (sel) => el.querySelector(sel), $$ = (sel) => [...el.querySelectorAll(sel)];
    const traza = $('.cel-traza'), cometa = $('.cel-cometa'), caja = $('.cel-caja-in');
    const largo = traza.getTotalLength();
    traza.style.strokeDasharray = `${largo}`; traza.style.strokeDashoffset = `${largo}`;
    caja.style.transformOrigin = '0px 0px'; caja.style.transformBox = 'view-box';
    let parar = () => {};
    const timers = [];
    const luego = (ms, fn) => timers.push(setTimeout(fn, ms));
    const anim = (n, k, o) => n?.animate(k, { fill: 'forwards', ...o });

    // La llegada: la caja rebota, anillos, rayos, confeti desde la caja, vibración y el acorde
    const llegar = () => {
      vibrar([22, 50, 30]);
      if (op.sonido !== false) acorde();
      anim(caja, [{ transform: 'scale(1)' }, { transform: 'scale(1.35,.7)' }, { transform: 'scale(.86,1.2)' }, { transform: 'scale(1.06,.96)' }, { transform: 'scale(1)' }], { duration: 520, easing: 'cubic-bezier(.3,1.4,.5,1)' });
      $$('.cel-anillo').forEach((r, i) => anim(r, [{ opacity: .9, transform: 'scale(.6)' }, { opacity: 0, transform: 'scale(2.6)' }], { duration: 900, delay: i * 140, easing: 'cubic-bezier(.2,.7,.3,1)' }));
      $$('.cel-anillo').forEach((r) => { r.style.transformOrigin = '200px 200px'; r.style.transformBox = 'view-box'; });
      const ry = $('.cel-rayos'); ry.style.transformOrigin = '200px 200px'; ry.style.transformBox = 'view-box';
      anim(ry, [{ opacity: 1, transform: 'scale(.6) rotate(0deg)' }, { opacity: 0, transform: 'scale(1.35) rotate(18deg)' }], { duration: 620, easing: 'cubic-bezier(.2,.8,.3,1)' });
      anim(cometa, [{ opacity: 1 }, { opacity: 0 }], { duration: 160 });
      // la ruta ya cumplió: se apaga para que quede limpio el número y la palabra
      anim(traza, [{ opacity: 1 }, { opacity: 0 }], { duration: 700, delay: 250 });
      anim($('.cel-fondo'), [{ opacity: 1 }, { opacity: 0 }], { duration: 700, delay: 250 });
      if (!q) { const r = $('.cel-escena').getBoundingClientRect(); parar = confeti(el.querySelector('canvas'), { ox: r.left + r.width / 2, oy: r.top + r.height / 2, cantidad: Math.min(150, Math.round(innerWidth / 6)) }); }
      // con número: la caja se encoge y el número sale de ella contando
      if (hayNum) {
        luego(260, () => {
          anim(caja, [{ transform: 'scale(1)', opacity: 1 }, { transform: 'scale(.2) rotate(-25deg)', opacity: 0 }], { duration: 260, easing: 'cubic-bezier(.5,0,.8,.3)' });
          const num = $('.cel-num'), meta = Number(op.numero) || 0;
          anim(num, [{ opacity: 0, transform: 'scale(.2)' }, { opacity: 1, transform: 'scale(1.12)' }, { opacity: 1, transform: 'scale(1)' }], { duration: 620, delay: 120, easing: 'cubic-bezier(.3,1.5,.5,1)' });
          const t0 = performance.now() + 120, d = Math.min(900, 280 + meta * 90);
          let ultimo = 0;
          const paso = (t) => { const k = Math.max(0, Math.min(1, (t - t0) / d)), v = Math.round(meta * (1 - Math.pow(1 - k, 3)));
            num.textContent = String(v); if (v !== ultimo && meta <= 20) { vibrar(7); ultimo = v; } if (k < 1) requestAnimationFrame(paso); };
          requestAnimationFrame(paso);
        });
      } else {
        // sin número, la caja se queda flotando suave
        luego(560, () => caja.animate([{ transform: 'translateY(0)' }, { transform: 'translateY(-7px)' }, { transform: 'translateY(0)' }], { duration: 1400, iterations: Infinity, easing: 'ease-in-out' }));
      }
      // la palabra, letra por letra con resorte; luego la línea chiquita
      $$('.cel-titulo span').forEach((sp, i) => anim(sp, [{ opacity: 0, transform: 'translateY(.6em) scale(.7)' }, { opacity: 1, transform: 'translateY(-.08em) scale(1.06)' }, { opacity: 1, transform: 'none' }],
        { duration: 520, delay: 240 + i * 38, easing: 'cubic-bezier(.3,1.5,.5,1)' }));
      anim($('.cel-unidad'), [{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }], { duration: 400, delay: 520, easing: 'ease-out' });
    };

    setTimeout(() => {
      document.body.append(el);
      requestAnimationFrame(() => el.classList.add('activa'));
      vibrar(14);
      if (q) { traza.style.strokeDashoffset = '0'; cometa.style.display = 'none'; luego(0, llegar); return; }
      // el viaje: la ruta se dibuja y el cometa la recorre (posición calculada sobre el camino, con aceleración)
      const t0 = performance.now() + 260;
      const viaje = (t) => {
        const k = Math.max(0, Math.min(1, (t - t0) / VIAJE)), e = k < 1 ? 1 - Math.pow(1 - k, 2.2) * (1 - k * 0.0) : 1;
        const ease = k * k * (3 - 2 * k) * 0.35 + Math.pow(k, 2.2) * 0.65;   // arranca suave y acelera al llegar
        const pt = traza.getPointAtLength(largo * ease);
        cometa.setAttribute('transform', `translate(${pt.x} ${pt.y})`);
        traza.style.strokeDashoffset = `${largo * (1 - ease)}`;
        if (k < 1) requestAnimationFrame(viaje); else llegar();
        return e;
      };
      requestAnimationFrame(viaje);
    }, q ? 0 : 150);

    return new Promise((resolve) => {
      let hecho = false;
      const tecla = (e) => { if (e.key === 'Escape' || e.key === 'Enter') cerrar(); };
      const cerrar = () => {
        if (hecho) return; hecho = true; parar(); timers.forEach(clearTimeout); removeEventListener('keydown', tecla);
        el.classList.remove('activa'); el.classList.add('saliendo');
        setTimeout(() => { el.remove(); resolve(); }, 380);
      };
      el.addEventListener('click', cerrar);
      addEventListener('keydown', tecla);
      setTimeout(cerrar, dur + 160 + (q ? 0 : VIAJE));
    });
  }

  // ---------- CHISPA: corta y sin bloquear (para lo rutinario) ----------
  function chispa(op = {}) {
    estilo();
    const c = centro(op.desde, { x: innerWidth / 2, y: innerHeight / 2 });
    vibrar([12, 40, 18]);
    if (!quieto()) {
      const capa = document.createElement('canvas');
      capa.className = 'chispa-capa'; capa.setAttribute('aria-hidden', 'true');
      document.body.append(capa);
      confeti(capa, { ox: c.x, oy: c.y, cantidad: 46, lluvia: false, maxMs: 1600 });
      setTimeout(() => capa.remove(), 1700);
    }
    if (op.texto) {
      const pill = document.createElement('div');
      pill.className = 'chispa-pill'; pill.setAttribute('role', 'status');
      pill.style.setProperty('--px', `${Math.min(innerWidth - 120, Math.max(120, c.x))}px`); pill.style.setProperty('--py', `${c.y}px`);
      pill.innerHTML = `<b>${op.texto}</b>${op.sub ? `<small>${op.sub}</small>` : ''}`;
      document.body.append(pill);
      setTimeout(() => pill.remove(), 2000);
    }
  }

  window.Celebra = { fiesta, chispa, acorde };
})();
