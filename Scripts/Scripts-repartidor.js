// ============ PANEL DEL REPARTIDOR ============
// Usa el núcleo compartido (Scripts-app.js → window.LE) y el carnet (carnet.js → window.LECarnet).
//
// Cadena de custodia: el repartidor no cambia los pasos de recogida y bodega; los confirma quien recibe
// escaneando SU CÓDIGO (comercio y bodega). Él solo marca, en reparto: entregado o no se pudo
// (novedad → devolución con un reintento). Si el cliente aparece después, lo entrega desde la devolución.
//
// Fase de entrega: cuando ya no tiene recogidas pendientes aparece "Escanear pedidos". En bodega escanea la guía de
// cada paquete: queda a su nombre y en reparto. Luego los entrega UNO POR UNO, en el orden en que los escaneó.
(() => {
  'use strict';
  const { $, $$, initials, ZONAS, ESTADOS, FINALES, MOTIVOS, REAL, money, formatPhone, escapeHTML, mapsUrl, formatGuia,
          store, statusPill, trackHTML, timelineHTML, toast, openSheet, closeSheet, on } = window.LE;

  const COMERCIO = { nombre: 'el comercio', direccion: '', zona: '', telefono: '' };
  const comercioDe = (o) => (o.comercio
    ? { nombre: o.comercio, direccion: [o.comercio_direccion, o.comercio_detalle].filter(Boolean).join(' · '), zona: '', telefono: o.comercio_celular || '' }
    : COMERCIO);
  // Un pedido puede tener dos repartidores: el que recoge y el que entrega. Cada uno ve su parte.
  const meToca = (o) => (!REAL ? { recoger: true, entregar: true } : { recoger: !!o.me_toca_recoger, entregar: !!o.me_toca_entregar });
  // ---------- Qué le toca a él con cada pedido (su parte del recorrido) ----------
  //  recoger → llevar (a la bodega) → recibir (en bodega, lo que va a repartir) → repartir → devolver.
  //  'esperar': lo va a repartir pero aún no llega a bodega. 'hecho': su parte ya terminó (p. ej. lo entregó en
  //  bodega y lo reparte otro): sale de sus pendientes.
  function tarea(o) {
    const t = meToca(o);
    if (t.recoger && o.estado === 'por_recoger') return 'recoger';
    if (t.recoger && o.estado === 'recogido') return 'llevar';
    if (t.entregar && o.estado === 'en_bodega') return 'recibir';
    if (t.entregar && o.estado === 'en_reparto') return 'repartir';
    if (t.entregar && o.estado === 'devolucion') return 'devolver';
    if (t.entregar && ['por_recoger', 'recogido'].includes(o.estado)) return 'esperar';
    return 'hecho';
  }
  const PASOS = [
    { k: 'recoger', corto: 'Recoger' },
    { k: 'llevar', corto: 'A bodega' },
    { k: 'recibir', corto: 'Recibir' },
    { k: 'repartir', corto: 'Repartir' },
    { k: 'devolver', corto: 'Devolver' },
  ];
  const ACTIVAS = ['recoger', 'llevar', 'recibir', 'repartir', 'devolver'];
  const mioRecoger = (o) => ['recoger', 'llevar'].includes(tarea(o));
  // Fase de entrega: sin recogidas pendientes (nada por recoger ni por llevar a bodega). Solo ahí puede escanear.
  const faseEntrega = (all) => !all.some(mioRecoger);
  // Su ruta: lo que tiene en reparto, en el orden en que lo escaneó
  const hora0 = (o) => (o.entrega_asignado_en ? Date.parse(o.entrega_asignado_en) : Infinity);
  const ruta = (all) => all.filter((o) => tarea(o) === 'repartir').sort((a, b) => (hora0(a) - hora0(b)) || a.codigo.localeCompare(b.codigo));

  const FASE = { repartir: 0, devolver: 1, recoger: 2, llevar: 3, recibir: 4, esperar: 5, hecho: 6 };
  const pendientes = (all) => ordenar(all.filter((o) => ACTIVAS.includes(tarea(o)) || tarea(o) === 'esperar'));
  const ordenar = (list) => [...list].sort((a, b) => (FASE[tarea(a)] - FASE[tarea(b)]) || (tarea(a) === 'repartir' ? hora0(a) - hora0(b) : 0) || a.codigo.localeCompare(b.codigo));

  const pl = (c, a, b) => `${c} ${c === 1 ? a : b}`;
  const cobroDe = (lista) => lista.reduce((t, o) => t + (o.cobro || 0), 0);
  const entregasHechas = (all) => all.filter((x) => meToca(x).entregar && (x.historial || []).some(([e]) => e === 'en_reparto') && ['entregado', 'devolucion', 'no_entregado'].includes(x.estado)).length;

  // ---------- Tarjeta condensada de un grupo (un comercio, la bodega): todo junto, no pedido por pedido ----------
  function grupoHTML({ kicker, nombre, sub, pedidos, tono = '', mapa, tel, codigo = '', extra = '' }) {
    const total = cobroDe(pedidos);
    return `
      <article class="grupo"${tono ? ` data-tono="${tono}"` : ''}>
        <div class="grupo-cab">
          <span class="prep-avatar" aria-hidden="true">${initials(nombre)}</span>
          <span class="grupo-txt"><span class="prep-kicker">${kicker}</span><b>${escapeHTML(nombre)}</b>${sub ? `<small>${escapeHTML(sub)}</small>` : ''}</span>
          <span class="grupo-n"><b>${pedidos.length}</b><small>${pedidos.length === 1 ? 'pedido' : 'pedidos'}</small></span>
        </div>
        <p class="grupo-cobro">${total ? `<b>${money(total)}</b> por cobrar al entregar` : 'Todos ya pagados'}</p>
        ${solicitudesDe(pedidos)}
        <div class="grupo-acc">
          ${codigo ? `<button type="button" class="btn btn-primary grupo-codigo" data-action="ver-carnet">${icon.barras}<span>Mostrar mi código</span></button>` : ''}
          ${mapa ? `<a class="grupo-btn" href="${mapsUrl(mapa)}" target="_blank" rel="noopener">${icon.map}<span>Cómo llegar</span></a>` : ''}
          ${tel ? `<a class="grupo-btn" href="tel:+57${tel}">${icon.phone}<span>Llamar</span></a>` : ''}
        </div>
        ${codigo.trim() ? `<p class="grupo-ayuda">${codigo}</p>` : ''}
        ${extra}
        <details class="grupo-lista">
          <summary>Ver ${pedidos.length === 1 ? 'la guía' : `las ${pedidos.length} guías`}<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg></summary>
          <ul role="list">${[...pedidos].sort((a, b) => a.codigo.localeCompare(b.codigo)).map((o) => `
            <li><button type="button" data-action="open-job" data-id="${o.id}">
              <span class="grupo-guia">${formatGuia(o.codigo)}</span>
              <span class="grupo-para">${escapeHTML(o.nombre)}</span>
              <span class="grupo-valor">${o.cobro > 0 ? money(o.cobro) : 'Pagado'}</span>
            </button></li>`).join('')}</ul>
        </details>
      </article>`;
  }
  // Número de solicitud del comercio: el repartidor lo compara con el que ve el comercio en su pantalla
  function solicitudesDe(pedidos) {
    const cs = [...new Set(pedidos.map((o) => o.solicitud).filter(Boolean))];
    return cs.length ? `<p class="grupo-sol"><span>Solicitud${cs.length > 1 ? 'es' : ''} ${cs.map((c) => `<b>${c.slice(0, 3)}·${c.slice(3)}</b>`).join(' ')}</span><small>Debe coincidir con la del comercio</small></p>` : '';
  }
  // Bodega: una tarjeta propia (oscura), con cuántos paquetes lleva y de qué comercios, y su código para que se los reciban
  function bodegaHTML(pedidos) {
    const por = new Map();
    pedidos.forEach((o) => { const c = comercioDe(o).nombre; por.set(c, (por.get(c) || 0) + 1); });
    return `
      <article class="bodega-card">
        <div class="bodega-top">
          <span class="bodega-ico" aria-hidden="true">${PASO_ICONO.bodega}</span>
          <div><span class="prep-kicker">Entrega en</span><b>Bodega LoEntrego</b></div>
        </div>
        <div class="bodega-cifra"><b>${pedidos.length}</b><span>${pedidos.length === 1 ? 'paquete contigo' : 'paquetes contigo'}</span></div>
        <ul class="bodega-de" role="list">${[...por].map(([c, k]) => `<li><span class="prep-avatar" aria-hidden="true">${initials(c)}</span><span>${escapeHTML(c)}</span><b>${k}</b></li>`).join('')}</ul>
        <button type="button" class="btn btn-primary bodega-codigo" data-action="ver-carnet">${icon.barras}<span>Mostrar mi código en bodega</span></button>
        <p class="bodega-ayuda">En la bodega escanean tu código y te reciben todos los paquetes con un toque.</p>
        <details class="grupo-lista bodega-lista">
          <summary>Ver ${pedidos.length === 1 ? 'la guía' : `las ${pedidos.length} guías`}<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg></summary>
          <ul role="list">${[...pedidos].sort((a, b) => a.codigo.localeCompare(b.codigo)).map((o) => `
            <li><button type="button" data-action="open-job" data-id="${o.id}"><span class="grupo-guia">${formatGuia(o.codigo)}</span><span class="grupo-para">${escapeHTML(comercioDe(o).nombre)}</span></button></li>`).join('')}</ul>
        </details>
      </article>`;
  }
  const seccion = (titulo, n, cuerpo, mas = '') => `<section class="momento"><div class="section-head"><h2 class="section-title">${titulo}</h2>${n ? `<span class="count-chip">${n}</span>` : ''}${mas}</div>${cuerpo}</section>`;
  const aviso = (titulo, texto, accion = '', tono = '') => `<div class="aviso"${tono ? ` data-tono="${tono}"` : ''}><b>${titulo}</b><p>${texto}</p>${accion}</div>`;
  const BTN_ESCANEAR = `<button type="button" class="btn btn-primary" data-action="abrir-escaner">${'__SCAN__'}<span>Escanear pedidos</span></button>`;

  // ---------- Entregar: la parada actual grande y las próximas en línea, una por una ----------
  function entregaHTML(all) {
    const lista = ruta(all);
    const o = lista[0];
    const hechos = entregasHechas(all), total = hechos + lista.length;
    const nav = mapsUrl(o);
    return `
      <section class="momento entrega">
        <span class="ruta-barra entrega-barra" aria-hidden="true"><i style="--p:${total ? hechos / total : 0}"></i></span>
        <article class="parada" data-id="${o.id}">
          <div class="parada-cab"><span class="parada-num">${hechos + 1}</span><span class="ticket-code">${formatGuia(o.codigo)}</span>${o.reintentos > 0 ? `<span class="ticket-intento">Intento ${o.reintentos + 1}</span>` : ''}
            <span class="parada-cobro${o.cobro > 0 ? '' : ' pagado'}">${o.cobro > 0 ? `Cobrar <b>${money(o.cobro)}</b>` : 'Ya pagado'}</span></div>
          <h3 class="parada-nombre">${escapeHTML(o.nombre)}</h3>
          <p class="parada-dir">${escapeHTML(o.direccion)}</p>
          ${o.notas ? `<p class="parada-nota">${escapeHTML(o.notas)}</p>` : ''}
          <div class="parada-acc">
            <a class="btn btn-primary parada-nav" href="${nav}" target="_blank" rel="noopener">${icon.nav}<span>Ir con Google Maps</span></a>
            ${o.telefono ? `<a class="parada-mini" href="tel:+57${o.telefono}" aria-label="Llamar a ${escapeHTML(o.nombre)}">${icon.phone}</a>` : ''}
            <button type="button" class="parada-mini" data-action="open-job" data-id="${o.id}" aria-label="Ver el detalle">${icon.info}</button>
          </div>
          <button type="button" class="btn btn-primary btn-block entregar-btn" data-action="entregar" data-id="${o.id}">${icon.camara}<span>Entregar · tomar fotos</span></button>
          <button type="button" class="btn btn-ghost btn-block fail-btn" data-action="ruta-fail" data-id="${o.id}">No se pudo entregar</button>
        </article>
        ${lista.length > 1 ? `
        <details class="proximas">
          <summary>${lista.length === 2 ? 'Después: 1 parada más' : `Después: ${lista.length - 1} paradas más`}<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg></summary>
        <ol class="paradas" role="list">${lista.slice(1).map((x, i) => `
          <li><button type="button" data-action="open-job" data-id="${x.id}">
            <span class="paradas-n">${hechos + 2 + i}</span>
            <span class="paradas-txt"><b>${escapeHTML(x.nombre)}</b><small>${escapeHTML(x.direccion)}</small></span>
            <span class="paradas-cobro${x.cobro > 0 ? '' : ' pagado'}">${x.cobro > 0 ? money(x.cobro) : 'Pagado'}</span>
          </button></li>`).join('')}</ol>
        </details>` : '<p class="ultima">Es la última parada de tu ruta.</p>'}
        <button type="button" class="guia-link" data-action="abrir-escaner">Escanear más pedidos</button>
      </section>`;
  }

  // Al empezar las entregas: escanear en bodega, paquete por paquete; la ruta sale en ese orden
  const inicioEntregas = (listos = 0) => `
    <section class="momento inicio">
      <ol class="inicio-pasos">
        <li><span>1</span><p><b>Escanea cada paquete</b> que vas a llevar, uno por uno.</p></li>
        <li><span>2</span><p><b>Tu ruta sale en ese orden:</b> el primero que escanees es la primera parada.</p></li>
        <li><span>3</span><p><b>Entrégalos paso a paso</b>, con foto del lugar, de quien recibe y del pago.</p></li>
      </ol>
      ${listos ? `<p class="inicio-nota">${pl(listos, 'pedido tuyo ya está', 'pedidos tuyos ya están')} en bodega.</p>` : ''}
      ${BTN_ESCANEAR}
    </section>`;

  // ---------- El día en tres pasos: recoger → bodega → entregar (siempre visibles; cada uno se puede revisar) ----------
  //  La jornada va de 2:00 a. m. a 2:00 a. m. (Bogotá), igual que en la base
  const jornada = (t) => new Date(new Date(t).getTime() - 7 * 3600e3).toISOString().slice(0, 10);
  const esHoy = (iso) => !!iso && jornada(iso) === (store.all().find((o) => o.hoy)?.hoy || jornada(Date.now()));   // la jornada de hoy la dice el servidor
  const paso_ = (o, e) => (o.historial || []).some(([x]) => x === e);
  function diaDe(all, n) {
    const recogidos = all.filter((o) => meToca(o).recoger && (o.recogido_en ? esHoy(o.recogido_en) : !REAL && paso_(o, 'recogido')));
    const enBodega = all.filter((o) => meToca(o).recoger && !['por_recoger', 'recogido'].includes(o.estado) && (o.en_bodega_en ? esHoy(o.en_bodega_en) : !REAL && paso_(o, 'en_bodega')));
    const entregas = all.filter((o) => meToca(o).entregar && paso_(o, 'en_reparto') && ['entregado', 'devolucion', 'no_entregado'].includes(o.estado));
    return { recogidos, enBodega, entregas, porRecoger: n.recoger, porLlevar: n.llevar, enRuta: ruta(all) };
  }
  let revisando = '';
  const PASO_TXT = { recoger: 'Recoger', bodega: 'Bodega', entregar: 'Entregar' };
  // Un dibujito para cada paso: la tienda donde recoge, la bodega y la casa del cliente
  const PASO_ICONO = {
    recoger: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9.5 5.6 4h12.8L20 9.5"/><path d="M4 9.5c0 1.4 1.1 2.5 2.7 2.5S9.3 10.9 9.3 9.5c0 1.4 1.2 2.5 2.7 2.5s2.7-1.1 2.7-2.5c0 1.4 1.1 2.5 2.6 2.5S20 10.9 20 9.5"/><path d="M5.5 12v8h13v-8M10 20v-4.5h4V20"/></svg>',
    bodega: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 9.5 12 4l9 5.5V20H3Z"/><path d="M7 20v-7h10v7M7 16.5h10"/></svg>',
    entregar: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11Z"/><path d="m9.5 9.8 2.5-1.4 2.5 1.4v2.8l-2.5 1.4-2.5-1.4Z"/></svg>',
  };
  function pasosHTML(d, actual) {
    const orden = ['recoger', 'bodega', 'entregar'], k = orden.indexOf(actual);
    const sub = {
      recoger: d.porRecoger.length ? `${d.recogidos.length} de ${d.recogidos.length + d.porRecoger.length}` : d.recogidos.length ? pl(d.recogidos.length, 'recogido', 'recogidos') : k === 0 ? 'Esperando asignación' : 'Sin recogidas hoy',
      bodega: d.porLlevar.length ? `${d.porLlevar.length} por llevar` : d.enBodega.length ? pl(d.enBodega.length, 'entregado', 'entregados') : k > 1 ? 'Sin llevar hoy' : 'Después',
      entregar: d.entregas.length || d.enRuta.length ? `${d.entregas.length} de ${d.entregas.length + d.enRuta.length}` : k === 2 ? 'Por cargar' : 'Al final',
    };
    return `<nav class="pasos-dia" aria-label="Tu día">${orden.map((x, i) => {
      // Un paso anterior sin nada hecho hoy no es "completado": queda neutro (—), no con ✓
      const hizo = { recoger: d.recogidos.length, bodega: d.enBodega.length, entregar: d.entregas.length }[x];
      const estado = i < k ? (hizo ? 'hecho' : 'vacio') : i === k ? 'actual' : 'pendiente';
      return `<button type="button" class="paso-dia" data-action="ver-paso" data-paso="${x}" data-estado="${estado}" aria-pressed="${revisando === x}" ${estado === 'actual' ? 'aria-current="step"' : ''}>
        <span class="paso-bola">${PASO_ICONO[x]}${estado === 'hecho' ? `<i class="paso-ok">${icon.check}</i>` : ''}</span>
        <span class="paso-txt"><b>${PASO_TXT[x]}</b><small>${sub[x]}</small></span>
      </button>`;
    }).join('<i class="paso-linea" aria-hidden="true"></i>')}</nav>`;
  }
  // Lo hecho en un paso, agrupado (por comercio al recoger); cada pedido abre su detalle
  function revisarHTML(x, d) {
    const conf = {
      recoger: { titulo: 'Lo que recogiste hoy', lista: [...d.recogidos, ...d.porRecoger], vacio: 'Hoy no tienes recogidas.', grupo: (o) => comercioDe(o).nombre, hora: (o) => o.recogido_en },
      bodega: { titulo: 'Lo que llevaste a la bodega', lista: [...d.enBodega, ...d.porLlevar], vacio: 'Todavía no has entregado nada en la bodega.', grupo: () => 'Bodega LoEntrego', hora: (o) => o.en_bodega_en },
      entregar: { titulo: 'Tus entregas de hoy', lista: [...d.entregas, ...d.enRuta], vacio: 'Aún no has cargado pedidos para entregar.', grupo: (o) => (d.enRuta.includes(o) ? 'En tu ruta' : 'Ya entregados o con novedad'), hora: (o) => o.cerrado_en },
    }[x];
    const grupos = new Map();
    conf.lista.forEach((o) => { const g = conf.grupo(o); grupos.set(g, [...(grupos.get(g) || []), o]); });
    const horaTxt = (iso) => (iso ? new Date(iso).toLocaleTimeString('es-CO', { hour: 'numeric', minute: '2-digit', timeZone: 'America/Bogota' }) : '');
    return `<section class="revisar">
      <header class="revisar-head">
        <div><span class="prep-kicker">Revisar · ${PASO_TXT[x]}</span><h2 class="acomp-titulo">${conf.titulo}</h2>
        <p class="acomp-texto">${conf.lista.length ? 'Toca un pedido para ver su detalle, la hora y quién lo recibió.' : conf.vacio}</p></div>
        <button type="button" class="btn btn-ghost revisar-volver" data-action="ver-paso" data-paso="">${icon.flecha}<span>Volver a lo de ahora</span></button>
      </header>
      ${[...grupos].map(([g, l]) => {
        const ultima = l.map(conf.hora).filter(Boolean).sort().pop();
        return `<div class="revisar-grupo"><div class="revisar-grupo-head"><b>${escapeHTML(g)}</b><span>${pl(l.length, 'pedido', 'pedidos')}${ultima ? ' · ' + horaTxt(ultima) : ''}</span></div>
          <ul class="job-list" role="list">${l.map((o) => jobHTML(o)).join('')}</ul></div>`;
      }).join('')}
    </section>`;
  }

  // ---------- Lo que toca ahora ----------
  let pasoPrevio = '';
  function pintarMomento(all) {
    const n = Object.fromEntries([...ACTIVAS, 'esperar', 'hecho'].map((k) => [k, all.filter((o) => tarea(o) === k)]));
    const porLugar = (lista) => {
      const m = new Map();
      lista.forEach((o) => { const c = comercioDe(o); const g = m.get(c.nombre) || { ...c, pedidos: [] }; g.pedidos.push(o); m.set(c.nombre, g); });
      return [...m.values()].sort((a, b) => b.pedidos.length - a.pedidos.length);
    };
    // Los pasos del día: recoger → llevar a bodega → entregar
    const pasos = ['recoger', 'bodega', 'entregar'];   // siempre los tres, aunque hoy no recoja
    // Sin nada asignado todavía, el día empieza en Recoger (esperando): no se salta a Entregas
    const paso = n.recoger.length ? 'recoger' : n.llevar.length ? 'bodega' : all.length ? 'entregar' : 'recoger';
    const partes = [];
    const dia = diaDe(all, n);
    // En laptop los tres pasos viven fijos en el recuadro de la izquierda; en el celular, arriba del contenido
    const enRecuadro = window.LE.esLaptop();
    const pasosAqui = () => (enRecuadro ? '' : pasosHTML(dia, paso));
    const ph = $('#pasos-hero');
    if (ph) ph.innerHTML = enRecuadro ? pasosHTML(dia, paso) : '';
    const guia = (titulo, texto, extra = '') => {
      const k = pasos.indexOf(paso);
      return `${pasosAqui()}<header class="acomp">
        <span class="prep-kicker">${k > 0 && !dia.recogidos.length && !dia.enBodega.length ? '' : `Paso ${k + 1} de ${pasos.length} · `}${{ recoger: 'Recoger', bodega: 'Bodega', entregar: 'Entregas' }[paso]}</span>
        <div class="acomp-fila"><h2 class="acomp-titulo">${titulo}</h2>${extra}</div>
        <p class="acomp-texto">${texto}</p>
      </header>`;
    };

    if (revisando) {
      // Revisar lo que ya hizo (o lo que lleva) en un paso del día
      partes.push(pasosAqui());
      partes.push(revisarHTML(revisando, dia));
    } else if (!all.length) {
      partes.push(guia('Aún no tienes recogidas', 'Cuando te asignen recogidas aparecen aquí, comercio por comercio, y te llevo paso a paso: recoger, llevar a la bodega y entregar.'));
      partes.push(`<section class="momento"><div class="espera-card"><span class="espera-ico" aria-hidden="true">${PASO_ICONO.recoger}</span>
        <div><b>Esperando asignación</b><small>Te avisamos aquí apenas tengas pedidos por recoger.</small></div></div>
        <p class="espera-alt">¿Ya estás en la bodega para entregar? <button type="button" class="link-btn" data-action="abrir-escaner">Escanear pedidos</button></p></section>`);
    } else if (paso === 'recoger') {
      const lugares = porLugar(n.recoger), [ahora, ...despues] = lugares;
      partes.push(guia(`Recoge en ${escapeHTML(ahora.nombre)}`,
        lugares.length > 1 ? `Hoy recoges en ${lugares.length} comercios. Empieza por este: al llegar, muestra tu código y te entregan los ${ahora.pedidos.length} paquetes.`
          : `Al llegar, muestra tu código y te entregan ${ahora.pedidos.length === 1 ? 'el paquete' : `los ${ahora.pedidos.length} paquetes`} con un toque.`));
      partes.push(`<section class="momento">${grupoHTML({ kicker: 'Ahora', nombre: ahora.nombre, sub: ahora.direccion, pedidos: ahora.pedidos, mapa: ahora, tel: ahora.telefono, codigo: ' ' })}</section>`);
      if (despues.length) {
        partes.push(`<details class="despues"><summary>Luego, ${pl(despues.length, 'comercio más', 'comercios más')}<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg></summary>
          <div class="despues-lista">${despues.map((c) => grupoHTML({ kicker: 'Después', nombre: c.nombre, sub: c.direccion, pedidos: c.pedidos, mapa: c, tel: c.telefono })).join('')}</div></details>`);
      }
      partes.push(`<p class="acomp-sigue">${icon.flecha}Cuando recojas todo, te digo cómo seguir: llevarlos a la bodega.</p>`);
    } else if (paso === 'bodega') {
      partes.push(guia('Lleva todo a la bodega', 'Ve directo a la bodega con los paquetes que recogiste.'));
      partes.push(`<section class="momento">${bodegaHTML(n.llevar)}</section>`);
    } else if (n.repartir.length) {
      const lista = ruta(all), hechos = entregasHechas(all), o = lista[0];
      partes.push(guia(`Parada ${hechos + 1} <span>de ${hechos + lista.length}</span>`,
        `Lleva el paquete a ${escapeHTML(o.nombre)}. Al entregarlo, toma las fotos${o.cobro > 0 ? ` y cobra ${money(o.cobro)}` : ''}.`,
        `<button type="button" class="btn btn-ghost entrega-full" data-action="foco-abrir">${icon.expand}<span>Pantalla completa</span></button>`));
      partes.push(entregaHTML(all));
    } else if (n.devolver.length) {
      partes.push(guia('Devuelve en la bodega', `${pl(n.devolver.length, 'pedido no se pudo', 'pedidos no se pudieron')} entregar. Llévalos hoy a la bodega; si el cliente aparece, entrégalo desde el pedido.`));
      partes.push(`<section class="momento">${grupoHTML({ kicker: 'Devolver en', nombre: 'Bodega LoEntrego', pedidos: n.devolver, tono: 'alerta' })}</section>`);
    } else if (n.esperar.length && !n.recibir.length) {
      partes.push(guia('Espera tus pedidos', `${pl(n.esperar.length, 'pedido tuyo aún no llega', 'pedidos tuyos aún no llegan')} a la bodega. Te aviso aquí cuando estén listos.`));
    } else if (all.length && !n.recibir.length) {
      partes.push(guia('¡Terminaste por hoy!', 'No tienes nada pendiente. Si hay más paquetes en la bodega, escanéalos para seguir entregando.'));
      partes.push(`<section class="momento"><div class="aviso" data-tono="listo">${BTN_ESCANEAR}</div></section>`);
    } else {
      partes.push(guia('Carga tus pedidos en la bodega', 'Escanea cada paquete que vas a llevar. Tu ruta sale en el orden en que los escanees.'));
      partes.push(inicioEntregas(n.recibir.length));
    }
    // Al cambiar de paso, el acompañante lo dice
    if (!all.length) { /* aún cargando o sin pedidos: no se anuncia nada */ } else if (pasoPrevio && pasoPrevio !== paso) toast({ bodega: '¡Recogiste todo! Ahora lleva los pedidos a la bodega', entregar: '¡Listo en bodega! Ahora carga tus pedidos para entregar' }[paso] || 'Siguiente paso');
    if (all.length) pasoPrevio = paso;
    if (n.hecho.length) {
      partes.push(`<details class="hechos"><summary>Hechos hoy <span class="count-chip">${n.hecho.length}</span><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg></summary>
        <ul class="job-list" role="list">${ordenar(n.hecho).map((o) => jobHTML(o)).join('')}</ul></details>`);
    }
    // Solo repinta si cambió: así no se corta el deslizar ni se cierran las listas abiertas
    const el = $('#momento'), html = partes.join('').replace(/__SCAN__/g, icon.scan);
    if (el._html === html) return;
    const abiertos = $$('details[open]', el).map((d) => d.querySelector('summary')?.textContent);
    el._html = html; el.innerHTML = html;
    $$('details', el).forEach((d) => { if (abiertos.includes(d.querySelector('summary')?.textContent)) d.open = true; });
    const o = ruta(all)[0];
  }

  const icon = {
    phone: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.4 1.8.7 2.7a2 2 0 0 1-.5 2.1L8 9.8a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.7.7a2 2 0 0 1 1.7 2Z"/></svg>',
    map: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 21s-7-6.1-7-11.5a7 7 0 1 1 14 0C19 14.9 12 21 12 21Z"/><circle cx="12" cy="9.5" r="2.5"/></svg>',
    arrow: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>',
    scan: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 7V5a2 2 0 0 1 2-2h2M17 3h2a2 2 0 0 1 2 2v2M21 17v2a2 2 0 0 1-2 2h-2M7 21H5a2 2 0 0 1-2-2v-2M7 8v8M10 8v8M13 8v8M17 8v8"/></svg>',
    info: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.5"/></svg>',
    play: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.4-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5Z"/></svg>',
    billete: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2.5" y="6" width="19" height="12" rx="2.5"/><circle cx="12" cy="12" r="2.6"/><path d="M6 9.5v5M18 9.5v5"/></svg>',
    celular: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="6.5" y="2.5" width="11" height="19" rx="2.5"/><path d="M10.5 18.5h3"/></svg>',
    nav: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M20.6 3.4a1 1 0 0 0-1.06-.23l-16 6a1 1 0 0 0 .05 1.9l6.65 2.04 2.04 6.65a1 1 0 0 0 1.9.05l6-16a1 1 0 0 0-.23-1.06Z"/></svg>',
    flecha: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>',
    expand: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg>',
    camara: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 8.5A2.5 2.5 0 0 1 6.5 6h1.6l1.3-2h5.2l1.3 2h1.6A2.5 2.5 0 0 1 20 8.5v8a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 16.5Z"/><circle cx="12" cy="12.5" r="3.5"/></svg>',
    check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12 5 5 9-10"/></svg>',
    barras: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 5v14M7 5v14M10 5v14M14 5v14M16 5v14M20 5v14"/></svg>',
  };

  let currentId = null;
  matchMedia('(min-width: 768px)').addEventListener('change', () => render());
  on('ver-paso', (el) => {
    revisando = el.dataset.paso && revisando !== el.dataset.paso ? el.dataset.paso : '';
    render({ animate: true });
    $('#momento')?.scrollIntoView({ block: 'start', behavior: 'smooth' });
  });

  // ---------- Encabezado ----------
  function renderHero(all) {
    const done = all.filter((o) => o.estado === 'entregado' && meToca(o).entregar);
    const enMano = all.filter((o) => meToca(o).entregar && ['en_reparto', 'devolucion'].includes(o.estado));
    const v = {
      hechas: done.length,
      total: all.filter((o) => meToca(o).entregar && o.estado !== 'cancelado').length,
      cobrado: done.reduce((s, o) => s + (o.cobro || 0), 0),
      pendiente: enMano.reduce((s, o) => s + (o.cobro || 0), 0),
    };
    $$('[data-stat]').forEach((el) => { el.textContent = v[el.dataset.stat] ?? 0; });
    $$('[data-money]').forEach((el) => { el.textContent = money(v[el.dataset.money]); });
    // En el riel: $45 mil, $1,2 M
    const corto = (n) => (n >= 1e6 ? `$${(n / 1e6).toLocaleString('es-CO', { maximumFractionDigits: 1 })} M` : n >= 1e3 ? `$${Math.round(n / 1e3)} mil` : money(n));
    $$('[data-money-corto]').forEach((el) => { el.textContent = corto(v[el.dataset.moneyCorto] || 0); });
  }

  // ---------- Lista de pedidos ----------
  function pista(o) {
    if (tarea(o) === 'hecho' && meToca(o).recoger && !meToca(o).entregar && !FINALES.includes(o.estado)) return 'Entregado en bodega · tu parte terminó';
    if (o.estado === 'entregado') return 'Entregado';
    if (FINALES.includes(o.estado)) return ESTADOS[o.estado]?.label || '';
    if (o.estado === 'por_recoger') return meToca(o).recoger ? `Recoger en ${comercioDe(o).nombre}` : `Lo recoge ${o.repartidor_recoge || 'otro repartidor'}`;
    if (o.estado === 'recogido') return meToca(o).recoger ? 'Llevar a la bodega' : 'Va camino a la bodega';
    if (o.estado === 'en_bodega') return meToca(o).entregar ? 'En bodega: recógelo con tu código' : 'En bodega';
    if (o.estado === 'en_reparto') return 'Entregar al cliente';
    if (o.estado === 'devolucion') return 'Devolver a la bodega';
    return '';
  }
  function jobHTML(o, num) {
    const cobro = o.cobro > 0 ? `<span class="job-amount">${money(o.cobro)}</span>` : '<span class="job-amount paid">Pagado</span>';
    const intento = o.reintentos > 0 ? `<span class="job-intento">Intento ${o.reintentos + 1}</span>` : '';
    const recoger = mioRecoger(o);
    return `
      <li>
        <button type="button" class="order-item job-item" data-action="open-job" data-id="${o.id}" data-estado="${o.estado}" aria-haspopup="dialog">
          ${num ? `<span class="job-num" aria-label="Pedido ${num}">${num}</span>` : ''}
          <span class="job-main">
            <span class="job-hint">${pista(o)}${intento}</span>
            <span class="job-name">${escapeHTML(recoger ? comercioDe(o).nombre : o.nombre)}</span>
            <span class="job-sub">${escapeHTML(recoger ? comercioDe(o).direccion : o.direccion)}</span>
          </span>
          <span class="job-side">${cobro}<span class="job-code">${formatGuia(o.codigo)}</span></span>
          <span class="job-track">${trackHTML(o)}${statusPill(o.estado)}</span>
        </button>
      </li>`;
  }

  function render({ animate = false } = {}) {
    const all = REAL ? store.all() : store.all().filter((o) => (o.repartidor || 'r1') === 'r1');
    renderHero(all);
    pintarMomento(all);
    if (animate) window.LoEntregoMotion?.listChanged($$('.acomp, .grupo, .parada', $('#momento')));
    if (currentId && $('#sheet-job').dataset.state === 'open') renderJob(currentId);
    if (!$('#foco').hidden) pintarFoco();
  }

  // ---------- Hoja del pedido ----------
  function renderJob(id) {
    const o = store.get(id);
    if (!o) return;
    const recoger = mioRecoger(o) || (o.estado === 'por_recoger' && !meToca(o).entregar);
    const com = comercioDe(o);
    const destino = recoger ? com : o;
    const tel = recoger ? com.telefono : o.telefono;
    const finalizado = FINALES.includes(o.estado);
    const enReparto = o.estado === 'en_reparto' && meToca(o).entregar;
    const devolucion = o.estado === 'devolucion' && meToca(o).entregar;
    const guia = {
      por_recoger: meToca(o).recoger ? 'Muestra tu código en el comercio: ellos confirman que te lo entregaron.' : `Lo recoge ${escapeHTML(o.repartidor_recoge || 'otro repartidor')}.`,
      recogido: meToca(o).recoger ? 'Llévalo a la bodega. Allá muestran tu código y lo reciben con un toque.' : 'Va camino a la bodega.',
      en_bodega: meToca(o).entregar ? 'Está en bodega. Cuando estén todos te avisamos: muestra tu código y te los entregan.' : 'Está en bodega.',
      devolucion: 'No se pudo entregar: devuélvelo hoy en la bodega mostrando tu código. Si el cliente aparece, entrégalo aquí abajo.',
    }[o.estado];
    const kicker = recoger ? 'Recoger en' : enReparto ? 'Entregar a' : (ESTADOS[o.estado]?.label || '') + ' ·';

    $('#job-detail').innerHTML = `
      <div class="ticket">
        <div>${statusPill(o.estado)}<span class="ticket-code">${formatGuia(o.codigo)}</span>${o.reintentos > 0 ? `<span class="ticket-intento">Intento ${o.reintentos + (o.estado === 'devolucion' ? 0 : 1)}</span>` : ''}</div>
        <p class="ticket-kicker">${kicker}</p>
        <h2 class="ticket-name" id="job-name">${escapeHTML(recoger ? com.nombre : o.nombre)}</h2>
        <p class="ticket-amount"><span>${o.cobro > 0 ? (recoger ? 'Se cobra al entregar' : 'Cobrar al cliente') : 'Pedido ya pagado'}</span> <strong>${o.cobro > 0 ? money(o.cobro) : 'No cobrar'}</strong></p>
      </div>
      <div class="job-where">
        <p class="job-address">${escapeHTML(destino.direccion)}</p>
        ${recoger ? `<p class="job-for">Para: <b>${escapeHTML(o.nombre)}</b> · ${escapeHTML(o.direccion)}</p>` : ''}
        ${!recoger && o.notas ? `<p class="job-note">${escapeHTML(o.notas)}</p>` : ''}
      </div>
      ${guia ? `<p class="job-note job-guia">${guia}</p>` : ''}
      ${['por_recoger', 'recogido', 'en_bodega', 'devolucion'].includes(o.estado) && (meToca(o).recoger || meToca(o).entregar) ? `<button type="button" class="btn btn-ghost btn-block" data-action="ver-carnet">${icon.barras} Mostrar mi código</button>` : ''}
      ${finalizado ? '' : `
      <div class="quick-actions">
        ${tel ? `<a class="quick" href="tel:+57${tel}">${icon.phone}<span>Llamar</span></a>` : ''}
        <a class="quick" href="${mapsUrl(destino)}" target="_blank" rel="noopener">${icon.map}<span>Cómo llegar</span></a>
      </div>
      ${enReparto ? `<button type="button" class="btn btn-primary btn-block entregar-btn" data-action="entregar" data-id="${o.id}">${icon.camara}<span>Entregar · tomar fotos</span></button>
      <button type="button" class="btn btn-ghost btn-block fail-btn" data-action="open-fail">No se pudo entregar</button>` : ''}
      ${devolucion ? '<button type="button" class="btn btn-primary btn-block" data-action="entregar-al-final">El cliente apareció: entregado</button>' : ''}`}
      <span class="sheet-section-label">Seguimiento</span>
      <div class="detail-list">${timelineHTML(o)}</div>
      <span class="sheet-section-label">Datos del cliente</span>
      <dl class="detail-list">
        <div class="detail-row"><div><dt>Recibe</dt><dd>${escapeHTML(o.nombre)}</dd></div></div>
        <div class="detail-row"><div><dt>Celular</dt><dd><a href="tel:+57${o.telefono}">${formatPhone(o.telefono)}</a></dd></div></div>
        <div class="detail-row"><div><dt>Fecha de entrega</dt><dd>${window.LE.fechaEntrega(o)}</dd></div></div>
        <div class="detail-row"><div><dt>Dirección de entrega</dt><dd>${escapeHTML(o.direccion)}</dd></div></div>
        ${o.motivo ? `<div class="detail-row"><div><dt>Última novedad</dt><dd>${MOTIVOS[o.motivo] || '—'}${o.nota ? ' · ' + escapeHTML(o.nota) : ''}</dd></div></div>` : ''}
      </dl>`;
  }
  function openJob(id) {
    currentId = id; renderJob(id); openSheet('sheet-job');
    $$('[data-action="open-job"]').forEach((b) => b.toggleAttribute('data-activo', b.dataset.id === id && !b.classList.contains('quick')));
  }

  // ---------- Prueba de entrega: foto del lugar, de quien recibe y del pago (si había que cobrar) ----------
  const FOTOS = [
    { k: 'lugar', t: 'Lugar de entrega', h: 'La puerta, la portería o el sitio donde lo dejaste' },
    { k: 'persona', t: 'Quién recibió', h: 'La persona que recibió el paquete' },
    { k: 'pago', t: 'El pago', h: { efectivo: 'Los billetes que te dieron', virtual: 'El comprobante en el celular del cliente', '': 'El efectivo o el comprobante de la transferencia' } },
  ];
  let prueba = null;   // { id, metodo, fotos: { k: { estado: vacia|subiendo|lista|error, url } } }
  const pideFoto = (o, k) => k !== 'pago' || o.cobro > 0;
  function abrirPrueba(order) {
    const o = store.get(order.id) || order;
    if (!prueba || prueba.id !== o.id) {
      prueba = { id: o.id, metodo: '', fotos: {} };
      // Si ya había subido alguna (se cerró la app en la mitad), se muestran
      FOTOS.forEach(({ k }) => { prueba.fotos[k] = o[`foto_${k}`] ? { estado: 'lista', url: `/api/pedidos/${o.id}/foto/${k}` } : { estado: 'vacia' }; });
    }
    closeSheet($('#sheet-job'));
    pintarPrueba();
    openSheet('sheet-prueba');
  }
  function pintarPrueba() {
    const o = store.get(prueba.id); if (!o) return;
    const cobra = o.cobro > 0;
    const listas = FOTOS.filter(({ k }) => pideFoto(o, k)).every(({ k }) => prueba.fotos[k].estado === 'lista');
    const ok = listas && (!cobra || prueba.metodo);
    const faltan = FOTOS.filter(({ k }) => pideFoto(o, k) && prueba.fotos[k].estado !== 'lista').length;
    $('#prueba-cuerpo').innerHTML = `
      <span class="prep-kicker">Prueba de entrega · ${formatGuia(o.codigo)}</span>
      <h2 class="sheet-title" id="prueba-titulo">${escapeHTML(o.nombre)}</h2>
      <p class="sheet-sub">${escapeHTML(o.direccion)}</p>
      ${cobra ? `
      <div class="prueba-pago">
        <p><span>Cobrar al cliente</span><b>${money(o.cobro)}</b></p>
        <div class="prueba-metodo" role="radiogroup" aria-label="¿Cómo pagó?">
          ${[['efectivo', 'Efectivo', icon.billete], ['virtual', 'Virtual', icon.celular]].map(([v, t, ic]) => `<button type="button" role="radio" aria-checked="${prueba.metodo === v}" data-action="prueba-metodo" data-metodo="${v}">${ic}<span>${t}</span></button>`).join('')}
        </div>
      </div>` : '<p class="prueba-pagado">Pedido ya pagado: no cobres nada.</p>'}
      <div class="prueba-fotos">${FOTOS.filter(({ k }) => pideFoto(o, k)).map(({ k, t, h }, i) => {
        const f = prueba.fotos[k];
        return `<button type="button" class="foto-slot" data-action="prueba-foto" data-tipo="${k}" data-estado="${f.estado}">
          ${f.url ? `<img src="${f.url}" alt="">` : `<span class="foto-ico">${icon.camara}</span>`}
          <span class="foto-n">${f.estado === 'lista' ? icon.check : i + 1}</span>
          <span class="foto-txt"><b>${t}</b><small>${f.estado === 'subiendo' ? 'Subiendo…' : f.estado === 'error' ? 'No se subió: toca para intentar de nuevo' : f.estado === 'lista' ? 'Toca para tomarla de nuevo' : (typeof h === 'string' ? h : h[prueba.metodo])}</small></span>
        </button>`;
      }).join('')}</div>
      <button type="button" class="btn btn-primary btn-block sheet-action prueba-ok" data-action="prueba-ok"${ok ? '' : ' disabled'}>${ok ? `${icon.check}<span>Confirmar entrega</span>` : `<span>${faltan ? `Falta${faltan === 1 ? '' : 'n'} ${faltan} foto${faltan === 1 ? '' : 's'}` : 'Elige cómo pagó'}</span>`}</button>`;
  }
  // Reduce la foto a 1280 px y JPEG (unos 200 KB) antes de subirla
  async function reducir(archivo) {
    let img;
    try { img = await createImageBitmap(archivo, { imageOrientation: 'from-image' }); }
    catch { img = await new Promise((ok, mal) => { const i = new Image(); i.onload = () => ok(i); i.onerror = mal; i.src = URL.createObjectURL(archivo); }); }
    const k = Math.min(1, 1280 / Math.max(img.width, img.height));
    const c = Object.assign(document.createElement('canvas'), { width: Math.round(img.width * k), height: Math.round(img.height * k) });
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.72);
  }
  let tipoFoto = '';
  async function subirFoto(archivo) {
    const id = prueba.id, k = tipoFoto, f = prueba.fotos[k];
    let datos;
    try { datos = await reducir(archivo); } catch { toast('No se pudo leer la foto: tómala de nuevo', 'error'); return; }
    Object.assign(f, { estado: 'subiendo', url: datos, datos });
    pintarPrueba();
    try { if (REAL) await store.subirFoto(id, k, datos); f.estado = 'lista'; delete f.datos; navigator.vibrate?.(20); }
    catch (e) { f.estado = 'error'; toast(e.message, 'error'); }
    if (prueba?.id === id) pintarPrueba();
  }
  async function confirmarEntrega(btn) {
    const o = store.get(prueba.id);
    btn.disabled = true;
    let r;
    try { r = REAL ? await store.cambiarEstado(o.id, 'entregado', { metodo_pago: o.cobro > 0 ? prueba.metodo : 'ya_pagado' }) : store.setEstado(o.id, 'entregado'); }
    catch (e) { toast(e.message, 'error'); btn.disabled = false; return; }
    prueba = null;
    const origen = btn.getBoundingClientRect();
    closeSheet($('#sheet-prueba'));
    const hechas = entregasHechas(store.all()), quedan = ruta(store.all()).length;
    await window.LE.celebrar({ desde: { getBoundingClientRect: () => origen }, numero: hechas, unidad: hechas === 1 ? 'entrega hoy' : 'entregas hoy',
      kicker: r.cobro > 0 ? `Cobraste ${money(r.cobro)}` : 'Pedido entregado', titulo: quedan ? '¡Entregado!' : '¡Ruta completa!',
      sub: quedan ? `Vas muy bien. Te quedan ${pl(quedan, 'parada', 'paradas')}.` : 'Entregaste todo lo de hoy. Gracias por tu trabajo.', boton: quedan ? 'Siguiente parada' : 'Listo', duracion: quedan ? 3000 : 4200 });
    if (!$('#foco').hidden) siguientePendiente();
  }
  on('entregar', (el) => { const o = store.get(el.dataset.id); if (o) abrirPrueba(o); });
  on('prueba-metodo', (el) => { prueba.metodo = el.dataset.metodo; pintarPrueba(); });
  on('prueba-foto', (el) => { tipoFoto = el.dataset.tipo; const i = $('#prueba-input'); i.value = ''; i.click(); });
  on('prueba-ok', (el) => confirmarEntrega(el));

  // ---------- No se pudo entregar: novedad → devolución (reintento automático) ----------
  function openFail() {
    if (!currentId) return;
    const o = store.get(currentId);
    $('#fail-sub').textContent = `${formatGuia(o.codigo)} · ${o.nombre}. Queda como reintento ${o.reintentos + 1} y lo devuelves hoy en la bodega.`;
    $('#reason-options').innerHTML = Object.entries(MOTIVOS).map(([k, v]) => `
      <label class="reason"><input type="radio" name="motivo" value="${k}"><span>${v}</span></label>`).join('')
      + '<textarea class="field-input reason-nota" name="nota" rows="2" maxlength="300" placeholder="Cuéntanos qué pasó (obligatorio si es “Otro motivo”)"></textarea>';
    $('#fail-submit').disabled = true;
    closeSheet($('#sheet-job'));
    openSheet('sheet-fail');
  }

  // ---------- Mi código (carnet): 6 dígitos que cambian cada 30 s (sin la cédula: es un dato privado) ----------
  let carnet = null, carnetTimer = 0, ultimo = '', despierta = null;
  const codigoAbierto = () => !$('#codigo-full').hidden;
  async function verCarnet() {
    closeSheet($('#sheet-job')); closeSheet($('#sheet-account'));
    const capa = $('#codigo-full');
    clearTimeout(capa._cierre); capa.classList.remove('cerrando');
    capa.hidden = false;
    document.documentElement.classList.add('foco-abierto');
    $('.codigo-cerrar', capa).focus({ preventScroll: true });
    try { despierta = await navigator.wakeLock?.request('screen'); } catch { /* la pantalla puede apagarse sola */ }
    if (!carnet) {
      try { carnet = REAL ? await store.carnet() : { nombre: 'Repartidor de prueba', secreto: '3132333435363738393031323334353637383930' }; }
      catch (e) { $('#carnet-cuerpo').innerHTML = `<p class="codigo-ayuda">${escapeHTML(e.message)}</p>`; return; }
    }
    ultimo = '';
    pintarCarnet();
    clearInterval(carnetTimer);
    carnetTimer = setInterval(() => { if (!codigoAbierto()) { clearInterval(carnetTimer); return; } pintarCarnet(); }, 1000);
  }
  function cerrarCodigo() {
    if (!codigoAbierto()) return;
    ocultarConAnim($('#codigo-full'), () => { if ($('#foco').hidden) document.documentElement.classList.remove('foco-abierto'); });
    clearInterval(carnetTimer);
    despierta?.release?.(); despierta = null;
  }
  on('codigo-cerrar', cerrarCodigo);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && codigoAbierto()) { e.stopImmediatePropagation(); cerrarCodigo(); } }, true);
  async function pintarCarnet() {
    const { totp, barras, segundosRestantes, PASO } = window.LECarnet;
    const cod = await totp(carnet.secreto);
    const seg = segundosRestantes();
    if (cod !== ultimo) {
      const primero = !ultimo;
      ultimo = cod;
      $('#carnet-cuerpo').innerHTML = `
        <div class="cf${primero ? ' cf-entra' : ' cf-cambia'}">
          <div class="cf-quien"><span class="cf-avatar" aria-hidden="true">${initials(carnet.nombre)}</span><span><b>${escapeHTML(carnet.nombre)}</b><small>${icon.check}Repartidor de LoEntrego</small></span></div>
          <div class="cf-barras">${barras(cod, { alto: 100, modulo: 4, margen: 36 })}</div>
          <p class="cf-num" aria-label="Código ${cod.split('').join(' ')}">${cod.slice(0, 3)}<i></i>${cod.slice(3)}</p>
          <div class="cf-tiempo"><svg viewBox="0 0 36 36" aria-hidden="true"><circle cx="18" cy="18" r="15.5"/><circle class="cf-arco" cx="18" cy="18" r="15.5" pathLength="100"/></svg><span>Cambia en <b>${seg}</b> s</span></div>
        </div>
        <p class="cf-ayuda">Muéstralo en el comercio y en la bodega: lo escanean y confirman con un toque. Si no lo leen, que escriban los 6 números.</p>`;
    }
    const t = $('.cf-tiempo'); if (t) {
      t.querySelector('b').textContent = seg;
      t.querySelector('.cf-arco').style.strokeDashoffset = 100 - (seg / PASO) * 100;
      t.classList.toggle('poco', seg <= 5);
    }
  }

  // ---------- Escanear pedidos (fase de entrega) ----------
  //  Cada guía leída va a la API y queda a su nombre, en reparto. La cámara sigue abierta para la siguiente.
  const esGuia = (t) => /^\d{10}$/.test(String(t || ''));
  let pararCam = null, tomados = [], leidas = new Map();   // leidas: guía → hasta cuándo no se vuelve a leer
  function errorEsc(m) { const e = $('#esc-error'); e.textContent = m || ''; e.hidden = !m; }
  function cerrarCam() { if (pararCam) { pararCam(); pararCam = null; } }
  function pintarEscaneados() {
    $('#esc-cuenta').textContent = tomados.length;
    $('#esc-vacio').hidden = tomados.length > 0;
    $('#esc-lista').innerHTML = tomados.map((o, i) => `<li><span class="esc-n">${i + 1}</span><span><b>${escapeHTML(o.nombre)}</b><small>${formatGuia(o.codigo)} · ${escapeHTML(o.direccion)}</small></span></li>`).join('');
    const b = $('#esc-listo');
    b.disabled = !tomados.length && !ruta(store.all()).length;
    b.textContent = tomados.length ? `Empezar a entregar · ${pl2(tomados.length)}` : 'Empezar a entregar';
  }
  const pl2 = (n) => `${n} ${n === 1 ? 'pedido' : 'pedidos'}`;
  function abrirEscaner() {
    if (!faseEntrega(store.all())) { toast('Primero termina tus recogidas: luego escaneas lo que vas a entregar', 'error'); return; }
    tomados = []; leidas = new Map(); errorEsc(''); pintarEscaneados();
    $('#esc-guia').value = '';
    closeSheet($('#sheet-job'));
    openSheet('sheet-escaner');
    camara();
  }
  async function camara() {
    cerrarCam();
    const caja = $('#esc-camara');
    const hay = window.LEEscaner?.disponible();
    caja.hidden = !hay;
    if (!hay) { errorEsc('Este celular no deja usar la cámara aquí: escribe la guía abajo.'); return; }
    try {
      pararCam = await LEEscaner.escanear($('video', caja), (t) => { pararCam = null; tomar(t); },
        { validar: (t) => esGuia(t) && !(leidas.get(t) > Date.now()), manual: 'los 10 números de la guía' });
    } catch (e) { caja.hidden = true; errorEsc(e.message); }
  }
  async function tomar(codigo) {
    codigo = String(codigo).replace(/\D/g, '');
    if (!esGuia(codigo)) { errorEsc('La guía tiene 10 números, por ejemplo 100 000 0008'); return; }
    leidas.set(codigo, Date.now() + 5000);   // el mismo paquete frente a la cámara no se lee en bucle
    try {
      const o = await store.tomar(codigo);
      leidas.set(codigo, Infinity);
      tomados.push(o); errorEsc('');
      const fl = $('#esc-flash'); fl.classList.remove('ok'); void fl.offsetWidth; fl.classList.add('ok');
      navigator.vibrate?.([30, 40, 30]);
      pintarEscaneados();
    } catch (e) {
      navigator.vibrate?.(200);
      errorEsc(`${formatGuia(codigo)}: ${e.message}`);
    }
    if ($('#sheet-escaner').dataset.state === 'open' && !$('#esc-camara').hidden) camara();
  }
  document.addEventListener('le:sheet-close', (e) => { if (e.detail?.id === 'sheet-escaner') cerrarCam(); });

  // ---------- Pantalla completa: un pedido a la vez ----------
  //  Recorre los pedidos pendientes en el mismo orden de la lista. Lo que se va cerrando queda marcado y se sigue con el próximo.
  const foco = { ids: [], i: 0 };
  function abrirFoco() {
    const pend = ruta(store.all());
    if (!pend.length) return;
    const antes = foco.ids[foco.i];
    foco.ids = pend.map((o) => o.id);
    foco.i = Math.max(0, foco.ids.indexOf(antes));
    if (tarea(store.get(foco.ids[foco.i])) === 'hecho') foco.i = 0;
    clearTimeout($('#foco')._cierre); $('#foco').classList.remove('cerrando');
    $('#foco').hidden = false;
    document.documentElement.classList.add('foco-abierto');
    pintarFoco();
    $('#foco [data-action="foco-cerrar"]').focus({ preventScroll: true });
  }
  // Oculta una pantalla completa después de su animación de salida
  function ocultarConAnim(el, luego) {
    el.classList.add('cerrando');
    el._cierre = setTimeout(() => { el.hidden = true; el.classList.remove('cerrando'); luego?.(); }, 260);
  }
  function cerrarFoco() {
    if ($('#foco').hidden || $('#foco').classList.contains('cerrando')) return;
    ocultarConAnim($('#foco'), () => { if ($('#codigo-full').hidden) document.documentElement.classList.remove('foco-abierto'); });
    render();
  }
  function moverFoco(n) {
    const j = foco.i + n;
    if (j < 0 || j >= foco.ids.length) return;
    foco.i = j; pintarFoco(true);
  }
  function siguientePendiente() {
    const k = foco.ids.findIndex((id, j) => j > foco.i && ACTIVAS.includes(tarea(store.get(id) || {})));
    const k0 = k >= 0 ? k : foco.ids.findIndex((id) => ACTIVAS.includes(tarea(store.get(id) || {})));
    if (k0 < 0) { cerrarFoco(); toast('¡Listo! No te quedan pedidos pendientes'); return; }
    foco.i = k0; pintarFoco(true);
  }
  function pintarFoco(nuevo = false) {
    const o = store.get(foco.ids[foco.i]);
    if (!o) { cerrarFoco(); return; }
    const t = tarea(o), recoger = mioRecoger(o), com = comercioDe(o);
    const lugar = recoger ? com : o;
    const listos = foco.ids.filter((id) => !ACTIVAS.includes(tarea(store.get(id) || {}))).length;
    $('#foco-cuenta').innerHTML = `<b>${foco.i + 1}</b> de ${foco.ids.length}`;
    $('#foco-barra').style.setProperty('--p', foco.ids.length ? listos / foco.ids.length : 0);
    $('#foco-ant').disabled = foco.i === 0;
    $('#foco-sig').disabled = foco.i >= foco.ids.length - 1;
    const cerrado = !ACTIVAS.includes(t);
    const html = `
      <article class="foco-card${cerrado ? ' foco-cerrado' : ''}" data-tarea="${t}">
        <div class="foco-cab"><span class="foco-num">${foco.i + 1}</span><span class="foco-hint">${pista(o)}</span>${o.reintentos > 0 ? `<span class="ticket-intento">Intento ${o.reintentos + 1}</span>` : ''}</div>
        <p class="foco-guia">${formatGuia(o.codigo)}</p>
        <h2 class="foco-nombre" id="foco-nombre">${escapeHTML(o.nombre)}</h2>
        <p class="foco-dir">${escapeHTML(o.direccion)}</p>
        ${recoger ? `<p class="foco-donde">Lo recoges en <b>${escapeHTML(com.nombre)}</b>${com.direccion ? ` · ${escapeHTML(com.direccion)}` : ''}</p>` : ''}
        ${o.notas && !recoger ? `<p class="ruta-nota">${escapeHTML(o.notas)}</p>` : ''}
        <p class="foco-cobro"><span>${o.cobro > 0 ? (o.estado === 'entregado' ? 'Cobrado' : t === 'repartir' || t === 'devolver' ? 'Cobrar al cliente' : 'Se cobra al entregar') : 'Pedido ya pagado'}</span><strong>${o.cobro > 0 ? money(o.cobro) : 'No cobrar'}</strong></p>
        ${cerrado ? `<p class="foco-listo">${icon.check}<span>${ESTADOS[o.estado]?.label || 'Listo'}</span></p>` : `
        <div class="quick-actions">
          ${(recoger ? com.telefono : o.telefono) ? `<a class="quick" href="tel:+57${recoger ? com.telefono : o.telefono}">${icon.phone}<span>Llamar</span></a>` : ''}
          <a class="quick" href="${mapsUrl(lugar)}" target="_blank" rel="noopener">${icon.map}<span>Cómo llegar</span></a>
          <button type="button" class="quick" data-action="open-job" data-id="${o.id}">${icon.info}<span>Detalle</span></button>
        </div>
        ${t === 'repartir' ? `<button type="button" class="btn btn-primary btn-block entregar-btn" data-action="entregar" data-id="${o.id}">${icon.camara}<span>Entregar · tomar fotos</span></button>
        <button type="button" class="btn btn-ghost btn-block fail-btn" data-action="ruta-fail" data-id="${o.id}">No se pudo entregar</button>` : ''}
        ${['recoger', 'llevar', 'recibir', 'devolver'].includes(t) ? `<button type="button" class="guia-codigo foco-codigo" data-action="ver-carnet">${icon.barras}<span><b>Mostrar mi código</b><small>${t === 'recoger' ? 'el comercio lo escanea y te entrega todo' : 'en la bodega lo escanean y listo'}</small></span></button>` : ''}`}
      </article>`;
    const cuerpo = $('#foco-cuerpo');
    if (cuerpo._html === html) return;   // sin cambios: no se corta el deslizar
    cuerpo._html = html; cuerpo.innerHTML = html;
    if (nuevo) { cuerpo.scrollTop = 0; cuerpo.firstElementChild.classList.add('foco-entra'); }
  }
  on('foco-abrir', abrirFoco);
  on('foco-cerrar', cerrarFoco);
  on('foco-mover', (el) => moverFoco(Number(el.dataset.n)));
  document.addEventListener('keydown', (e) => {
    if ($('#foco').hidden || $$('.sheet-overlay[data-state="open"]').length) return;
    if (e.key === 'Escape') cerrarFoco();
    else if (e.key === 'ArrowRight') moverFoco(1);
    else if (e.key === 'ArrowLeft') moverFoco(-1);
  });
  // Deslizar de lado (fuera del botón de entregado) cambia de pedido
  let x0 = null;
  document.addEventListener('pointerdown', (e) => { x0 = e.target.closest?.('#foco-cuerpo') && !e.target.closest('.swipe') ? [e.clientX, e.clientY] : null; });
  document.addEventListener('pointerup', (e) => {
    if (!x0) return;
    const dx = e.clientX - x0[0], dy = e.clientY - x0[1]; x0 = null;
    if (Math.abs(dx) > 70 && Math.abs(dx) > Math.abs(dy) * 1.6) moverFoco(dx < 0 ? 1 : -1);
  });

  // ---------- Acciones ----------
  on('open-job', (el) => openJob(el.dataset.id));
  on('open-fail', openFail);
  on('ver-carnet', verCarnet);
  on('abrir-escaner', abrirEscaner);
  on('esc-listo', () => { closeSheet($('#sheet-escaner')); render(); abrirFoco(); });
  on('ruta-fail', (el) => { currentId = el.dataset.id; openFail(); });
  on('entregar-al-final', () => { const o = store.get(currentId); if (o) abrirPrueba(o); });
  document.addEventListener('le:orders', () => render());

  document.addEventListener('DOMContentLoaded', () => {
    render();
    $('#prueba-input').addEventListener('change', (e) => { const f = e.target.files?.[0]; if (f && prueba) subirFoto(f); });
    $('#esc-form').addEventListener('submit', (e) => { e.preventDefault(); const v = $('#esc-guia').value; $('#esc-guia').value = ''; tomar(v); });
    const form = $('#fail-form');
    const listoFail = () => { const m = form.motivo.value; $('#fail-submit').disabled = !m || (m === 'otro' && !form.nota.value.trim()); };
    form.addEventListener('change', listoFail);
    form.addEventListener('input', listoFail);
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      if (!currentId || !form.motivo.value) return;
      if (!REAL) { const o = store.setEstado(currentId, 'devolucion', { motivo: form.motivo.value, reintentos: (store.get(currentId).reintentos || 0) + 1 }); closeSheet($('#sheet-fail')); toast(`Devolución · ${formatGuia(o.codigo)}`, 'error'); return; }
      $('#fail-submit').disabled = true;
      store.cambiarEstado(currentId, 'devolucion', { motivo: form.motivo.value, nota: form.nota.value.trim() || null })
        .then((o) => { closeSheet($('#sheet-fail')); toast(`Reintento ${o.reintentos} · devuélvelo hoy en la bodega`, 'error'); })
        .catch((err) => { listoFail(); toast(err.message, 'error'); });
    });
  });
})();
