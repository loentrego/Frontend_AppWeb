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
   API:  Celebra.fiesta({ desde, numero, unidad, kicker, titulo, sub, boton, duracion }) → Promise (al cerrarse)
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
  .celebra{position:fixed;inset:0;z-index:2147483000;display:grid;place-items:center;padding:32px;color:#fff;cursor:pointer;font-family:'Outfit','Inter',system-ui,sans-serif;
    background:radial-gradient(120% 80% at 50% 0%,#4A36D6 0%,#3422A8 45%,#1E1670 100%);clip-path:circle(0 at var(--cx) var(--cy));transition:clip-path .75s cubic-bezier(.7,0,.2,1)}
  .celebra.activa{clip-path:circle(150vmax at var(--cx) var(--cy))}
  .celebra.saliendo{clip-path:circle(150vmax at var(--cx) var(--cy));opacity:0;transform:scale(1.03);transition:opacity .4s ease,transform .4s ease}
  .celebra canvas{position:absolute;inset:0;width:100%;height:100%;pointer-events:none}
  .celebra-cont{position:relative;display:grid;justify-items:center;gap:10px;text-align:center;max-width:540px}
  .celebra-anillo{position:absolute;left:50%;top:38%;width:260px;height:260px;margin:-130px 0 0 -130px;border-radius:50%;border:2px solid rgba(181,219,46,.5);opacity:0;pointer-events:none}
  .celebra.activa .celebra-anillo{animation:cel-anillo 1.6s .55s cubic-bezier(.2,.7,.3,1) 2}
  @keyframes cel-anillo{0%{transform:scale(.4);opacity:.8}100%{transform:scale(1.6);opacity:0}}
  .celebra-kicker{font-size:12px;font-weight:800;letter-spacing:.14em;text-transform:uppercase;color:#B5DB2E;opacity:0;transform:translateY(8px);transition:all .4s .45s ease}
  .celebra-cifra{display:flex;align-items:baseline;gap:10px;opacity:0;transform:scale(.6);transition:opacity .3s .3s ease,transform .6s .3s cubic-bezier(.34,1.7,.5,1)}
  .celebra-num{font-size:clamp(5rem,18vw,9rem);font-weight:800;line-height:.9;color:#B5DB2E;font-variant-numeric:tabular-nums;text-shadow:0 18px 50px rgba(181,219,46,.35)}
  .celebra-num.llego{animation:cel-pop .45s cubic-bezier(.34,1.8,.5,1)}
  @keyframes cel-pop{40%{transform:scale(1.14)}}
  .celebra-unidad{font-size:clamp(1rem,3.4vw,1.4rem);font-weight:700;opacity:.85}
  .celebra-titulo{margin:0;font-size:clamp(2rem,7vw,3.2rem);font-weight:800;line-height:1.05;letter-spacing:-.02em}
  .celebra-titulo span{display:inline-block;opacity:0;transform:translateY(28px) rotate(4deg);transition:opacity .35s ease,transform .6s cubic-bezier(.34,1.6,.5,1);transition-delay:calc(.55s + var(--i)*.07s)}
  .celebra-sub{margin:0;max-width:36ch;font-size:1.02rem;line-height:1.45;opacity:0;transition:opacity .5s .95s ease;color:rgba(255,255,255,.84)}
  .celebra-btn{margin-top:14px;min-width:200px;min-height:52px;padding:0 28px;border:0;border-radius:999px;background:#B5DB2E;color:#1A2400;font:inherit;font-weight:800;font-size:1rem;cursor:pointer;
    opacity:0;transform:translateY(14px);transition:opacity .4s 1.1s ease,transform .5s 1.1s cubic-bezier(.34,1.6,.5,1);box-shadow:0 16px 34px -14px rgba(181,219,46,.8)}
  .celebra.activa .celebra-kicker,.celebra.activa .celebra-sub,.celebra.activa .celebra-btn,.celebra.activa .celebra-cifra,.celebra.activa .celebra-titulo span{opacity:1;transform:none}
  .celebra-barra{position:absolute;left:0;bottom:0;height:3px;width:100%;background:#B5DB2E;transform-origin:left;transform:scaleX(0);opacity:.7}
  .celebra.activa .celebra-barra{animation:cel-barra var(--dur,3.6s) linear forwards}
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

  // ---------- FIESTA: pantalla completa ----------
  function fiesta(op = {}) {
    estilo();
    document.querySelector('.celebra')?.remove();
    const c = centro(op.desde, { x: innerWidth / 2, y: innerHeight * 0.7 });
    if (op.desde?.classList) { op.desde.classList.add('cel-cargando'); setTimeout(() => op.desde.classList?.remove('cel-cargando'), 200); }
    const dur = op.duracion || 3600;
    const el = document.createElement('div');
    el.className = 'celebra';
    el.setAttribute('role', 'status'); el.setAttribute('aria-live', 'assertive');
    el.style.setProperty('--cx', `${c.x}px`); el.style.setProperty('--cy', `${c.y}px`); el.style.setProperty('--dur', `${dur}ms`);
    el.innerHTML = `<canvas aria-hidden="true"></canvas><span class="celebra-anillo" aria-hidden="true"></span>
      <div class="celebra-cont">
        ${op.kicker ? `<span class="celebra-kicker">${esc(op.kicker)}</span>` : ''}
        ${op.numero != null ? `<div class="celebra-cifra"><b class="celebra-num">0</b><span class="celebra-unidad">${esc(op.unidad || '')}</span></div>` : ''}
        <h2 class="celebra-titulo">${String(op.titulo || '¡Listo!').split(' ').map((w, i) => `<span style="--i:${i}">${esc(w)}</span>`).join(' ')}</h2>
        ${op.sub ? `<p class="celebra-sub">${esc(op.sub)}</p>` : ''}
        <button type="button" class="celebra-btn">${esc(op.boton || 'Seguir')}</button>
      </div><span class="celebra-barra" aria-hidden="true"></span>`;
    // la fiesta empieza un instante después de que el botón "se carga": anticipación → alivio
    setTimeout(() => {
      document.body.append(el);
      requestAnimationFrame(() => el.classList.add('activa'));
      vibrar([18, 60, 18, 60, 40]);
      if (op.sonido !== false) setTimeout(() => acorde(), 380);
    }, quieto() ? 0 : 160);

    const num = el.querySelector('.celebra-num'), meta = Number(op.numero) || 0;
    if (num) {
      if (quieto() || meta <= 0) num.textContent = String(meta);
      else {
        const t0 = performance.now() + 520, d = Math.min(1100, 300 + meta * 120);
        let ultimo = 0;
        const paso = (t) => {
          const k = Math.max(0, Math.min(1, (t - t0) / d)), v = Math.round(meta * (1 - Math.pow(1 - k, 3)));
          num.textContent = String(v);
          if (v !== ultimo && meta <= 20) { vibrar(8); ultimo = v; }
          if (k < 1) requestAnimationFrame(paso); else num.classList.add('llego');
        };
        requestAnimationFrame(paso);
      }
    }
    let parar = () => {};
    if (!quieto()) setTimeout(() => { parar = confeti(el.querySelector('canvas'), { ox: c.x, oy: c.y, cantidad: Math.min(160, Math.round(innerWidth / 6)) }); }, 200);

    return new Promise((resolve) => {
      let hecho = false;
      const tecla = (e) => { if (e.key === 'Escape' || e.key === 'Enter') cerrar(); };
      const cerrar = () => {
        if (hecho) return; hecho = true; parar(); removeEventListener('keydown', tecla);
        el.classList.remove('activa'); el.classList.add('saliendo');
        setTimeout(() => { el.remove(); resolve(); }, 420);
      };
      el.addEventListener('click', cerrar);
      addEventListener('keydown', tecla);
      setTimeout(cerrar, dur + 160);
      setTimeout(() => el.querySelector('.celebra-btn')?.focus({ preventScroll: true }), 700);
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
