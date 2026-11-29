/* Primer Paso · prototipo (sin backend): las ofertas vienen de data/offers.js (exportadas desde
 * Job Radar) y el perfil y las postulaciones se guardan en el navegador (localStorage). */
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
  const STATUSES = [
    { id: "postulado", label: "Postulé", icon: "✅" },
    { id: "contactado", label: "Me contactaron", icon: "📞" },
    { id: "entrevista", label: "Entrevista", icon: "📅" },
    { id: "oferta", label: "Oferta", icon: "🎉" },
    { id: "rechazado", label: "Rechazado", icon: "❌" },
  ];
  const FOLLOW_UP_DAYS = 7;

  const defaultProfile = { nombre: "", carrera: "Ingeniería Comercial", regiones: ["RM", "O'Higgins", "Remoto"],
                           areas: AREAS.filter(a => a !== "Otras"), soloSinExperiencia: false };
  let profile = store.get("profile", null);
  let apps = store.get("apps", {});          // {offerId: {status, date}}
  let hidden = new Set(store.get("hidden", []));
  const ui = { q: "", regiones: null, areas: null, fuente: "", sort: "recientes", shown: 20 };

  // ------------------------------------------------------------------ utilidades
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const norm = s => String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  const today = () => new Date().toISOString().slice(0, 10);
  const daysSince = d => Math.floor((Date.now() - new Date(d + "T12:00:00").getTime()) / 864e5);
  const fmtDate = d => d ? new Date(d + "T12:00:00").toLocaleDateString("es-CL", { day: "numeric", month: "short" }) : "";
  const byId = id => OFFERS.find(o => o.id === id);
  function toast(msg) {
    const t = document.getElementById("toast");
    t.textContent = msg; t.hidden = false;
    clearTimeout(toast.t); toast.t = setTimeout(() => (t.hidden = true), 2200);
  }
  function saveApps() { store.set("apps", apps); updateNav(); }
  function updateNav() {
    const n = Object.keys(apps).length, el = document.getElementById("nav-count");
    el.textContent = n; el.hidden = !n;
    const route = location.hash.replace("#/", "").split("?")[0];
    document.querySelectorAll("[data-nav]").forEach(a => a.classList.toggle("active", a.dataset.nav === route));
  }
  const expLabel = o => o.years === 0 ? "Sin experiencia" : o.years > 0 ? `${o.years} año${o.years > 1 ? "s" : ""}` : "Experiencia no indicada";
  const seniorityTag = o => o.seniority === "junior" ? `<span class="tag green">Junior</span>` : "";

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
          <div class="card"><div class="num">3</div><h3>Postula y haz seguimiento</h3>
            <p class="muted">Marca "Postulé" y te recordamos hacer seguimiento a los ${FOLLOW_UP_DAYS} días.</p></div>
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
      !hidden.has(o.id) &&
      (f.regiones.includes(o.region) || o.region === "Sin indicar") &&
      f.areas.includes(o.area) &&
      (!f.soloSinExp || o.years <= 0) &&
      (!ui.fuente || o.source === ui.fuente) &&
      (!q || norm(`${o.title} ${o.company} ${o.location}`).includes(q)));
    if (ui.sort === "match") list = [...list].sort((a, b) => b.match - a.match);
    return list;
  }
  function offerCard(o) {
    const st = apps[o.id]?.status;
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
      </div>
      ${o.excerpt ? `<p class="excerpt">${esc(o.excerpt)}</p>` : ""}
      <div class="actions">
        <a class="btn btn-sm" href="${esc(o.url)}" target="_blank" rel="noopener noreferrer">Ver y postular ↗</a>
        <button class="status-btn" data-act="postulado" aria-pressed="${st === "postulado"}">✅ Postulé</button>
        <button class="status-btn" data-act="hide">🙈 No me interesa</button>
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
    $app.querySelectorAll(".filters .chips").forEach(group => group.addEventListener("click", e => {
      const chip = e.target.closest(".chip"); if (!chip) return;
      chip.setAttribute("aria-pressed", chip.getAttribute("aria-pressed") !== "true");
      const picked = [...group.querySelectorAll('[aria-pressed="true"]')].map(c => c.dataset.value);
      if (group.dataset.group === "f-regiones") ui.regiones = picked; else ui.areas = picked;
      ui.shown = 20; draw();
    }));
    $app.addEventListener("click", e => {
      if (e.target.id === "more-btn") { ui.shown += 20; draw(); return; }
      const btn = e.target.closest("[data-act]"); if (!btn) return;
      const id = Number(btn.closest(".offer").dataset.id);
      if (btn.dataset.act === "hide") {
        hidden.add(id); store.set("hidden", [...hidden]); toast("Oferta ocultada"); draw();
      } else if (apps[id]) {
        delete apps[id]; saveApps(); draw();
      } else {
        apps[id] = { status: "postulado", date: today() }; saveApps(); toast("¡Bien! Quedó en Mis postulaciones"); draw();
      }
    });
  }

  // ------------------------------------------------------------------ postulaciones
  function renderApps() {
    const entries = Object.entries(apps).map(([id, a]) => ({ ...a, offer: byId(Number(id)) })).filter(e => e.offer);
    const count = s => entries.filter(e => e.status === s).length;
    const reached = (...s) => entries.filter(e => s.includes(e.status)).length;
    const total = entries.length;
    const responded = reached("contactado", "entrevista", "oferta");
    $app.innerHTML = `
      <div class="page-head"><div><h1>Mis postulaciones</h1>
        <p class="muted" style="margin:4px 0 0">Mueve cada postulación según avanza. Te avisamos cuándo hacer seguimiento.</p></div>
        <a class="btn btn-ghost btn-sm" href="#/ofertas">+ Buscar más ofertas</a></div>
      <div class="funnel">
        <div class="card"><b>${total}</b><span>Postulaciones</span></div>
        <div class="card"><b>${responded}</b><span>Me respondieron</span></div>
        <div class="card"><b>${reached("entrevista", "oferta")}</b><span>Entrevistas</span></div>
        <div class="card"><b>${count("oferta")}</b><span>Ofertas</span></div>
        <div class="card"><b>${total ? Math.round(responded / total * 100) : 0}%</b><span>Tasa de respuesta</span></div>
      </div>
      ${total ? `<div class="board">${STATUSES.map(s => `
        <div class="col"><h4><span>${s.icon} ${s.label}</span><span class="muted">${count(s.id)}</span></h4>
          ${entries.filter(e => e.status === s.id).map(e => {
            const days = daysSince(e.date);
            return `<div class="kcard" data-id="${e.offer.id}">
              <b>${esc(e.offer.title)}</b><span class="muted">${esc(e.offer.company || e.offer.source)}</span>
              ${s.id === "postulado" && days >= FOLLOW_UP_DAYS ? `<div class="reminder">⏰ ${days} días sin respuesta: haz seguimiento</div>` : ""}
              <div class="row"><span class="muted">${fmtDate(e.date)}</span>
                <select aria-label="Cambiar estado">${STATUSES.map(o => `<option value="${o.id}" ${o.id === s.id ? "selected" : ""}>${o.icon} ${o.label}</option>`).join("")}
                  <option value="__del">🗑 Quitar</option></select></div>
            </div>`;
          }).join("")}
        </div>`).join("")}</div>`
      : `<div class="empty card"><h3>Aún no marcas postulaciones</h3>
          <p>Cuando postules a una oferta, presiona "✅ Postulé" y aparecerá aquí.</p>
          <a class="btn" href="#/ofertas">Ver ofertas</a></div>`}`;
    $app.querySelectorAll(".kcard select").forEach(sel => sel.addEventListener("change", e => {
      const id = e.target.closest(".kcard").dataset.id;
      if (e.target.value === "__del") delete apps[id];
      else apps[id] = { status: e.target.value, date: e.target.value === "postulado" ? apps[id].date : today() };
      saveApps(); renderApps();
    }));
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
