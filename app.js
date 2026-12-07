/* Primer Paso · prototipo (sin backend): las ofertas vienen de data/offers.js (exportadas desde
 * Job Radar) y el perfil y el seguimiento de postulaciones se guardan en el navegador (localStorage). */
(() => {
  "use strict";

  const OFFERS = (window.OFFERS || []).filter(o => o.title);
  let $app = document.getElementById("app");
  const store = {
    get(key, fallback) {
      try { return JSON.parse(localStorage.getItem("pp:" + key)) ?? fallback; } catch { return fallback; }
    },
    set(key, value) { localStorage.setItem("pp:" + key, JSON.stringify(value)); },
  };

  const CARRERAS = ["Ingeniería Comercial", "Contador Auditor", "Administración de Empresas",
                    "Ingeniería Civil Industrial", "Economía", "Otra"];
  const REGIONES = ["RM", "O'Higgins", "Remoto"];
  const AREAS = ["Finanzas", "Comercial", "Control de Gestión", "Administración", "Marketing", "Personas",
                 "Operaciones", "Otras"];

  // Estados del seguimiento. "descartado" no cuenta como postulación: es una oferta que la persona
  // decidió no trabajar (o ya no le interesa) y queda archivada para poder recuperarla.
  const STATUSES = [
    { id: "postulado",  label: "Postulé",        icon: "✅" },
    { id: "contactado", label: "Me contactaron", icon: "📞" },
    { id: "entrevista", label: "Entrevista",     icon: "📅" },
    { id: "oferta",     label: "Oferta",         icon: "🎉" },
    { id: "rechazado",  label: "Rechazado",      icon: "❌" },
    { id: "descartado", label: "Descartada",     icon: "🙈" },
  ];
  const PIPELINE = ["postulado", "contactado", "entrevista", "oferta"];
  const ARCHIVED = ["rechazado", "descartado"];
  const RESPONDED = ["contactado", "entrevista", "oferta", "rechazado"];
  const ADVANCED = ["contactado", "entrevista", "oferta"];
  const INTERVIEW = ["entrevista", "oferta"];
  const FOLLOW_UP_DAYS = 7;
  const WEEKS = 8;

  const defaultProfile = { nombre: "", carrera: "Ingeniería Comercial", regiones: ["RM", "O'Higgins", "Remoto"],
                           areas: AREAS.filter(a => a !== "Otras"), soloSinExperiencia: false };
  let profile = store.get("profile", null);

  // ------------------------------------------------------------------ migración y persistencia
  const statusInfo = id => STATUSES.find(s => s.id === id) || STATUSES[0];

  function normalizeApp(entry) {
    if (!entry || !entry.status) return null;
    if (Array.isArray(entry.history)) {
      return {
        status: entry.status,
        appliedAt: entry.appliedAt ?? null,
        statusAt: entry.statusAt ?? (entry.history[entry.history.length - 1]?.date || today()),
        history: entry.history.filter(h => h && h.status && h.date),
        snapshot: entry.snapshot || null,
      };
    }
    // Formato antiguo: { status, date }
    const date = entry.date || today();
    return {
      status: entry.status,
      appliedAt: entry.status === "descartado" ? null : date,
      statusAt: date,
      history: [{ status: entry.status, date }],
      snapshot: entry.snapshot || null,
    };
  }

  let apps = {};
  for (const [id, entry] of Object.entries(store.get("apps", {}))) {
    const app = normalizeApp(entry);
    if (app) apps[id] = app;
  }
  // Migración del antiguo "ocultar" a "descartada".
  const legacyHidden = store.get("hidden", []);
  if (Array.isArray(legacyHidden) && legacyHidden.length) {
    for (const id of legacyHidden) {
      if (!apps[id]) {
        apps[id] = { status: "descartado", appliedAt: null, statusAt: today(),
                     history: [{ status: "descartado", date: today() }], snapshot: null };
      }
    }
    localStorage.removeItem("pp:hidden");
  }
  store.set("apps", apps);

  let ui = { q: "", regiones: null, areas: null, fuente: "", sort: "recientes", shown: 20,
             showDiscarded: false, appTab: "abiertas" };

  // ------------------------------------------------------------------ utilidades
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const norm = s => String(s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const today = () => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  };
  const daysSince = d => d ? Math.max(0, Math.floor((Date.now() - new Date(d + "T12:00:00").getTime()) / 864e5)) : null;
  const fmtDate = d => d ? new Date(d + "T12:00:00").toLocaleDateString("es-CL", { day: "numeric", month: "short" }) : "";
  const pct = (a, b) => b ? Math.round(a / b * 100) : 0;
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  const byId = id => OFFERS.find(o => o.id === Number(id));
  const snapshot = o => ({ id: o.id, title: o.title, company: o.company, source: o.source,
                           area: o.area, region: o.region, url: o.url });
  function toast(msg) {
    const t = document.getElementById("toast");
    t.textContent = msg; t.hidden = false;
    clearTimeout(toast.t); toast.t = setTimeout(() => (t.hidden = true), 2200);
  }
  function saveApps() { store.set("apps", apps); updateNav(); }
  const trackedCount = () => Object.values(apps).filter(a => a.status !== "descartado").length;
  function updateNav() {
    const n = trackedCount(), el = document.getElementById("nav-count");
    el.textContent = n; el.hidden = !n;
    const route = location.hash.replace("#/", "").split("?")[0];
    document.querySelectorAll("[data-nav]").forEach(a => a.classList.toggle("active", a.dataset.nav === route));
  }
  const expLabel = o => o.years === 0 ? "Sin experiencia" : o.years > 0 ? `${o.years} año${o.years > 1 ? "s" : ""}` : "Experiencia no indicada";
  const seniorityTag = o => o.seniority === "junior" ? `<span class="tag green">Junior</span>` : "";

  // ------------------------------------------------------------------ seguimiento (fechas)
  function setStatus(id, status, offer) {
    id = String(id);
    const now = today();
    if (!status) { delete apps[id]; saveApps(); return; }
    const prev = apps[id];
    if (!prev) {
      apps[id] = {
        status,
        appliedAt: status === "descartado" ? null : now,
        statusAt: now,
        history: [{ status, date: now }],
        snapshot: offer ? snapshot(offer) : null,
      };
    } else {
      if (prev.status === status) return;
      prev.history = prev.history || [];
      if (status !== "descartado" && !prev.appliedAt) prev.appliedAt = now;
      prev.history.push({ status, date: now });
      prev.status = status;
      prev.statusAt = now;
      if (offer) prev.snapshot = snapshot(offer);
    }
    saveApps();
  }

  function setAppliedAt(id, value) {
    const app = apps[String(id)];
    if (!app) return;
    app.appliedAt = value || null;
    const first = (app.history || []).find(h => h.status === "postulado");
    if (first) { if (value) first.date = value; }
    else if (value) app.history.unshift({ status: "postulado", date: value });
    saveApps();
  }

  function appEntries() {
    const fallback = { id: 0, title: "(oferta ya no disponible)", company: "", source: "", area: "", url: "" };
    return Object.entries(apps)
      .map(([id, a]) => ({ ...a, id: Number(id), offer: byId(id) || a.snapshot || fallback }))
      .sort((a, b) => String(b.appliedAt || b.statusAt || "").localeCompare(String(a.appliedAt || a.statusAt || "")));
  }

  function historyChips(app) {
    return (app.history || [])
      .filter(h => h.status !== "descartado")
      .map(h => {
        const s = statusInfo(h.status);
        return `<span class="ev">${s.icon} ${s.label} · ${fmtDate(h.date)}</span>`;
      }).join("");
  }

  // ------------------------------------------------------------------ landing
  function renderHome() {
    const fuentes = new Set(OFFERS.map(o => o.source)).size;
    const empresas = new Set(OFFERS.map(o => o.company).filter(Boolean)).size;
    const sample = OFFERS.filter(o => o.company && o.title.length < 45 && o.match >= 70).slice(0, 3);
    $app.innerHTML = `
      <section class="hero">
        <div>
          <span class="eyebrow">Para recién egresados · Chile</span>
          <h1>Tu primer trabajo, <em>sin revisar 25 portales</em>.</h1>
          <p class="lead">Primer Paso busca por ti en portales de empleo, páginas de "trabaja con nosotros",
            Instagram, LinkedIn y el sector público, y te muestra solo ofertas junior de tu carrera y tu región.</p>
          <div class="actions">
            <a class="btn" href="#/perfil">Crear mi perfil gratis</a>
            <a class="btn btn-ghost" href="#/ofertas">Ver ofertas de hoy</a>
            <a class="btn btn-ghost" href="#/postulaciones">Mi seguimiento</a>
          </div>
          <div class="stats">
            <div><b>${OFFERS.length}</b><span>ofertas junior filtradas</span></div>
            <div><b>${empresas}+</b><span>empresas</span></div>
            <div><b>25+</b><span>fuentes revisadas 4 veces al día</span></div>
          </div>
        </div>
        <div class="phone" aria-hidden="true"><div class="phone-screen">
          ${sample.map(o => `<div class="mini"><b>${esc(o.title)}</b>${esc(o.company || o.source)}
            <div class="row"><span>${esc(o.region)}</span><span>✓ ${o.match}% match</span></div></div>`).join("")}
          <div class="mini"><b>✅ Postulé · 📞 Me llamaron</b>Tu seguimiento se arma solo.</div>
        </div></div>
      </section>

      <section class="section">
        <h2>Cómo funciona</h2>
        <div class="grid-3">
          <div class="card"><div class="num">1</div><h3>Cuéntanos qué buscas</h3>
            <p class="muted">Tu carrera, región y áreas de interés. Nada más: sin CV obligatorio.</p></div>
          <div class="card"><div class="num">2</div><h3>Buscamos y filtramos</h3>
            <p class="muted">Descartamos senior, prácticas, otras carreras, otras regiones, ofertas extranjeras y duplicados.</p></div>
          <div class="card"><div class="num">3</div><h3>Postula y sigue tus fechas</h3>
            <p class="muted">Marca "Postulé" y luego "Me contactaron", "Entrevista" o "Rechazado".
              Tu tablero guarda cuándo postulaste y cómo avanza tu búsqueda.</p></div>
        </div>
      </section>

      <section class="section">
        <h2>Dónde buscamos</h2>
        <p class="muted">Incluido el <b>mercado oculto</b>: ofertas que nunca llegan a los grandes portales.</p>
        <div class="logos">${["trabajando.cl", "Laborum", "Computrabajo", "ChileTrabajos", "Get on Board", "Empleos Públicos",
          "LinkedIn", "Instagram", "Facebook", "Muévete (Falabella)", "Mercado Libre", "Agrosuper", "Codelco",
          "OMIL", "Buk", "Workday", "SuccessFactors", "Trabaja con nosotros"].map(x => `<span>${x}</span>`).join("")}</div>
        <div class="cta-band">
          <h2>${fuentes} fuentes con ofertas activas hoy.</h2>
          <a class="btn btn-accent" href="#/perfil">Empezar</a>
        </div>
      </section>`;
  }

  // ------------------------------------------------------------------ perfil
  function chipGroup(name, options, selected, multi = true) {
    return `<div class="chips" data-group="${name}" data-multi="${multi}">${options.map(o =>
      `<button type="button" class="chip" data-value="${esc(o)}" aria-pressed="${multi ? selected.includes(o) : selected === o}">${esc(o)}</button>`
    ).join("")}</div>`;
  }
  function renderProfile() {
    const p = profile || defaultProfile;
    $app.innerHTML = `
      <div class="narrow">
        <h1>${profile ? "Mi perfil" : "Crea tu perfil"}</h1>
        <p class="muted">Usamos esto para mostrarte solo lo que te sirve. Puedes cambiarlo cuando quieras.</p>
        <form id="profile-form" class="card">
          <div class="field"><label for="nombre">¿Cómo te llamas?</label>
            <input id="nombre" type="text" placeholder="Tu nombre" value="${esc(p.nombre)}" autocomplete="given-name"></div>
          <div class="field"><span class="label">Carrera</span>${chipGroup("carrera", CARRERAS, p.carrera, false)}</div>
          <div class="field"><span class="label">¿Dónde quieres trabajar?</span>${chipGroup("regiones", REGIONES, p.regiones)}</div>
          <div class="field"><span class="label">Áreas que te interesan</span>${chipGroup("areas", AREAS, p.areas)}</div>
          <div class="field"><span class="label">Experiencia</span>
            ${chipGroup("exp", ["Recién egresado (0 años)", "Hasta 1 año"], p.soloSinExperiencia ? "Recién egresado (0 años)" : "Hasta 1 año", false)}</div>
          <button class="btn" type="submit">Guardar y ver mis ofertas</button>
        </form>
      </div>`;
    $app.querySelectorAll(".chips").forEach(group => group.addEventListener("click", e => {
      const chip = e.target.closest(".chip"); if (!chip) return;
      if (group.dataset.multi === "true") chip.setAttribute("aria-pressed", chip.getAttribute("aria-pressed") !== "true");
      else group.querySelectorAll(".chip").forEach(c => c.setAttribute("aria-pressed", c === chip));
    }));
    document.getElementById("profile-form").addEventListener("submit", e => {
      e.preventDefault();
      const picked = g => [...$app.querySelectorAll(`[data-group="${g}"] [aria-pressed="true"]`)].map(c => c.dataset.value);
      profile = {
        nombre: document.getElementById("nombre").value.trim(),
        carrera: picked("carrera")[0] || defaultProfile.carrera,
        regiones: picked("regiones").length ? picked("regiones") : REGIONES,
        areas: picked("areas").length ? picked("areas") : AREAS,
        soloSinExperiencia: picked("exp")[0]?.startsWith("Recién") || false,
      };
      store.set("profile", profile);
      ui.regiones = ui.areas = null;
      toast("Perfil guardado");
      location.hash = "#/ofertas";
    });
  }

  // ------------------------------------------------------------------ ofertas
  function currentFilters() {
    const p = profile || defaultProfile;
    return { regiones: ui.regiones ?? p.regiones, areas: ui.areas ?? p.areas, soloSinExp: p.soloSinExperiencia };
  }
  function filteredOffers() {
    const f = currentFilters(), q = norm(ui.q);
    let list = OFFERS.filter(o =>
      (ui.showDiscarded || apps[o.id]?.status !== "descartado") &&
      (f.regiones.includes(o.region) || o.region === "Sin indicar") &&
      f.areas.includes(o.area) &&
      (!f.soloSinExp || o.years <= 0) &&
      (!ui.fuente || o.source === ui.fuente) &&
      (!q || norm(`${o.title} ${o.company} ${o.location}`).includes(q)));
    if (ui.sort === "match") list = [...list].sort((a, b) => b.match - a.match);
    return list;
  }
  function offerCard(o) {
    const app = apps[o.id];
    const st = app?.status;
    const info = st ? statusInfo(st) : null;
    return `<article class="offer" data-id="${o.id}">
      <div>
        <h3>${esc(o.title)}</h3>
        <div class="company">${esc(o.company || "Empresa no indicada")} · ${esc(o.location || "Ubicación no indicada")}</div>
      </div>
      <div class="side"><div class="match">${o.match}%<small>match</small></div></div>
      <div class="meta">
        ${seniorityTag(o)}
        <span class="tag ${o.years === 0 ? "green" : ""}">${expLabel(o)}</span>
        <span class="tag brand">${esc(o.area)}</span>
        <span class="tag">${esc(o.source)}</span>
        ${o.deadline ? `<span class="tag warn">Cierra ${fmtDate(o.deadline)}</span>` : ""}
        ${o.date ? `<span class="tag">Detectada ${fmtDate(o.date)}</span>` : ""}
        ${info ? `<span class="tag status-tag ${st}">${info.icon} ${info.label}${app.statusAt ? ` · ${fmtDate(app.statusAt)}` : ""}</span>` : ""}
      </div>
      ${o.excerpt ? `<p class="excerpt">${esc(o.excerpt)}</p>` : ""}
      <div class="actions">
        <a class="btn btn-sm" href="${esc(o.url)}" target="_blank" rel="noopener noreferrer">Ver y postular ↗</a>
        ${!st ? `<button class="status-btn" data-act="postulado">✅ Postulé</button>` : ""}
        <select class="follow-select" data-act="status" aria-label="Mi seguimiento">
          <option value="">Sin seguimiento</option>
          ${STATUSES.map(s => `<option value="${s.id}" ${st === s.id ? "selected" : ""}>${s.icon} ${s.label}</option>`).join("")}
        </select>
        ${st === "descartado" ? `<button class="status-btn" data-act="restore">↩ Volver a ofertas</button>` : ""}
        ${st !== "descartado" ? `<button class="status-btn" data-act="hide">🙈 Descartar</button>` : ""}
      </div>
    </article>`;
  }
  function renderOffers() {
    const f = currentFilters();
    const fuentes = [...new Set(OFFERS.map(o => o.source))].sort();
    $app.innerHTML = `
      <div class="page-head">
        <div><h1>${profile?.nombre ? `Hola ${esc(profile.nombre)}, tus ofertas` : "Tus ofertas"}</h1>
          <p class="muted" id="count" style="margin:4px 0 0"></p></div>
        <div style="display:flex;gap:8px;min-width:min(100%,420px)">
          <input id="q" type="search" placeholder="Buscar cargo, empresa o comuna" value="${esc(ui.q)}">
          <select id="sort" style="width:auto"><option value="recientes">Recientes</option><option value="match">Mejor match</option></select>
        </div>
      </div>
      <div class="layout">
        <aside class="filters card">
          <div><h4>Región</h4>${chipGroup("f-regiones", REGIONES, f.regiones)}</div>
          <div><h4>Área</h4>${chipGroup("f-areas", AREAS, f.areas)}</div>
          <div><h4>Fuente</h4><select id="fuente"><option value="">Todas</option>
            ${fuentes.map(s => `<option ${s === ui.fuente ? "selected" : ""}>${esc(s)}</option>`).join("")}</select></div>
          <label class="check"><input type="checkbox" id="show-discarded" ${ui.showDiscarded ? "checked" : ""}> Ver descartadas</label>
          ${profile ? "" : `<a class="btn btn-sm" href="#/perfil">Personalizar con mi perfil</a>`}
        </aside>
        <section><div class="list" id="list"></div><div class="more" id="more"></div></section>
      </div>`;
    document.getElementById("sort").value = ui.sort;
    const draw = () => {
      const list = filteredOffers();
      document.getElementById("count").textContent = `${list.length} ofertas para tu perfil · actualizadas 4 veces al día`;
      document.getElementById("list").innerHTML = list.length
        ? list.slice(0, ui.shown).map(offerCard).join("")
        : `<div class="empty card">No hay ofertas con estos filtros. Prueba agregando más áreas o regiones.</div>`;
      document.getElementById("more").innerHTML = list.length > ui.shown
        ? `<button class="btn btn-ghost" id="more-btn">Ver más (${list.length - ui.shown})</button>` : "";
    };
    draw();
    document.getElementById("q").addEventListener("input", e => { ui.q = e.target.value; ui.shown = 20; draw(); });
    document.getElementById("sort").addEventListener("change", e => { ui.sort = e.target.value; draw(); });
    document.getElementById("fuente").addEventListener("change", e => { ui.fuente = e.target.value; draw(); });
    document.getElementById("show-discarded").addEventListener("change", e => {
      ui.showDiscarded = e.target.checked; ui.shown = 20; draw();
    });
    $app.querySelectorAll(".filters .chips").forEach(group => group.addEventListener("click", e => {
      const chip = e.target.closest(".chip"); if (!chip) return;
      chip.setAttribute("aria-pressed", chip.getAttribute("aria-pressed") !== "true");
      const picked = [...group.querySelectorAll('[aria-pressed="true"]')].map(c => c.dataset.value);
      if (group.dataset.group === "f-regiones") ui.regiones = picked; else ui.areas = picked;
      ui.shown = 20; draw();
    }));
    $app.addEventListener("click", e => {
      if (e.target.id === "more-btn") { ui.shown += 20; draw(); return; }
      const btn = e.target.closest("[data-act]"); if (!btn || btn.tagName === "SELECT") return;
      const id = Number(btn.closest(".offer").dataset.id);
      if (btn.dataset.act === "hide") {
        setStatus(id, "descartado", byId(id)); toast("Oferta descartada"); draw();
      } else if (btn.dataset.act === "restore") {
        delete apps[String(id)]; saveApps(); toast("Volvió a tus ofertas"); draw();
      } else if (btn.dataset.act === "postulado") {
        setStatus(id, "postulado", byId(id)); toast("¡Bien! Quedó en Mi seguimiento"); draw();
      }
    });
    $app.addEventListener("change", e => {
      const sel = e.target.closest('select[data-act="status"]'); if (!sel) return;
      const id = Number(sel.closest(".offer").dataset.id);
      setStatus(id, sel.value, byId(id));
      toast(sel.value ? "Seguimiento actualizado" : "Seguimiento quitado");
      draw();
    });
  }

  // ------------------------------------------------------------------ panel de seguimiento
  function bestGroup(entries, keyFn, hitFn) {
    const map = new Map();
    for (const e of entries) {
      const k = keyFn(e); if (!k) continue;
      const g = map.get(k) || { key: k, total: 0, hits: 0 };
      g.total++; if (hitFn(e)) g.hits++;
      map.set(k, g);
    }
    const groups = [...map.values()].filter(g => g.total >= 2);
    groups.sort((a, b) => (b.hits / b.total) - (a.hits / a.total) || b.total - a.total);
    const best = groups.find(g => g.hits > 0);
    return best && groups.length > 1 ? best : null;
  }

  function buildInsights(entries) {
    const active = entries.filter(e => e.status !== "descartado");
    if (!active.length) return [];
    const out = [];
    const dates = active.map(e => e.appliedAt).filter(Boolean).sort();
    if (dates.length) {
      const days = Math.max(1, daysSince(dates[0]));
      out.push(`Llevas <b>${plural(days, "día", "días")}</b> buscando desde el ${fmtDate(dates[0])}.`);
    }
    const responded = active.filter(e => RESPONDED.includes(e.status)).length;
    const advanced = active.filter(e => ADVANCED.includes(e.status)).length;
    out.push(`Postulaste a <b>${active.length}</b> oferta${active.length === 1 ? "" : "s"}: te respondieron <b>${responded}</b> (${pct(responded, active.length)}%) y avanzaste en <b>${advanced}</b>.`);
    const interviews = active.filter(e => INTERVIEW.includes(e.status)).length;
    if (interviews) out.push(`Has llegado a <b>${plural(interviews, "entrevista", "entrevistas")}</b>.`);
    const silent = active.filter(e => e.status === "postulado" && e.appliedAt && daysSince(e.appliedAt) >= FOLLOW_UP_DAYS).length;
    if (silent) out.push(`<b>${silent}</b> ${silent === 1 ? "postulación lleva" : "postulaciones llevan"} más de ${FOLLOW_UP_DAYS} días sin respuesta.`);
    const area = bestGroup(active, e => e.offer.area, e => ADVANCED.includes(e.status));
    if (area) out.push(`Tu mejor área es <b>${esc(area.key)}</b>: ${area.hits} de ${area.total} avanzaron (${pct(area.hits, area.total)}%).`);
    const source = bestGroup(active, e => e.offer.source, e => ADVANCED.includes(e.status));
    if (source) out.push(`La fuente que mejor te ha funcionado es <b>${esc(source.key)}</b> (${source.hits} de ${source.total}).`);
    return out;
  }

  function weeklyCounts(entries) {
    const counts = Array(WEEKS).fill(0);
    const now = new Date(); now.setHours(12, 0, 0, 0);
    for (const e of entries) {
      if (!e.appliedAt) continue;
      const d = new Date(e.appliedAt + "T12:00:00");
      const idx = WEEKS - 1 - Math.floor((now - d) / (864e5 * 7));
      if (idx >= 0 && idx < WEEKS) counts[idx]++;
    }
    return counts;
  }

  function chartHTML(entries) {
    const counts = weeklyCounts(entries.filter(e => e.status !== "descartado"));
    if (!counts.some(Boolean)) return "";
    const max = Math.max(1, ...counts);
    return `<div class="chart-wrap"><h3>Postulaciones por semana</h3>
      <div class="chart">${counts.map((n, i) => {
        const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() - 7 * (WEEKS - 1 - i));
        const label = `${d.getDate()}/${d.getMonth() + 1}`;
        return `<div class="bar-col" title="${label}: ${plural(n, "postulación", "postulaciones")}">
          <span class="bar-n">${n || ""}</span>
          <div class="bar" style="height:${Math.max(4, n / max * 100)}%"></div>
          <span class="bar-l">${label}</span>
        </div>`;
      }).join("")}</div></div>`;
  }

  function timelineHTML(entries) {
    const events = [];
    for (const e of entries) for (const h of (e.history || [])) events.push({ ...h, offer: e.offer });
    events.sort((a, b) => String(b.date).localeCompare(String(a.date)));
    if (!events.length) return `<p class="muted">Aún no hay movimientos.</p>`;
    return `<ul class="timeline">${events.slice(0, 8).map(ev => {
      const s = statusInfo(ev.status);
      return `<li><span class="tl-date">${fmtDate(ev.date)}</span><span class="tl-dot ${ev.status}">${s.icon}</span>
        <span class="tl-text"><b>${s.label}</b> · ${esc(ev.offer.title)}</span></li>`;
    }).join("")}</ul>`;
  }

  function followUpHTML(entries) {
    const silent = entries
      .filter(e => e.status === "postulado" && e.appliedAt && daysSince(e.appliedAt) >= FOLLOW_UP_DAYS)
      .sort((a, b) => String(a.appliedAt).localeCompare(String(b.appliedAt)));
    if (!silent.length) return `<p class="muted">Nada pendiente. Te avisamos aquí cuando una postulación cumpla ${FOLLOW_UP_DAYS} días sin respuesta.</p>`;
    return `<div class="follow-list">${silent.slice(0, 6).map(e => {
      const days = daysSince(e.appliedAt);
      return `<div class="follow-item">
        <div><b>${esc(e.offer.title)}</b><span class="muted">${esc(e.offer.company || e.offer.source || "")} · postulaste el ${fmtDate(e.appliedAt)}</span></div>
        <span class="tag warn">${days} días</span>
      </div>`;
    }).join("")}</div>`;
  }

  function boardCard(e) {
    const info = statusInfo(e.status);
    const days = e.appliedAt ? daysSince(e.appliedAt) : null;
    const stale = e.status === "postulado" && days !== null && days >= FOLLOW_UP_DAYS;
    return `<div class="kcard" data-id="${e.id}">
      <b>${esc(e.offer.title)}</b>
      <span class="muted">${esc(e.offer.company || e.offer.source || "")}</span>
      <div class="events">${historyChips(e)}</div>
      <label class="date-edit">Postulé el
        <input type="date" value="${e.appliedAt || ""}" max="${today()}" data-date="${e.id}">
      </label>
      ${stale ? `<div class="reminder">⏰ ${days} días sin respuesta: haz seguimiento</div>` : ""}
      ${e.status !== "postulado" && e.statusAt ? `<div class="since muted">${info.label} ${daysSince(e.statusAt) === 0 ? "hoy" : `hace ${plural(daysSince(e.statusAt), "día", "días")}`}</div>` : ""}
      <div class="row">
        <select data-status="${e.id}" aria-label="Cambiar estado">
          ${STATUSES.map(s => `<option value="${s.id}" ${s.id === e.status ? "selected" : ""}>${s.icon} ${s.label}</option>`).join("")}
        </select>
        <button class="icon-btn" data-remove="${e.id}" title="Quitar seguimiento">🗑</button>
      </div>
    </div>`;
  }

  function discardCard(e) {
    return `<div class="kcard" data-id="${e.id}">
      <b>${esc(e.offer.title)}</b>
      <span class="muted">${esc(e.offer.company || e.offer.source || "")}</span>
      <div class="row">
        <span class="muted">Descartada ${fmtDate(e.statusAt)}</span>
        <button class="btn btn-ghost btn-sm" data-restore="${e.id}">Volver a ofertas</button>
      </div>
    </div>`;
  }

  function column(status, entries) {
    const s = statusInfo(status);
    const body = status === "descartado" ? entries.map(discardCard).join("") : entries.map(boardCard).join("");
    return `<div class="col"><h4><span>${s.icon} ${s.label}</span><span class="muted">${entries.length}</span></h4>
      ${body || `<p class="col-empty muted">Sin postulaciones</p>`}
    </div>`;
  }

  function exportData() {
    const data = { app: "primer-paso", version: 1, exportedAt: new Date().toISOString(), profile, apps };
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `primer-paso-${today()}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
    toast("Datos exportados");
  }

  function importData(file, done) {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const data = JSON.parse(reader.result);
        if (!data.apps || typeof data.apps !== "object") throw new Error("formato");
        if (!confirm("Esto reemplaza el seguimiento que tienes en este navegador. ¿Continuar?")) return;
        const next = {};
        for (const [id, entry] of Object.entries(data.apps)) {
          const app = normalizeApp(entry);
          if (app) next[id] = app;
        }
        apps = next;
        if (data.profile) { profile = data.profile; store.set("profile", profile); }
        saveApps();
        toast("Datos importados");
        done();
      } catch { toast("El archivo no es válido"); }
    };
    reader.readAsText(file);
  }

  function renderApps() {
    function paint() {
      const entries = appEntries();
      const active = entries.filter(e => e.status !== "descartado");
      const responded = active.filter(e => RESPONDED.includes(e.status));
      const interviews = active.filter(e => INTERVIEW.includes(e.status));
      const offers = active.filter(e => e.status === "oferta");
      const rejected = entries.filter(e => e.status === "rechazado");
      const discarded = entries.filter(e => e.status === "descartado");
      const silent = active.filter(e => e.status === "postulado" && e.appliedAt && daysSince(e.appliedAt) >= FOLLOW_UP_DAYS);
      const abiertas = active.filter(e => PIPELINE.includes(e.status));
      const cerradas = entries.filter(e => ARCHIVED.includes(e.status));
      const tab = ui.appTab;
      const tabColumns = tab === "abiertas" ? PIPELINE : tab === "cerradas" ? ARCHIVED : [...PIPELINE, ...ARCHIVED];
      const tabCount = tab === "abiertas" ? abiertas.length : tab === "cerradas" ? cerradas.length : entries.length;
      const tabTitle = tab === "abiertas" ? "📂 Abiertas" : tab === "cerradas" ? "📁 Cerradas" : "📋 Todas las postulaciones";

      $app.innerHTML = `
        <div class="page-head">
          <div>
            <h1>${profile?.nombre ? `Mi búsqueda, ${esc(profile.nombre)}` : "Mi búsqueda"}</h1>
            <p class="muted" style="margin:4px 0 0">Marca en qué va cada postulación y guarda la fecha de cada paso.
              Todo queda solo en este navegador.</p>
          </div>
          <div class="head-actions">
            <button class="btn btn-ghost btn-sm" data-act="export">⬇ Exportar</button>
            <button class="btn btn-ghost btn-sm" data-act="import">⬆ Importar</button>
            <a class="btn btn-sm" href="#/ofertas">+ Buscar ofertas</a>
          </div>
        </div>

        ${entries.length ? `
          <div class="kpis">
            <div class="kpi"><b>${active.length}</b><span>Postulaciones</span></div>
            <div class="kpi"><b>${responded.length}</b><span>Me respondieron</span></div>
            <div class="kpi"><b>${interviews.length}</b><span>Entrevistas</span></div>
            <div class="kpi"><b>${offers.length}</b><span>Ofertas</span></div>
            <div class="kpi accent"><b>${pct(responded.length, active.length)}%</b><span>Tasa de respuesta</span></div>
          </div>
          <div class="mini-stats muted">
            <span>❌ ${plural(rejected.length, "rechazada", "rechazadas")}</span>
            <span>🙈 ${plural(discarded.length, "descartada", "descartadas")}</span>
            <span>⏰ ${plural(silent.length, "por hacer seguimiento", "por hacer seguimiento")}</span>
          </div>

          <section class="panel">
            <h2>📊 Cómo va tu búsqueda</h2>
            <div class="insights">${buildInsights(entries).map(i => `<p>${i}</p>`).join("")
              || `<p>Marca tu primera postulación y aquí verás tus fechas, tu tasa de respuesta y tus avances.</p>`}</div>
            ${chartHTML(entries)}
          </section>

          <div class="split">
            <section class="panel">
              <h2>⏰ Requieren seguimiento</h2>
              ${followUpHTML(entries)}
            </section>
            <section class="panel">
              <h2>🕒 Últimos movimientos</h2>
              ${timelineHTML(entries)}
            </section>
          </div>

          <section class="panel pipeline-panel">
            <div class="panel-head">
              <h2>${tabTitle}</h2>
              <span class="muted">${plural(tabCount, "postulación", "postulaciones")}</span>
            </div>
            <div class="tabs" role="tablist">
              ${[["abiertas", "Abiertas", abiertas.length], ["todas", "Todas", entries.length],
                 ["cerradas", "Cerradas", cerradas.length]].map(([id, label, n]) => `
                <button class="tab ${tab === id ? "active" : ""}" data-tab="${id}" role="tab"
                  aria-selected="${tab === id}">${label} <span>${n}</span></button>`).join("")}
            </div>
            <div class="board" style="grid-template-columns:repeat(${tabColumns.length},minmax(210px,1fr))">
              ${tabColumns.map(s => column(s, entries.filter(e => e.status === s))).join("")}
            </div>
          </section>

          <p class="muted" style="text-align:center;margin-top:8px">
            <button class="link-btn" data-act="clear-all">Borrar mi perfil y mi seguimiento</button>
          </p>
        ` : `
          <div class="empty card">
            <h3>Aún no marcas ninguna postulación</h3>
            <p>Cuando postules a una oferta, toca "✅ Postulé". Aquí verás la fecha, las respuestas,
              las entrevistas y cómo avanza tu búsqueda.</p>
            <a class="btn" href="#/ofertas">Ver ofertas</a>
          </div>
        `}`;

      $app.querySelectorAll("[data-tab]").forEach(btn => btn.addEventListener("click", e => {
        ui.appTab = e.target.closest("[data-tab]").dataset.tab;
        paint();
      }));
      $app.querySelectorAll("[data-status]").forEach(sel => sel.addEventListener("change", e => {
        const id = e.target.dataset.status;
        setStatus(id, e.target.value, byId(id));
        paint();
      }));
      $app.querySelectorAll("[data-date]").forEach(inp => inp.addEventListener("change", e => {
        setAppliedAt(e.target.dataset.date, e.target.value);
        paint();
      }));
      $app.querySelectorAll("[data-remove]").forEach(btn => btn.addEventListener("click", e => {
        if (!confirm("¿Quitar esta postulación de tu seguimiento?")) return;
        delete apps[e.target.dataset.remove]; saveApps(); paint();
      }));
      $app.querySelectorAll("[data-restore]").forEach(btn => btn.addEventListener("click", e => {
        delete apps[e.target.dataset.restore]; saveApps(); toast("Volvió a tus ofertas"); paint();
      }));
      const exportBtn = $app.querySelector('[data-act="export"]');
      if (exportBtn) exportBtn.addEventListener("click", exportData);
      const importBtn = $app.querySelector('[data-act="import"]');
      if (importBtn) importBtn.addEventListener("click", () => {
        const input = document.createElement("input");
        input.type = "file"; input.accept = "application/json";
        input.addEventListener("change", () => { if (input.files[0]) importData(input.files[0], paint); });
        input.click();
      });
      const clearBtn = $app.querySelector('[data-act="clear-all"]');
      if (clearBtn) clearBtn.addEventListener("click", () => {
        if (!confirm("Se borrarán tu perfil y todas tus postulaciones de este navegador. ¿Continuar?")) return;
        localStorage.removeItem("pp:apps"); localStorage.removeItem("pp:profile"); localStorage.removeItem("pp:hidden");
        apps = {}; profile = null; updateNav(); paint();
      });
    }
    paint();
  }

  // ------------------------------------------------------------------ router
  const routes = { "": renderHome, ofertas: renderOffers, postulaciones: renderApps, perfil: renderProfile };
  function route() {
    const name = location.hash.replace(/^#\/?/, "").split("?")[0];
    const fresh = $app.cloneNode(false);          // contenedor nuevo: sin listeners de la vista anterior
    $app.replaceWith(fresh);
    $app = fresh;
    (routes[name] || renderHome)();
    updateNav();
    window.scrollTo(0, 0);
  }
  window.addEventListener("hashchange", route);
  route();
})();
