// ============ PANEL DEL COMERCIO ============
// Usa el núcleo compartido (Scripts-app.js → window.LE).
(() => {
  'use strict';
  const { $, $$, initials, formatGuia, ZONAS, ZONAS_LISTAS, ESTADOS, FINALES, MOTIVOS, REAL, money, parseMoney, formatPhone, isPhoneCO, escapeHTML, fechaEntrega, fechaTxt,
          store, statusPill, trackHTML, timelineHTML, toast, openSheet, closeSheet, on } = window.LE;

  // La lista muestra lo creado hoy. Lo de días anteriores sin entregar va en un renglón plegado;
  // lo entregado y lo cerrado en otra jornada está en Mi cuenta → Historial.
  const esDeHoy = (o) => o.de_hoy !== false;
  const sinEntregar = (o) => !esDeHoy(o) && !FINALES.includes(o.estado);

  // Guías en blanco y negro o a color: se recuerda en este dispositivo
  const K_VERSION = 'loentrego-guia-version';
  let version = 'tinta';
  try { if (localStorage.getItem(K_VERSION) === 'color') version = 'color'; } catch { /* modo privado */ }
  // Selector mínimo pegado al botón de descarga: un solo pulgar que se desliza entre B/N y Color
  const versionHTML = () => `<div class="tinta-switch" role="radiogroup" aria-label="Color de la guía" data-v="${version}">
      <span class="tinta-pulgar" aria-hidden="true"></span>
      ${[['tinta', 'B/N', 'Blanco y negro'], ['color', 'Color', 'A color']].map(([v, t, largo]) => `<button type="button" role="radio" aria-checked="${v === version}" aria-label="${largo}" title="${largo}" data-action="guia-version" data-version="${v}"><i class="muestra muestra-${v}" aria-hidden="true"></i><span>${t}</span></button>`).join('')}
    </div>`;
  const ICONO_BAJAR = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4v11M7 11l5 5 5-5M5 20h14"/></svg>';
  const ICONO_IMPRIMIR = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 9V3.5h10V9"/><rect x="3" y="9" width="18" height="8" rx="2.2"/><path d="M7 14h10v6.5H7z"/><circle cx="17.5" cy="12" r=".6" fill="currentColor"/></svg>';
  let currentId = null;

  // ---------- Render ----------
  function orderItemHTML(o, conFecha = false) {
    const cobro = o.cobro > 0
      ? `<span class="order-amount">${money(o.cobro)}</span>`
      : `<span class="order-amount paid">Pagado</span>`;
    return `
      <li>
        <button type="button" class="order-item" data-action="open-order" data-id="${o.id}" data-estado="${o.estado}" aria-haspopup="dialog">
          <span class="order-info">
            <span class="order-name">${escapeHTML(o.nombre)}</span>
            <span class="order-sub">${escapeHTML(o.direccion)}${ZONAS[o.zona] ? ' · ' + ZONAS[o.zona].nombre : ''}</span>
            ${conFecha && (o.jornada || o.creado) ? `<span class="order-fecha">Del ${o.jornada ? corto(o.jornada) : fechaTxt(new Date(o.creado))}</span>` : ''}
          </span>
          <span class="order-side">${cobro}<span class="order-code">${window.LE.formatGuia(o.codigo)}</span>${o.reintentos > 0 ? `<span class="job-intento">Intento ${o.reintentos + 1}</span>` : ''}</span>
          <span class="order-track">${trackHTML(o)}${statusPill(o.estado)}</span>
        </button>
      </li>`;
  }

  function render({ newId = null, animate = false } = {}) {
    // Los pedidos de este comercio (la API solo le entrega los suyos)
    const all = store.all();
    // El resumen: creados hoy, todo lo abierto (también de otros días) y lo entregado hoy
    const abiertos = all.filter((o) => !FINALES.includes(o.estado));
    const stats = { total: all.filter((o) => esDeHoy(o) && o.estado !== 'cancelado').length, curso: abiertos.length, entregado: all.filter((o) => o.estado === 'entregado' && o.cerrado_hoy !== false).length };   // entregados hoy (aunque se hayan creado antes)
    $$('[data-stat]').forEach((el) => { el.textContent = stats[el.dataset.stat] ?? 0; });

    // Guías del día: aparece si hay pedidos de la jornada sin cancelar
    const deHoy = all.filter((o) => esDeHoy(o) && o.estado !== 'cancelado').length;
    $('#guias-caja').hidden = !deHoy;
    $('#guias-dia-n').textContent = deHoy;

    // Lista
    const list = $('#order-list');
    const visibles = all.filter(esDeHoy);
    list.innerHTML = visibles.map((o) => orderItemHTML(o)).join('');
    $('#n-hoy').textContent = visibles.length;
    // Número de solicitud de hoy (todos los pedidos que el comercio crea en la jornada)
    const solHoy = visibles.find((o) => o.solicitud)?.solicitud;
    $('#sol-hoy').hidden = !solHoy;
    if (solHoy) $('#sol-hoy').innerHTML = `<small>Solicitud</small><b>${solHoy.slice(0, 3)}·${solHoy.slice(3)}</b>`;
    $('#orders-empty').hidden = visibles.length > 0;

    // Sin entregar de días anteriores: plegado; si no hay, no aparece
    const viejos = all.filter(sinEntregar);
    $('#pendientes').hidden = !viejos.length;
    $('#pendientes-n').textContent = viejos.length;
    $('#pendientes-txt').textContent = `${viejos.length === 1 ? 'Pedido' : 'Pedidos'} de días anteriores sin entregar`;
    // En qué van y desde cuándo: "3 en bodega · 1 por recoger · desde el dom 13 dic"
    const porEstado = {}; viejos.forEach((o) => { porEstado[o.estado] = (porEstado[o.estado] || 0) + 1; });
    const masViejo = viejos.map((o) => o.jornada).filter(Boolean).sort()[0];
    $('#pendientes-det').textContent = [...Object.entries(porEstado).map(([e, k]) => `${k} ${(ESTADOS[e]?.label || e).toLowerCase()}`),
      masViejo ? `desde el ${corto(masViejo)}` : ''].filter(Boolean).join(' · ');
    $('#pendientes-lista').innerHTML = viejos.map((o) => orderItemHTML(o, true)).join('');

    if (newId) window.LoEntregoMotion?.orderAdded(newId);
    else if (animate) window.LoEntregoMotion?.listChanged($$('.order-item', list));

    // Si el detalle está abierto, refrescarlo (p. ej. el repartidor cambió el estado)
    $$('.sheet-pedido[data-state="open"]').forEach((ov) => renderDetail(ov.dataset.pedido, $('.order-detail', ov)));
    renderPreparar(all);
  }

  // ---------- Detalle ----------
  function renderDetail(id, cont = $('#order-detail')) {
    const o = store.get(id);
    if (!o || !cont) return;
    const puedeEliminar = o.estado === 'por_recoger';
    const editBtn = (label, campo) => `<button type="button" class="edit-btn" data-action="edit-pedido" data-campo="${campo}" aria-label="Editar ${label}"${puedeEliminar ? '' : ' disabled hidden'}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16v4Z"/><path d="m13.5 6.5 4 4"/></svg></button>`;
    cont.innerHTML = `
      <div class="ticket">
        <div>${statusPill(o.estado)}<span class="ticket-code">${window.LE.formatGuia(o.codigo)}</span></div>
        <h2 class="ticket-name"${cont.id === 'order-detail' ? ' id="od-nombre"' : ''}>${escapeHTML(o.nombre)}</h2>
        <p class="ticket-amount"><span>${o.cobro > 0 ? 'Cobro contraentrega' : 'Pedido ya pagado'}</span> <strong>${money(o.cobro)}</strong></p>
      </div>

      <span class="sheet-section-label">Seguimiento</span>
      <div class="detail-list">${timelineHTML(o)}</div>

      <span class="sheet-section-label">Entrega</span>
      <dl class="detail-list">
        <div class="detail-row"><div><dt>Quién recibe</dt><dd>${escapeHTML(o.nombre)}</dd></div>${editBtn('nombre', 'nombre')}</div>
        ${o.solicitud ? `<div class="detail-row"><div><dt>Número de solicitud</dt><dd class="sol-dd">${o.solicitud.slice(0, 3)}·${o.solicitud.slice(3)}</dd></div></div>` : ''}
        <div class="detail-row"><div><dt>Fecha de entrega</dt><dd>${fechaEntrega(o)}</dd></div></div>
        <div class="detail-row"><div><dt>Dirección</dt><dd>${escapeHTML(o.direccion)}</dd></div>${editBtn('dirección', 'direccion')}</div>
        <div class="detail-row"><div><dt>Envío</dt><dd>${ZONAS[o.zona] ? ZONAS[o.zona].nombre + ' · ' : ''}${money(o.tarifa ?? ZONAS[o.zona]?.tarifa)}</dd></div></div>
        <div class="detail-row"><div><dt>Celular de quien recibe</dt><dd><a href="tel:+57${o.telefono}">${formatPhone(o.telefono)}</a></dd></div>${editBtn('celular', 'telefono')}</div>
        <div class="detail-row"><div><dt>Notas</dt><dd>${escapeHTML(o.notas) || 'Sin notas'}</dd></div>${editBtn('notas', 'notas')}</div>
        ${o.estado === 'no_entregado' ? `<div class="detail-row"><div><dt>Motivo</dt><dd>${MOTIVOS[o.motivo] || '—'}${o.nota ? ' · ' + escapeHTML(o.nota) : ''}</dd></div></div>` : ''}
        ${o.repartidor_entrega ? `<div class="detail-row"><div><dt>Repartidor</dt><dd>${escapeHTML(o.repartidor_entrega)}</dd></div></div>` : ''}
      </dl>
      ${o.estado === 'entregado' && (o.foto_lugar || o.foto_persona || o.foto_pago) ? `
      <span class="sheet-section-label">Prueba de entrega</span>
      <div class="prueba-ver">${[['lugar', 'Lugar'], ['persona', 'Quién recibió'], ['pago', 'Pago']].filter(([k]) => o[`foto_${k}`]).map(([k, t]) => `
        <a href="/api/pedidos/${o.id}/foto/${k}" target="_blank" rel="noopener"><img src="/api/pedidos/${o.id}/foto/${k}" alt="${t}" loading="lazy"><span>${t}</span></a>`).join('')}</div>
      ${o.metodo_pago && o.metodo_pago !== 'ya_pagado' ? `<p class="prueba-metodo-txt">Pagó en <b>${o.metodo_pago === 'efectivo' ? 'efectivo' : 'virtual (transferencia)'}</b></p>` : ''}` : ''}

      <div class="descarga descarga-pedido">
        <button type="button" class="descarga-btn" data-action="download-guide"${o.estado === 'cancelado' ? ' disabled' : ''}>
          <span class="descarga-ico" aria-hidden="true">${ICONO_BAJAR}</span>
          <span class="descarga-txt"><b>${o.estado === 'cancelado' ? 'Guía de envío' : 'Descargar'}</b><small>${o.estado === 'cancelado' ? 'Cancelado · sin guía' : 'Guía · PDF'}</small></span>
        </button>
        ${o.estado === 'cancelado' ? '' : `<button type="button" class="descarga-btn descarga-imprimir" data-action="print-guide" aria-label="Imprimir guía"><span class="descarga-ico" aria-hidden="true">${ICONO_IMPRIMIR}</span><span class="descarga-txt"><b>Imprimir</b><small>directo</small></span></button>${versionHTML()}`}
      </div>

      <button type="button" class="btn btn-danger btn-block sheet-action" data-action="delete-order" ${puedeEliminar ? '' : 'disabled'}>${REAL ? 'Cancelar pedido' : 'Eliminar pedido'}</button>
      ${puedeEliminar ? '' : `<p class="btn-hint">Solo se puede ${REAL ? 'cancelar' : 'eliminar'} antes de que lo recojan.</p>`}`;
  }

  // En laptop caben hasta 3 paneles, también varios pedidos a la vez: cada pedido abre su propio panel (copia del primero)
  let copias = 0;
  function panelPedido(id) {
    const base = $('#sheet-order');
    if (!window.LE.esLaptop()) return base;
    const abiertos = $$('.sheet-pedido[data-state="open"]');
    const ya = abiertos.find((ov) => ov.dataset.pedido === id);
    if (ya) return ya;
    // Uno cerrado (y que ya terminó de salir) se reutiliza; si no hay, se copia el primero
    const libre = $$('.sheet-pedido[data-state="closed"]').find((ov) => !ov.classList.contains('saliendo'));
    if (libre) return libre;
    const ov = base.cloneNode(true);
    ov.id = `sheet-order-${++copias}`;
    ov.dataset.state = 'closed';
    const cont = $('.order-detail', ov); cont.removeAttribute('id'); cont.innerHTML = '';
    $('.sheet', ov).removeAttribute('aria-labelledby'); $('.sheet', ov).setAttribute('aria-label', 'Detalle del pedido');
    base.after(ov);
    return ov;
  }
  function openOrder(id) {
    currentId = id;
    const ov = panelPedido(id);
    ov.dataset.pedido = id;
    renderDetail(id, $('.order-detail', ov));
    if (ov.dataset.state === 'open' && ov.hasAttribute('data-lomo')) { window.LE.enfocarPanel(ov); return; }   // apilado: se despliega su lomo
    if (ov.dataset.state === 'open') { $('.sheet', ov).animate([{ boxShadow: 'inset 0 0 0 3px var(--accent)' }, { boxShadow: 'inset 0 0 0 0 transparent' }], 600); return; }   // ya está abierto: se resalta
    openSheet(ov.id);
  }
  // El pedido del panel donde se tocó el botón
  const idDe = (el) => el.closest('.sheet-pedido')?.dataset.pedido || currentId;
  const marcarActivos = () => {
    const ids = $$('.sheet-pedido[data-state="open"]').map((ov) => ov.dataset.pedido);
    $$('[data-action="open-order"]').forEach((b) => b.toggleAttribute('data-activo', ids.includes(b.dataset.id)));
  };
  document.addEventListener('le:sheet-close', (e) => {
    const ov = e.detail;
    if (ov?.classList.contains('sheet-pedido')) { ov.classList.add('saliendo'); setTimeout(() => ov.classList.remove('saliendo'), 450); }
    marcarActivos();
  });

  function deleteOrder(btn) {
    if (!('confirm' in btn.dataset)) {
      btn.dataset.confirm = '';
      btn.textContent = 'Toca de nuevo para confirmar';
      setTimeout(() => { delete btn.dataset.confirm; btn.textContent = REAL ? 'Cancelar pedido' : 'Eliminar pedido'; }, 3000);
      return;
    }
    if (REAL) {
      btn.disabled = true;
      store.cancelar(idDe(btn)).then(() => { closeSheet(btn.closest('.sheet-overlay')); toast('Pedido cancelado'); })
        .catch((e) => { btn.disabled = false; toast(e.message, 'error'); });
      return;
    }
    store.remove(idDe(btn));
    closeSheet(btn.closest('.sheet-overlay'));
    toast('Pedido eliminado');
  }

  // ---------- Formulario ----------
  const RULES = {
    direccion: (v) => v.length >= 6 || 'Escribe la dirección completa (calle, número y detalles)',
    nombre: (v) => v.length >= 3 || 'Escribe el nombre de quien recibe',
    telefono: (v) => isPhoneCO(v) || 'Celular de 10 dígitos que empiece por 3',
  };

  function validateField(input) {
    const rule = RULES[input.name];
    const field = input.closest('.field');
    if (!rule || !field) return true;
    const result = rule(input.value.trim());
    const ok = result === true;
    field.dataset.state = ok ? '' : 'error';
    input.setAttribute('aria-invalid', String(!ok));
    const hint = $('.field-hint', field);
    if (hint) hint.textContent = ok ? '' : result;
    return ok;
  }

  // Municipio: una fila compacta de opciones pegada a la dirección (un pulgar que se desliza)
  function renderZones() {
    const zs = Object.entries(ZONAS);
    $('#zone-options').style.setProperty('--n', zs.length);
    $('#zone-options').hidden = zs.length < 2;   // con un solo municipio no hay nada que elegir
    $('#zone-options').innerHTML = '<span class="seg-pulgar" aria-hidden="true"></span>' + zs.map(([k, z], i) => `
      <label><input type="radio" name="zona" value="${k}"${i === 0 ? ' checked' : ''}><span>${z.nombre}</span></label>`).join('');
    moverPulgares();
  }
  // Coloca el pulgar de cada selector sobre la opción marcada
  function moverPulgares() {
    $$('.seg').forEach((g) => {
      const i = $$('input', g).findIndex((x) => x.checked);
      g.style.setProperty('--i', Math.max(0, i));
    });
  }

  // Tarifa real: la calcula el servidor con la dirección (área del comercio y área del destino: la más alta)
  let cotizada = null, cotizando = 0, cotizacion = Promise.resolve();
  function cotizar(form) {
    if (!REAL) return cotizacion;
    const dir = form.direccion.value.trim(), z = ZONAS[form.zona.value];
    cotizada = null; updateSummary(form);
    if (dir.length < 6 || !z) return;
    const n = ++cotizando;
    $('#sum-tarifa').textContent = 'calculando…';
    return (cotizacion = store.cotizar(dir, z.nombre).then((c) => {
      if (n !== cotizando) return;
      cotizada = c.tarifa; marcarCampo(form.direccion, ''); updateSummary(form);
    }).catch((e) => {
      if (n !== cotizando) return;
      marcarCampo(form.direccion, (e.campos && e.campos.direccion) || e.message); updateSummary(form);
    }));
  }
  function marcarCampo(input, msg) {
    const field = input.closest('.field'); if (!field) return;
    field.dataset.state = msg ? 'error' : '';
    input.setAttribute('aria-invalid', String(Boolean(msg)));
    const hint = $('.field-hint', field); if (hint) hint.textContent = msg || '';
  }

  // Envío de este pedido (null mientras el servidor no lo ha calculado)
  const tarifaDe = (form) => (REAL ? cotizada : (ZONAS[form.zona.value] || Object.values(ZONAS)[0] || { tarifa: 0 }).tarifa);
  // Lo que cobra el repartidor: el valor tal cual, o el valor más el envío si el comercio elige sumárselo
  const sumarEnvio = (form) => parseMoney(form.cobro.value) > 0 && form.envio.value === 'sumar';
  function cobroFinal(form) {
    const v = parseMoney(form.cobro.value), t = tarifaDe(form);
    return sumarEnvio(form) ? (t === null ? null : v + t) : v;
  }
  function updateSummary(form) {
    const z = ZONAS[form.zona.value] || Object.values(ZONAS)[0] || { nombre: '—', tarifa: 0 };
    const t = tarifaDe(form), v = parseMoney(form.cobro.value), c = cobroFinal(form);
    $('#sum-zona').textContent = z.nombre;
    if ($('#sum-tarifa').textContent !== 'calculando…' || t !== null) $('#sum-tarifa').textContent = t === null ? '—' : money(t);
    $('#envio-seg').hidden = !(v > 0);
    $('#sum-cobra-txt').textContent = v > 0 ? 'El repartidor cobra' : 'Ya pagado: no se cobra';
    $('#sum-cobro').textContent = v > 0 ? (c === null ? '—' : money(c)) : '';
    $('#sum-cobro').title = sumarEnvio(form) && t !== null ? `${money(v)} + envío ${money(t)}` : '';
    moverPulgares();
  }

  function resetForm(form) {
    form.reset();
    $$('.field', form).forEach((f) => { f.dataset.state = ''; });
    $$('.field-hint', form).forEach((h) => { h.textContent = ''; });
    setFecha(npMin()); abrirNpCal(false);
    updateSummary(form);
  }

  async function handleCreate(form) {
    // Si hay que sumarle el envío y aún no se conoce, se espera a que el servidor lo calcule
    if (REAL && sumarEnvio(form) && cotizada === null) { await cotizar(form); if (cotizada === null) { form.direccion.focus(); return; } }
    const invalid = $$('.field-input', form).filter((i) => !validateField(i));
    if (invalid.length) {
      invalid[0].focus();
      form.classList.remove('shake'); void form.offsetWidth; form.classList.add('shake');
      return;
    }
    const btn = $('#order-submit');
    const label = $('.btn-text', btn);
    btn.setAttribute('aria-busy', 'true');
    label.textContent = 'Creando…';

    const d = Object.fromEntries(new FormData(form));
    if (REAL) {
      const listo = () => { btn.removeAttribute('aria-busy'); label.textContent = 'Crear pedido'; };
      store.crear({
        destinatario_nombre: d.nombre.trim(), destinatario_telefono: d.telefono.replace(/\D/g, ''), direccion: d.direccion.trim(),
        municipio: ZONAS[d.zona]?.nombre || '', notas: d.notas.trim(), cobro: cobroFinal(form),
        fecha_entrega: np.fecha && np.fecha !== npMin() ? np.fecha : undefined,
      }).then((o) => {
        const origen = btn.getBoundingClientRect();
        listo(); closeSheet($('#sheet-new')); resetForm(form); cotizada = null; updateSummary(form);
        render({ newId: o.id });
        celebrarPedido(o, origen);
      }).catch((e) => {
        listo();
        const mapa = { nombre: 'nombre', telefono: 'telefono', direccion: 'direccion' };
        if (e.campos?.fecha_entrega) { $('#f-fecha-hint').textContent = e.campos.fecha_entrega; $('#f-fecha').closest('.field').dataset.state = 'error'; delete e.campos.fecha_entrega; }
        Object.entries(e.campos || {}).forEach(([k, v]) => { const i = form.elements[mapa[k] || k]; if (i && i.closest) marcarCampo(i, v); });
        toast(e.message, 'error');
      });
      return;
    }
    setTimeout(() => { // simula la latencia de la API
      const o = store.add({
        nombre: d.nombre.trim(), direccion: d.direccion.trim(), zona: d.zona,
        telefono: d.telefono.replace(/\D/g, ''), cobro: cobroFinal(form), notas: d.notas.trim(),
      });
      btn.removeAttribute('aria-busy');
      label.textContent = 'Crear pedido';
      closeSheet($('#sheet-new'));
      resetForm(form);
      const origen = btn.getBoundingClientRect();
      render({ newId: o.id });
      $('.app-scroll').scrollTo({ top: $('.orders').offsetTop - 120, behavior: 'smooth' });
      celebrarPedido(o, origen);
    }, 450);
  }

  // Al crear un pedido: UNA sola animación, siempre la misma: el pedido cae en la lista y de ahí sale la chispa con el isotipo.
  //  Es corta y no tapa nada, para no frenar al que crea muchos seguidos.
  function celebrarPedido(o, origen) {
    const n = store.all().filter((x) => esDeHoy(x) && x.estado !== 'cancelado').length;
    // la ventanita se pega al pedido nuevo de la lista y lo sigue (scroll, la lista que se reacomoda)
    setTimeout(() => {
      const item = $(`.order-item[data-id="${o.id}"]`) || $('#order-list') || { getBoundingClientRect: () => origen };
      window.LE.chispa({ desde: item, lado: 'centro', texto: `Pedido <i>#${n}</i> de hoy` });
    }, 220);   // justo cuando el pedido termina de caer en la lista
  }

  // ---------- Historial (Mi cuenta): todos los pedidos, por día, con búsqueda ----------
  //  dia: '' = todas las fechas. El día cambia a las 2:00 a. m. de Bogotá (UTC−5), igual que en la base.
  // La jornada de hoy la dice el servidor (con cada pedido llega "hoy"); el reloj del celular es solo el respaldo
  const hoyJornada = () => store.all().find((o) => o.hoy)?.hoy || new Date(Date.now() - 7 * 3600e3).toISOString().slice(0, 10);
  const correrDia = (dia, n) => new Date(Date.parse(`${dia}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
  const diaTxt = (dia) => fechaTxt(new Date(`${dia}T12:00:00-05:00`));
  const hist = { dia: '', ver: '', buscar: '', lista: [], hayMas: false, turno: 0 };
  function pintarHistorial() {
    let dia = '';
    $('#hist-lista').innerHTML = hist.lista.map((o) => {
      const d = o.jornada ? diaTxt(o.jornada) : fechaTxt(new Date(o.creado));
      const titulo = d === dia ? '' : `<li class="hist-dia">${d}</li>`;
      dia = d;
      return titulo + orderItemHTML(o);
    }).join('');
    $('#hist-mas').hidden = !hist.hayMas;
  }
  async function cargarHistorial(mas = false) {
    const turno = ++hist.turno;   // si se escribe otra búsqueda, la respuesta vieja se ignora
    const aviso = $('#hist-aviso'), btn = $('#hist-mas');
    if (!REAL) { aviso.textContent = 'El historial se ve en app.loentrego.com'; aviso.hidden = false; return; }
    if (mas) btn.disabled = true;
    else { hist.lista = []; hist.hayMas = false; pintarHistorial(); aviso.textContent = 'Cargando…'; aviso.hidden = false; }
    try {
      const r = await store.historial({ dia: hist.dia, ver: hist.ver, buscar: hist.buscar, despuesDe: mas ? hist.lista.at(-1)?.id : '' });
      if (turno !== hist.turno) return;
      hist.lista = mas ? [...hist.lista, ...r.pedidos] : r.pedidos;
      hist.hayMas = r.hayMas;
      pintarHistorial();
      aviso.textContent = hist.buscar || hist.ver ? 'No hay pedidos con esa búsqueda.' : hist.dia ? `No creaste pedidos el ${diaTxt(hist.dia)}.` : 'Aún no tienes pedidos.';
      aviso.hidden = hist.lista.length > 0;
    } catch (e) {
      if (turno !== hist.turno) return;
      if (mas) toast(e.message, 'error'); else aviso.textContent = e.message;
    } finally { btn.disabled = false; }
  }
  // Barra de fecha: ‹ día › ; al tocar el día se abre el calendario del mes, con los pedidos de cada día
  const MES_TXT = (mes) => new Date(`${mes}-15T12:00:00Z`).toLocaleDateString('es-CO', { month: 'long', timeZone: 'UTC' });
  const corto = (dia) => new Date(`${dia}T12:00:00Z`).toLocaleDateString('es-CO', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }).replace(',', '').replace(' de ', ' ');
  const correrMes = (mes, n) => { const [a, m] = mes.split('-').map(Number); return new Date(Date.UTC(a, m - 1 + n, 1)).toISOString().slice(0, 7); };
  let calMes = '';
  const diasMes = {};   // mes → { dia: n }; se vuelve a pedir cada vez que se abre el mes

  // ---------- Fecha de entrega del nuevo pedido: mañana por defecto, hasta 30 días ----------
  const np = { fecha: '', mes: '' };
  const npMin = () => correrDia(hoyJornada(), 1), npMax = () => correrDia(hoyJornada(), 30);
  function setFecha(dia) {
    np.fecha = dia;
    const txt = dia === npMin() ? `<b>Mañana</b> <small>${corto(dia)}</small>` : dia === correrDia(hoyJornada(), 2) ? `<b>Pasado mañana</b> <small>${corto(dia)}</small>` : `<b>${corto(dia)}</b>`;
    $('#f-fecha-txt').innerHTML = txt;
    $('#f-fecha').classList.toggle('programada', dia !== npMin());
    $('#f-fecha-hint').textContent = '';
    $('#f-fecha').closest('.field').dataset.state = '';
  }
  function abrirNpCal(si) {
    $('#np-cal').hidden = !si;
    $('#f-fecha').setAttribute('aria-expanded', String(si));
    if (si) { np.mes = np.fecha.slice(0, 7); pintarNpCal(); }
  }
  const pintarNpCal = () => { $('#np-cal').innerHTML = calHTML({ mes: np.mes, elegido: np.fecha, min: npMin(), max: npMax(), accionMes: 'np-mes', accionDia: 'np-dia' }); };
  on('np-cal', () => abrirNpCal($('#np-cal').hidden));
  on('np-mes', (el) => {
    np.mes = correrMes(np.mes, Number(el.dataset.n)); pintarNpCal();
    const b = $(`#np-cal [data-n="${el.dataset.n}"]`); (b.disabled ? $('#np-cal [data-n]:not(:disabled)') : b)?.focus({ preventScroll: true });
  });
  on('np-dia', (el) => { setFecha(el.dataset.dia); abrirNpCal(false); $('#f-fecha').focus({ preventScroll: true }); });

  function setDia(dia) {
    const hoy = hoyJornada();
    hist.dia = dia > hoy ? hoy : dia;
    const d = hist.dia;
    $('#hist-chip').hidden = !d;
    if (d) $('#hist-dia-txt').textContent = d === hoy ? 'Hoy' : d === correrDia(hoy, -1) ? 'Ayer' : corto(d) + (d.slice(0, 4) === hoy.slice(0, 4) ? '' : ` ${d.slice(0, 4)}`);
    $('#hist-dia').classList.toggle('activo', !!d);
  }
  // Calendario del mes (lo usan el historial y el formulario de nuevo pedido).
  //  n: { 'AAAA-MM-DD': pedidos } · min / max: días que se pueden elegir · acciones: data-action de flechas y días
  function calHTML({ mes, elegido, min = '', max = '', n = null, accionMes, accionDia }) {
    const hoy = hoyJornada(), [a, m] = mes.split('-').map(Number), c = n || {};
    const hueco = (new Date(Date.UTC(a, m - 1, 1)).getUTCDay() + 6) % 7, total = new Date(Date.UTC(a, m, 0)).getUTCDate();   // la semana empieza en lunes
    const celdas = Array.from({ length: total }, (_, i) => {
      const dia = `${mes}-${String(i + 1).padStart(2, '0')}`, k = c[dia] || 0;
      const fuera = (min && dia < min) || (max && dia > max);
      return `<button type="button" class="cal-dia" data-action="${accionDia}" data-dia="${dia}" aria-pressed="${dia === elegido}"${dia === hoy ? ' aria-current="date"' : ''}${fuera ? ' disabled' : ''}${k ? ' data-con' : ''}${i ? '' : ` style="grid-column:${hueco + 1}"`} aria-label="${corto(dia)}${k ? `, ${plural(k, 'pedido', 'pedidos')}` : ''}">
        <span>${i + 1}</span><small>${k > 999 ? '999+' : k || ''}</small></button>`;
    }).join('');
    const suma = Object.values(c).reduce((x, y) => x + y, 0);
    const sub = n === null ? '&nbsp;' : n ? (suma ? plural(suma, 'pedido', 'pedidos') : 'Sin pedidos') : '&nbsp;';
    return `
      <div class="cal-cab">
        <button type="button" class="cal-flecha" data-action="${accionMes}" data-n="-1" aria-label="Mes anterior"${min && mes <= min.slice(0, 7) ? ' disabled' : ''}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 6-6 6 6 6"/></svg></button>
        <p aria-live="polite"><b>${MES_TXT(mes)}</b> ${a}<small>${sub}</small></p>
        <button type="button" class="cal-flecha" data-action="${accionMes}" data-n="1" aria-label="Mes siguiente"${max && mes >= max.slice(0, 7) ? ' disabled' : ''}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg></button>
      </div>
      <div class="cal-semana" aria-hidden="true">${['L', 'M', 'M', 'J', 'V', 'S', 'D'].map((x) => `<span>${x}</span>`).join('')}</div>
      <div class="cal-dias">${celdas}</div>`;
  }
  function pintarCal() {
    $('#hist-cal').innerHTML = calHTML({ mes: calMes, elegido: hist.dia, max: hoyJornada(), n: diasMes[calMes] || (REAL ? undefined : null), accionMes: 'cal-mes', accionDia: 'cal-dia' });
  }
  async function verMes(mes) {
    calMes = mes; pintarCal();
    if (!REAL) return;
    try { diasMes[mes] = await store.diasConPedidos(mes); if (calMes === mes && !$('#hist-cal').hidden) pintarCal(); }
    catch { /* sin los números el calendario sirve igual */ }
  }
  function abrirCal(si) {
    $('#hist-cal').hidden = !si;
    $('#hist-dia').setAttribute('aria-expanded', String(si));
    if (si) verMes((hist.dia || hoyJornada()).slice(0, 7));
  }
  const irADia = (dia) => { setDia(dia); cargarHistorial(); };
  // En laptop la cuenta se queda abierta al lado del historial (mosaico); en el celular se cambia una por otra
  on('abrir-historial', () => { if (!window.LE.esLaptop()) closeSheet($('#sheet-account')); openSheet('sheet-historial'); abrirCal(false); irADia(hist.dia); });
  on('hist-cal', () => abrirCal($('#hist-cal').hidden));
  on('cal-mes', (el) => {
    const n = el.dataset.n;
    verMes(correrMes(calMes, Number(n)));
    const b = $(`#hist-cal [data-action="cal-mes"][data-n="${n}"]`);   // el foco sigue en la flecha aunque se repinte
    (b.disabled ? $('#hist-cal [data-n="-1"]') : b).focus({ preventScroll: true });
  });
  on('cal-dia', (el) => { abrirCal(false); irADia(el.dataset.dia); $('#hist-dia').focus({ preventScroll: true }); });
  on('hist-todas', () => { abrirCal(false); irADia(''); $('#hist-dia').focus({ preventScroll: true }); });
  on('hist-ver', (el) => {
    hist.ver = el.dataset.ver;
    $$('[data-action="hist-ver"]').forEach((b) => b.setAttribute('aria-pressed', String(b === el)));
    cargarHistorial();
  });
  on('hist-mas', () => cargarHistorial(true));
  on('guia-version', (el) => {
    version = el.dataset.version;
    try { localStorage.setItem(K_VERSION, version); } catch { /* modo privado */ }
    $$('[data-action="guia-version"]').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.version === version)));
    $$('.tinta-switch').forEach((g) => { g.dataset.v = version; });
  });

  // Editar el pedido (solo mientras está por recoger): dirección, celular y notas, ahí mismo en el detalle
  on('edit-pedido', (btn) => {
    const pid = idDe(btn), o = store.get(pid);
    if (!o || o.estado !== 'por_recoger') return;
    const campo = btn.dataset.campo;
    const op = {
      direccion: { valor: o.direccion, max: 120, ayuda: 'Si cambia la zona, el envío se vuelve a calcular.' },
      telefono: { valor: o.telefono, tipo: 'tel', max: 14 },
      notas: { valor: o.notas || '', tipo: 'area', max: 300 },
      nombre: { valor: o.nombre, max: 80 },
    }[campo];
    if (!op) return;
    window.LE.editarEnLinea(btn, { ...op, guardar: async (v) => {
      if (campo === 'telefono') {
        const t = v.replace(/\D/g, '');
        if (!/^3\d{9}$/.test(t)) throw new Error('Celular de 10 dígitos que empiece por 3');
        return store.editarPedido(pid, { destinatario_telefono: t });
      }
      if (campo === 'direccion' && v.length < 5) throw new Error('Escribe la dirección de entrega');
      if (campo === 'nombre') {
        if (v.length < 2) throw new Error('Escribe el nombre de quien recibe');
        return store.editarPedido(pid, { destinatario_nombre: v });
      }
      return store.editarPedido(pid, { [campo]: v });
    } });
  });

  // ---------- Acciones ----------
  // ---------- Entregar al repartidor: escanear → revisar (recibo) → listo ----------
  //  El código del repartidor son 6 números que cambian cada 30 s. Al leerlo, el servidor da un pase de 20 minutos:
  //  el comercio revisa y organiza con calma y confirma aunque el código del celular ya haya cambiado.
  //  El número leído no se muestra: se pasa directo a quién es y qué entregarle.
  let pararCamara = null, pase = '', entrega = null;
  const hoyTxt = () => new Date().toLocaleString('es-CO', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'America/Bogota' });
  const plural = (n, a, b) => `${n} ${n === 1 ? a : b}`;
  function cerrarCamara() { if (pararCamara) { pararCamara(); pararCamara = null; } }
  function pasoEntregar(cual) {
    $('#ent-escanear').hidden = cual !== 'escanear';
    $('#ent-resultado').hidden = cual === 'escanear';
  }
  function errorEntregar(msg) { const e = $('#ent-error'); e.textContent = msg || ''; e.hidden = !msg; }
  function manual(mostrar = true) {
    $('#ent-form').hidden = !mostrar; $('#ent-manual-btn').hidden = mostrar;
    if (mostrar) setTimeout(() => $('#ent-codigo').focus(), 60);
  }
  function abrirEntregar() {
    pase = ''; entrega = null;
    openSheet('sheet-entregar');
    escanearDeNuevo();
  }
  function escanearDeNuevo() {
    cerrarCamara(); pase = ''; entrega = null;
    pasoEntregar('escanear'); errorEntregar('');
    $('#ent-codigo').value = '';
    const hay = window.LEEscaner?.disponible();
    $('#ent-escaner').hidden = !hay;
    manual(!hay);
    if (hay) camara();
  }
  async function camara() {
    const caja = $('#ent-escaner');
    try {
      pararCamara = await LEEscaner.escanear($('video', caja), (t) => { pararCamara = null; buscarRepartidor({ codigo: t }); });
    } catch (e) { caja.hidden = true; errorEntregar(e.message); manual(true); }
  }
  async function buscarRepartidor(q) {
    errorEntregar('');
    const box = $('#ent-resultado');
    try {
      const r = await store.verRepartidor(q);
      cerrarCamara();
      pase = r.pase; entrega = r; revisados = new Set();
      pintarRecibo();
      pasoEntregar('resultado');
      navigator.vibrate?.(30);
    } catch (e) {
      // el código no sirvió: se queda escaneando (o en la casilla) con el aviso
      errorEntregar(e.message);
      if (!$('#ent-escaner').hidden && !pararCamara) camara();
      box.innerHTML = '';
    }
  }
  function pintarRecibo() {
    const r = entrega, ped = r.pedidos, n = ped.length;
    const porCobrar = ped.reduce((s, p) => s + (p.cobro || 0), 0);
    const nombre = escapeHTML(r.repartidor.nombre), corto = escapeHTML(r.repartidor.nombre.split(' ')[0]);
    $('#ent-resultado').innerHTML = `
      <div class="ent-rep">
        <span class="ent-avatar" aria-hidden="true">${initials(r.repartidor.nombre)}</span>
        <div><h2 class="sheet-title" id="entregar-title-2">${nombre}</h2>
          <p class="ent-verif"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12 5 5 9-10"/></svg>Código verificado</p></div>
      </div>
      ${n ? `
      <div class="recibo">
        <div class="recibo-cab">
          <span class="isotipo recibo-iso" aria-hidden="true"></span>
          <div><b>Entrega al repartidor</b><small>${escapeHTML(hoyTxt())}</small></div>
          <span class="recibo-n"><b>${n}</b><small>${n === 1 ? 'pedido' : 'pedidos'}</small></span>
        </div>
        ${solicitudes(ped)}
        <p class="recibo-ayuda">Toca cada pedido cuando le pases el paquete al repartidor: se tacha. Con todos tachados se puede entregar.</p>
        <ol class="recibo-lista">${ped.map((p, i) => `
          <li><button type="button" class="recibo-item" data-action="tachar" data-id="${p.id}" aria-pressed="${revisados.has(p.id)}">
            <span class="recibo-i">${String(i + 1).padStart(2, '0')}</span>
            <span class="recibo-dato"><b class="recibo-guia">${formatGuia(p.codigo)}</b><small>${escapeHTML(p.destinatario_nombre)}${p.localidad ? ' · ' + escapeHTML(p.localidad) : ''}</small></span>
            <span class="recibo-cobro${p.cobro > 0 ? '' : ' pagado'}">${p.cobro > 0 ? money(p.cobro) : 'Pagado'}</span>
            <span class="recibo-marca" aria-hidden="true"></span></button></li>`).join('')}
        </ol>
        <div class="recibo-total"><span>Total</span><span><b>${plural(n, 'pedido', 'pedidos')}</b>${porCobrar ? `<small>Cobra al cliente ${money(porCobrar)}</small>` : ''}</span></div>
      </div>
      <p class="ent-pase">Revisa los paquetes con calma: tienes ${r.pase_min || 20} minutos para confirmar, aunque el código del celular cambie.</p>
      <button type="button" class="btn btn-primary btn-block sheet-action" id="ent-confirmar" data-action="confirmar-entregar"></button>`
      : `<p class="ent-vacio">${corto} no tiene pedidos tuyos por recoger ahora.</p>`}
      <button type="button" class="btn btn-ghost btn-block ent-otra" data-action="ent-reescanear">Volver a escanear</button>`;
    pintarBotonEntregar();
  }
  // Número de solicitud de los pedidos (normalmente uno: los del día de este comercio)
  const solicitudTxt = (c) => (c ? `${c.slice(0, 3)}·${c.slice(3)}` : '');
  function solicitudes(ped) {
    const cs = [...new Set(ped.map((p) => p.solicitud).filter(Boolean))];
    return cs.length ? `<p class="recibo-sol">Solicitud${cs.length > 1 ? 'es' : ''} ${cs.map((c) => `<b>${solicitudTxt(c)}</b>`).join(' ')}</p>` : '';
  }
  // Solo se entrega cuando todos los pedidos están tachados
  let revisados = new Set();
  function pintarBotonEntregar() {
    const b = $('#ent-confirmar'); if (!b || !entrega) return;
    const n = entrega.pedidos.length, k = entrega.pedidos.filter((p) => revisados.has(p.id)).length;
    const corto = escapeHTML(entrega.repartidor.nombre.split(' ')[0]);
    b.disabled = k < n;
    b.innerHTML = k < n ? `Tacha los paquetes · <b>${k}</b> de ${n}` : `Entregar ${plural(n, 'pedido', 'pedidos')} a ${corto}`;
    b.style.setProperty('--avance', `${(k / n) * 100}%`);
    b.classList.toggle('listo', k === n);
  }
  on('tachar', (el) => {
    const id = el.dataset.id, si = !revisados.has(id);
    if (si) revisados.add(id); else revisados.delete(id);
    el.setAttribute('aria-pressed', String(si));
    navigator.vibrate?.(si ? 12 : 6);
    pintarBotonEntregar();
  });
  async function confirmarEntregar(btn) {
    if (!entrega || entrega.pedidos.some((p) => !revisados.has(p.id))) { toast('Tacha todos los paquetes antes de entregar', 'error'); return; }
    btn.disabled = true;
    const origen = btn.getBoundingClientRect();   // de aquí sale la celebración
    try {
      const r = await store.entregarARepartidor(pase, entrega.pedidos.map((p) => p.id));
      const corto = r.repartidor.nombre.split(' ')[0];
      pase = ''; entrega = null; revisados = new Set();
      // La celebración sale del botón; detrás queda lista la hoja para escanear otro o cerrar
      $('#ent-resultado').innerHTML = `
        <div class="ent-listo"><h2 class="sheet-title">Entregado a ${escapeHTML(corto)}</h2>
          <p class="sheet-sub">${plural(r.entregados, 'pedido va', 'pedidos van')} camino a la bodega.</p></div>
        <button type="button" class="btn btn-primary btn-block" data-action="ent-reescanear">Escanear otro repartidor</button>
        <button type="button" class="btn btn-ghost btn-block ent-otra" data-action="close-sheet">Cerrar</button>`;
      // la ventanita va pegada encima de la hoja y se mueve con ella
      window.LE.chispa({ desde: $('#ent-resultado').closest('.sheet') || { getBoundingClientRect: () => origen }, lado: 'arriba', texto: `<i>${r.entregados}</i> ${r.entregados === 1 ? 'pedido' : 'pedidos'} en camino`, sub: `con ${corto}` });
    } catch (e) {
      btn.disabled = false; toast(e.message, 'error');
      if (e.estado === 410) escanearDeNuevo();
    }
  }
  on('abrir-entregar', abrirEntregar);
  on('ent-manual', () => manual(true));
  on('ent-reescanear', escanearDeNuevo);
  on('confirmar-entregar', (el) => confirmarEntregar(el));
  document.addEventListener('le:sheet-close', (e) => { if (e.detail?.id === 'sheet-entregar') cerrarCamara(); });
  document.addEventListener('input', (e) => {
    if (e.target.id !== 'ent-codigo') return;
    const d = e.target.value.replace(/\D/g, '').slice(0, 6);
    e.target.value = d.length > 3 ? d.slice(0, 3) + ' ' + d.slice(3) : d;
    if (d.length === 6) buscarRepartidor({ codigo: d });   // con los 6 números busca solo
  });
  document.addEventListener('submit', (e) => {
    if (e.target.id !== 'ent-form') return;
    e.preventDefault();
    const d = $('#ent-codigo').value.replace(/\D/g, '');
    if (d.length === 6) buscarRepartidor({ codigo: d }); else errorEntregar('Escribe los 6 números que se ven debajo del código de barras');
  });

  // ---------- Preparar: separar los pedidos de cada repartidor mientras llega ----------
  //  Los pedidos por recoger ya asignados se agrupan por repartidor: "Pedro viene por 12 pedidos: sepáralos".
  //  El comercio marca cada uno al separarlo (se guarda en este celular). Si el admin pasa pedidos a otro
  //  repartidor, sale un cartel con el cambio: "estos ahora se los entregas a Rosa".
  const K_SEP = 'le-separados-v1', K_ASIG = 'le-asignacion-recoge-v1', K_CAMB = 'le-cambios-recoge-v1';
  const leer = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
  const guardar = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* modo privado */ } };
  let separarDe = null;

  function revisarCambios(porRecoger) {
    const antes = leer(K_ASIG, null), ahora = {}, cambios = leer(K_CAMB, []), sep = leer(K_SEP, {});
    porRecoger.forEach((o) => { ahora[o.id] = o.repartidor_recoge_id ? [o.repartidor_recoge_id, o.repartidor_recoge] : null; });
    if (antes) {
      porRecoger.forEach((o) => {
        const a = antes[o.id], b = ahora[o.id];
        if (a && (!b || a[0] !== b[0])) {
          cambios.push({ id: o.id, codigo: o.codigo, de: a[1], a: b ? b[1] : null, aId: b ? b[0] : null });
          delete sep[o.id];   // lo separado para otro repartidor ya no cuenta
        }
      });
    }
    guardar(K_ASIG, ahora); guardar(K_SEP, sep);
    // solo los cambios de pedidos que siguen por recoger
    const vivos = cambios.filter((c) => ahora[c.id] !== undefined);
    guardar(K_CAMB, vivos);
    return vivos;
  }

  function renderPreparar(all) {
    const box = $('#preparar'); if (!box || !store.real) return;
    const porRecoger = all.filter((o) => o.estado === 'por_recoger');
    const cambios = revisarCambios(porRecoger);
    const sep = leer(K_SEP, {});
    const grupos = new Map();
    porRecoger.filter((o) => o.repartidor_recoge_id).forEach((o) => {
      const g = grupos.get(o.repartidor_recoge_id) || { id: o.repartidor_recoge_id, nombre: o.repartidor_recoge, pedidos: [] };
      g.pedidos.push(o); grupos.set(g.id, g);
    });
    const sinAsignar = porRecoger.filter((o) => !o.repartidor_recoge_id).length;
    // cambios agrupados: de → a
    const porPar = new Map();
    cambios.forEach((c) => { const k = `${c.de}→${c.a || ''}`; const v = porPar.get(k) || { ...c, n: 0 }; v.n++; porPar.set(k, v); });
    const carteles = [...porPar.values()].map((c) => `
      <div class="cambio" role="alert">
        <span class="cambio-ico" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M7 7h11l-3-3M17 17H6l3 3"/></svg></span>
        <span class="cambio-txt"><b>Cambio: ${plural(c.n, 'pedido', 'pedidos')}</b>
          <span>${c.a ? `Eran de ${escapeHTML(c.de)}. Ahora entrégaselos a <b>${escapeHTML(c.a)}</b>.` : `Eran de ${escapeHTML(c.de)} y quedaron sin repartidor: no se los entregues a nadie por ahora.`}</span></span>
        <span class="cambio-acc">${c.aId ? `<button type="button" class="cambio-btn" data-action="ver-separar" data-rep="${c.aId}">Ver</button>` : ''}<button type="button" class="cambio-ok" data-action="cambio-ok">Entendido</button></span>
      </div>`).join('');
    const tarjetas = [...grupos.values()].sort((x, y) => y.pedidos.length - x.pedidos.length).map((g) => {
      const n = g.pedidos.length, listos = g.pedidos.filter((o) => sep[o.id]).length, todo = listos === n;
      return `
      <button type="button" class="prep${todo ? ' listo' : ''}" data-action="ver-separar" data-rep="${g.id}">
        <span class="prep-avatar" aria-hidden="true">${initials(g.nombre || '?')}</span>
        <span class="prep-txt">
          <span class="prep-kicker">${todo ? 'Todo separado' : 'Separa mientras llega'}</span>
          <b>${escapeHTML(g.nombre || 'Repartidor')} viene por ${plural(n, 'pedido', 'pedidos')}</b>
          <span class="prep-barra" aria-hidden="true"><i style="--p:${n ? listos / n : 0}"></i></span>
          <small>${listos} de ${n} separado${n === 1 ? '' : 's'}</small>
        </span>
        <span class="prep-ir" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m9 6 6 6-6 6"/></svg></span>
      </button>`;
    }).join('');
    const html = carteles + tarjetas + (sinAsignar ? `<p class="prep-nota">${plural(sinAsignar, 'pedido aún no tiene', 'pedidos aún no tienen')} repartidor. Te avisamos aquí cuando se lo asignen.</p>` : '');
    box.hidden = !html;
    box.innerHTML = html ? `<div class="section-head"><h2 class="section-title">Para entregar</h2></div>${html}` : '';
    if (separarDe && $('#sheet-separar').dataset.state === 'open') pintarSeparar();
  }

  function pintarSeparar() {
    const ped = store.all().filter((o) => o.estado === 'por_recoger' && o.repartidor_recoge_id === separarDe).sort((a, b) => a.codigo.localeCompare(b.codigo));
    const sep = leer(K_SEP, {});
    const nombre = ped[0]?.repartidor_recoge || 'el repartidor';
    const listos = ped.filter((o) => sep[o.id]).length;
    $('#separar-cuerpo').innerHTML = ped.length ? `
      <h2 class="sheet-title" id="separar-title">Separar para ${escapeHTML(nombre.split(' ')[0])}</h2>
      <p class="sheet-sub">Busca cada paquete por su guía y tócalo cuando lo tengas aparte. Cuando ${escapeHTML(nombre.split(' ')[0])} llegue, escanea su código y entrégale todo con un toque.</p>
      <div class="sep-progreso"><span class="prep-barra" aria-hidden="true"><i style="--p:${listos / ped.length}"></i></span><b>${listos}/${ped.length}</b></div>
      <ul class="sep-lista" role="list">${ped.map((o) => `
        <li><button type="button" class="sep-item" data-action="separar-uno" data-id="${o.id}" aria-pressed="${!!sep[o.id]}">
          <span class="sep-check" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12 5 5 9-10"/></svg></span>
          <span class="sep-dato"><b class="sep-guia">${formatGuia(o.codigo)}</b><small>${escapeHTML(o.nombre)}${o.localidad ? ' · ' + escapeHTML(o.localidad) : ''}</small></span>
          <span class="sep-cobro">${o.cobro > 0 ? money(o.cobro) : 'Pagado'}</span>
        </button></li>`).join('')}</ul>
      <button type="button" class="btn btn-primary btn-block sheet-action sep-entregar" data-action="abrir-entregar"><svg class="btn-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 5v14M7 5v14M10 5v14M14 5v14M16 5v14M20 5v14"/></svg>Ya llegó: escanear y entregar</button>`
      : `<h2 class="sheet-title" id="separar-title">Nada por separar</h2><p class="sheet-sub">Este repartidor ya no tiene pedidos tuyos por recoger.</p>`;
  }
  on('ver-separar', (el) => { separarDe = el.dataset.rep; pintarSeparar(); openSheet('sheet-separar'); });
  on('separar-uno', (el) => {
    const sep = leer(K_SEP, {});
    if (sep[el.dataset.id]) delete sep[el.dataset.id]; else sep[el.dataset.id] = 1;
    guardar(K_SEP, sep); navigator.vibrate?.(15);
    pintarSeparar(); renderPreparar(store.all());
  });
  on('cambio-ok', () => { guardar(K_CAMB, []); renderPreparar(store.all()); });
  document.addEventListener('le:sheet-open', (e) => { if (e.detail?.id === 'sheet-entregar') closeSheet($('#sheet-separar')); });

  on('open-order', (el) => {
    openOrder(el.dataset.id);
    marcarActivos();   // en laptop se marcan los abiertos
  });
  // Descargas de guías: el botón se bloquea mientras se arma el PDF
  async function bajar(btn, pedir, listo) {
    if (!REAL) { toast('Las guías se descargan en app.loentrego.com'); return; }
    btn.disabled = true; btn.setAttribute('aria-busy', 'true');
    try { await pedir(); toast(listo); }
    catch (e) { toast(e.message, 'error'); }
    finally { btn.disabled = false; btn.removeAttribute('aria-busy'); }
  }
  on('download-guide', (el) => bajar(el, () => store.descargarGuia(idDe(el), version), 'Guía descargada'));
  on('download-day', (el) => bajar(el, () => store.descargarGuiasDelDia(version), 'Guías de hoy descargadas'));
  // Imprimir: igual que descargar pero abre directo la ventana de impresión
  async function imprimirCon(btn, pedir) {
    if (!REAL) { toast('Las guías se imprimen en app.loentrego.com'); return; }
    btn.disabled = true; btn.setAttribute('aria-busy', 'true');
    try { await pedir(); }
    catch (e) { toast(e.message || 'No se pudo preparar la impresión', 'error'); }
    finally { btn.disabled = false; btn.removeAttribute('aria-busy'); }
  }
  on('print-day', (el) => imprimirCon(el, () => store.imprimirGuiasDelDia(version)));
  on('print-guide', (el) => imprimirCon(el, () => store.imprimirGuia(idDe(el), version)));
  on('delete-order', (el) => deleteOrder(el));

  document.addEventListener('le:orders', () => render());

  // ---------- Inicio ----------
  document.addEventListener('DOMContentLoaded', async () => {
    await ZONAS_LISTAS;
    renderZones();
    $('#guias-version').innerHTML = versionHTML();
    render();
    let espera;
    $('#hist-buscar').addEventListener('input', (e) => { clearTimeout(espera); espera = setTimeout(() => { hist.buscar = e.target.value.trim(); cargarHistorial(); }, 350); });

    const form = $('#order-form');
    updateSummary(form);
    form.addEventListener('change', (e) => { if (e.target.name === 'zona') cotizar(form); });
    form.direccion.addEventListener('blur', () => cotizar(form));
    form.addEventListener('submit', (e) => { e.preventDefault(); handleCreate(form); });
    form.addEventListener('change', () => updateSummary(form));
    form.addEventListener('focusout', (e) => {
      if (e.target.matches('.field-input') && e.target.value) validateField(e.target);
    });
    form.addEventListener('input', (e) => {
      const input = e.target;
      if (input.dataset.format === 'money') {
        const n = parseMoney(input.value);
        input.value = n ? money(n) : '';
      }
      if (input.dataset.format === 'phone') input.value = formatPhone(input.value);
      if (input.closest('.field')?.dataset.state === 'error') validateField(input);
      updateSummary(form);
    });

    // El botón flotante se compacta al bajar por la lista
    const scroller = $('.app-scroll');
    const fab = $('.fab');
    let last = 0;
    scroller.addEventListener('scroll', () => {
      const y = scroller.scrollTop;
      if (y > last + 4 && y > 80) fab.dataset.compact = '';
      else if (y < last - 4) delete fab.dataset.compact;
      last = y;
    }, { passive: true });

    // Al abrir "Nuevo pedido", enfocar el primer campo útil
    document.addEventListener('le:sheet-open', (e) => {
      if (e.detail.id === 'sheet-new' && (!np.fecha || np.fecha < npMin())) setFecha(npMin());
      if (e.detail.id === 'sheet-new') setTimeout(() => $('#f-direccion').focus({ preventScroll: true }), 350);
    });
  });
})();
