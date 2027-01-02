import { createServer } from "node:http";
import { readFile, stat, mkdir } from "node:fs/promises";
import { resolve, extname } from "node:path";
import assert from "node:assert/strict";
import { chromium } from "playwright";
const root = resolve("dist"),
  noticeId = "11111111-1111-4111-8111-111111111111",
  contextId = "22222222-2222-4222-8222-222222222222";
const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, "http://localhost");
    let path = resolve(
      root,
      "." +
        (/^\/app\/novedades\/[0-9a-f-]{36}\/$/.test(url.pathname)
          ? "/app/novedades/"
          : url.pathname),
    );
    if (!path.startsWith(root + "/")) throw Error();
    if ((await stat(path)).isDirectory()) path = resolve(path, "index.html");
    res.writeHead(200, {
      "content-type":
        {
          ".html": "text/html",
          ".js": "text/javascript",
          ".css": "text/css",
          ".svg": "image/svg+xml",
          ".json": "application/json",
        }[extname(path)] ?? "application/octet-stream",
    });
    res.end(await readFile(path));
  } catch {
    res.writeHead(404);
    res.end();
  }
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const base = "http://127.0.0.1:" + server.address().port,
  browser = await chromium.launch({ headless: true });
const session = {
  authenticated: true,
  analyticsId: "campus:synthetic-owner",
  email: "fixture@example.test",
  plan: "plus",
  aiReady: true,
  universityConfirmed: true,
  profesAvailable: true,
  university: { id: 1, name: "UPC", shortName: "UPC" },
  features: { schedulePlanning: false },
  banner: { connected: false },
};
const prepared = {
  id: contextId,
  summary: "Una entrega publicada para esta semana.",
  preparedAt: "2026-11-09T13:00:00Z",
  lastSuccessfulCheckAt: "2026-11-09T13:00:00Z",
  freshness: "stale",
  preparation: "partial",
  coverage: {
    complete: false,
    documentsComplete: false,
    sources: [
      {
        source: "blackboard:assignments",
        complete: true,
        checkedAt: "2026-11-09T13:00:00Z",
      },
      {
        source: "miupc:grades",
        complete: false,
        checkedAt: "2026-11-09T13:00:00Z",
        errors: ["reconnect_required"],
      },
    ],
  },
  facts: [
    {
      id: "fact1",
      kind: "assignment",
      course: "Curso de prueba",
      title: 'Trabajo privado <img src=x onerror="window.injected=true">',
      dueAt: "2026-11-12T23:59:00Z",
      source: "blackboard_list_assignments",
    },
    {
      id: "fact2",
      kind: "grade",
      course: "Curso de prueba",
      title: "Práctica",
      score: 0,
      maxScore: 20,
    },
  ],
  claims: [
    {
      text: "La evaluación está programada para la semana 10.",
      status: "scheduled",
      evidenceIds: ["e1"],
    },
  ],
  evidence: [
    {
      id: "e1",
      course: "Curso de prueba",
      title: "Sílabo oficial",
      locator: "Página 2",
      text: "Semana 10: evaluación.",
    },
  ],
  // Semana 5 del ciclo: TB1 ya entregado; TP1 es lo siguiente y no es tarea en Blackboard.
  upcoming: {
    term: "202602",
    week: 5,
    from: "2026-09-21",
    to: "2026-09-27",
    counts: { thisWeek: 1, nextWeek: 1, notInBlackboard: 1 },
    // Cursos sin cronograma con fechas: se dicen, para que no parezcan semanas libres.
    uncovered: [
      { courseId: "c9", course: "Matemática Computacional - Virtual", reason: "no_syllabus" },
    ],
    items: [
      {
        courseId: "c1",
        course: "Curso de prueba",
        title: 'TB2 <img src=x onerror="window.injected=true">',
        what: "entrega",
        studentAction: true,
        when: { kind: "week", text: "Semana 5" },
        from: "2026-09-21",
        to: "2026-09-27",
        bucket: "this_week",
        inBlackboard: true,
        done: false,
        next: false,
        after: null,
      },
      {
        courseId: "c2",
        course: "Otro curso",
        title: "Avance 4",
        what: "entrega",
        studentAction: true,
        when: { kind: "date", text: "Viernes 25 septiembre" },
        from: "2026-09-25",
        to: "2026-09-25",
        bucket: "this_week",
        inBlackboard: true,
        done: false,
        next: true,
        after: null,
        dueAt: "2026-09-26T04:59:00.000Z",
      },
      {
        courseId: "c1",
        course: "Curso de prueba",
        title: "TP1",
        evidenceIds: ["e1"],
        source: "schedule",
        what: "evaluación",
        studentAction: true,
        when: { kind: "week", text: "Semana 6" },
        from: "2026-09-28",
        to: "2026-10-04",
        bucket: "next_week",
        inBlackboard: false,
        done: false,
        next: true,
        after: "TB1",
      },
      {
        courseId: "c1",
        course: "Curso de prueba",
        title: "Entrega del domingo",
        what: "entrega",
        studentAction: true,
        when: { kind: "date", text: "domingo 4 de octubre 11:30 p.m." },
        from: "2026-10-04",
        to: "2026-10-04",
        bucket: "next_week",
        inBlackboard: true,
        done: false,
        next: false,
        after: null,
      },
      {
        courseId: "c1",
        course: "Curso de prueba",
        title: "TB1",
        what: "entrega",
        studentAction: true,
        when: { kind: "week", text: "Semana 4" },
        from: "2026-09-14",
        to: "2026-09-20",
        bucket: "this_week",
        inBlackboard: true,
        done: true,
        next: false,
        after: null,
      },
      {
        courseId: "c1",
        course: "Curso de prueba",
        title: "Examen parcial",
        what: "evaluación",
        studentAction: true,
        when: { kind: "week", text: "Semana 9" },
        from: "2026-10-19",
        to: "2026-10-25",
        bucket: "later",
        inBlackboard: true,
        done: false,
        next: false,
        after: null,
      },
      {
        courseId: "c1",
        course: "Curso de prueba",
        title: "Examen final",
        what: "evaluación",
        studentAction: true,
        when: { kind: "relative", text: "dos semanas después de la PC2" },
        from: null,
        to: null,
        bucket: "unscheduled",
        inBlackboard: false,
        done: false,
        next: false,
        after: null,
      },
    ],
  },
  pending: ["La plantilla no especifica el alcance del avance."],
  prompt: `Usa campus_get_prepared_context con contextId "${contextId}".`,
  nextCursor: null,
  nextEvidenceCursor: null,
};
const events = [
  {
    id: "ev1",
    kind: "grade_changed",
    meaning: "grade_published",
    detectedAt: "2026-11-09T13:00:00Z",
    fact: {
      id: "miupc-grade:202620:1ASI0728:PC1",
      kind: "grade",
      course: "Curso oficial",
      title: "Práctica Calificada 1",
      score: 17,
      weight: 15,
      term: "202620",
      status: "published",
      source: "miupc:grades",
    },
    changes: [{ path: "/score", after: 17 }],
  },
  {
    id: "ev2",
    kind: "material_removed",
    meaning: "removed",
    detectedAt: "2026-11-09T13:00:00Z",
    fact: {
      id: "material:x",
      kind: "material",
      course: "Curso de prueba",
      // Así lo guardaban los avisos antiguos: nombre interno, fecha como estado y entidades.
      title: "ultraDocumentBody",
      status: "2026-08-16T17:55:38.570Z",
      text: "Tópicos: · &nbsp;&nbsp;&nbsp; Planificar la gestión de los Riesgos.",
      source: "blackboard_list_contents",
    },
  },
  {
    id: "ev3",
    kind: "material_changed",
    meaning: "record_changed",
    detectedAt: "2026-11-09T13:00:00Z",
    fact: {
      id: "material:y",
      kind: "material",
      course: "Curso de prueba",
      title: "ultraDocumentBody",
      status: "2026-11-16T21:33:37.230Z",
      text: "Control &amp; Monitoreo:\n&nbsp;&nbsp;Validar el alcance. Usa 0 < x < 10 y x > 2, y escribe &lt;section&gt; como ejemplo.",
      source: "blackboard_list_contents",
    },
  },
  {
    id: "ev4",
    kind: "mail_published",
    meaning: "record_added",
    detectedAt: "2026-11-09T13:00:00Z",
    fact: {
      id: "mail:" + "a".repeat(64),
      kind: "mail",
      course: "Correo de la UPC",
      title: "Revisa la constancia solicitada y el canal oficial para entregarla.",
      status: "action",
      text: "documents",
      deadline: "2026-11-27",
      // Un enlace que no es de Outlook nunca se muestra.
      locator: "https://evil.test/mail",
      source: "outlook:important",
    },
  },
];
try {
  for (const width of [390, 1100]) {
    const ctx = await browser.newContext({
      viewport: { width, height: 844 },
      serviceWorkers: "block",
    });
    await ctx.addInitScript(() => {
      window.copies = [];
      window.permissionRequests = 0;
      Object.defineProperty(navigator, "clipboard", {
        value: { writeText: async (text) => window.copies.push(text) },
      });
      Object.defineProperty(window, "Notification", {
        value: {
          requestPermission: async () => {
            window.permissionRequests++;
            return "denied";
          },
        },
      });
    });
    const page = await ctx.newPage(),
      errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    let preferences = {
        enabled: true,
        email: true,
        push: false,
        procedures: false,
        courses: [],
        timezone: "America/Lima",
        categories: ["assignments", "grades", "materials", "announcements"],
      },
      saved = 0,
      deleted = 0,
      nickname = null,
      nicknameCalls = 0,
      calendarUrl = null,
      calendarCalls = [],
      outlook = { available: true, enabled: false, policy: "upc-important-mail-v3", permission: "Autorizo a Campus a revisar vistas previas de mis correos de prueba.", connection: "not_connected" },
      outlookCalls = [],
      outlookPolls = 0,
      outlookSlowGet = 0,
      outlookSilent = true,
      outlookFailGet = false,
      reviewsPaused = false,
      statusCalls = 0,
      failNotices = false,
      noticesFailed = 0,
      failWeek = false,
      weekError = null,
      noTerm = null,
      review = null,
      coverage = { complete: false },
      weekAlt = false,
      weeklyNotice = false,
      weekFailed = 0,
      weekDelay = 0,
      weekStarted = 0,
      pageCalls = 0,
      pageOn = false;
    await page.route("**/*", async (route) => {
      const url = new URL(route.request().url());
      if (url.origin !== base) return route.abort();
      if (!url.pathname.startsWith("/api/app/")) return route.continue();
      const path = url.pathname.replace(/\/$/, ""),
        method = route.request().method(),
        json = (data) =>
          route.fulfill({
            contentType: "application/json",
            body: JSON.stringify(data),
          });
      if (path === "/api/app/session") return json(session);
      // El relay devuelve metadatos que el esquema estricto de escritura rechaza.
      const readPreferences = () => ({
        ...preferences, revision: saved + 1, consentedAt: "2026-11-01T00:00:00Z",
        ...(saved ? {} : { defaultedBy: "plus" }),
      });
      const statusBody = () => ({
        ...(reviewsPaused ? { reviewsPaused, weekAvailable: false } : {}),
        available: true,
        status: "active",
        preferences: readPreferences(),
        nickname,
        suggestedNickname: "Alejo",
        lastSuccessAt: "2026-11-09T13:00:00Z",
        coverage,
        review,
        pushPublicKey: "fake-public-key",
        calendarUrl,
        // Los correos importantes llegan con el estado: Novedades no los pide aparte.
        outlook,
      });
      if (path === "/api/app/proactive/status") {
        statusCalls++;
        if (url.searchParams.get("view") === "home") return json({
          ...statusBody(), home: { notices: [], week: reviewsPaused ? null : { coverage: { complete: true } } },
        });
        return json(statusBody());
      }
      // La página entera en una consulta. Por defecto el relay "no puede armarla" y se
      // usan las consultas de siempre; con pageOn responde todo junto.
      if (/^\/api\/app\/proactive\/page(\/[0-9a-f-]{36})?$/.test(path)) {
        pageCalls++;
        if (!pageOn)
          return route.fulfill({ status: 409, contentType: "application/json", body: JSON.stringify({ error: "PAGE_NOT_READY" }) });
        const conAviso = path.endsWith("/" + noticeId);
        return json({
          status: statusBody(),
          notices: [{ id: noticeId, title: "Ya preparé tu semana", createdAt: "2026-11-09T13:00:00Z", read: false, contextId }],
          nextCursor: null,
          notice: conAviso ? { notice: { id: noticeId, contextId }, events: weeklyNotice ? [] : events } : null,
          context: prepared,
        });
      }
      if (path === "/api/app/proactive/week") {
        weekStarted++;
        if (weekDelay) await new Promise((r) => setTimeout(r, weekDelay));
      }
      if (path === "/api/app/proactive/week" && weekError)
        return route.fulfill({ status: weekError[0], contentType: "application/json", body: JSON.stringify({ error: weekError[1] }) });
      if (path === "/api/app/proactive/week" && noTerm) return json({ ...prepared, facts: noTerm.slice(0, 2), upcoming: null, nextCursor: noTerm.length > 2 ? "2" : null });
      if (path === "/api/app/proactive/contexts/" + contextId && noTerm && url.searchParams.get("cursor") === "2")
        return json({ ...prepared, facts: noTerm.slice(2), upcoming: null, nextCursor: null });
      if (path === "/api/app/proactive/week" && failWeek) {
        weekFailed++;
        return route.fulfill({
          status: 503,
          contentType: "application/json",
          body: JSON.stringify({ error: "PREPARING" }),
        });
      }
      if (path === "/api/app/proactive/notices" && failNotices) {
        noticesFailed++;
        return route.fulfill({
          status: 500,
          contentType: "application/json",
          body: JSON.stringify({ error: "TEMPORAL" }),
        });
      }
      if (path === "/api/app/proactive/notices")
        return json({
          notices: [
            {
              id: noticeId,
              title: "Ya preparé tu semana",
              createdAt: "2026-11-09T13:00:00Z",
              read: false,
              contextId,
            },
          ],
          nextCursor: null,
        });
      if (path === "/api/app/proactive/notices/" + noticeId)
        return json(
          method === "POST"
            ? { ok: true }
            : { notice: { id: noticeId, contextId }, events: weeklyNotice ? [] : events },
        );
      if (path === "/api/app/proactive/week" && weekAlt)
        return json({
          ...prepared,
          upcoming: { ...prepared.upcoming, items: [prepared.upcoming.items[0]] },
        });
      if (
        path === "/api/app/proactive/week" ||
        path === "/api/app/proactive/contexts/" + contextId
      )
        return json(prepared);
      if (path === "/api/app/proactive/preferences") {
        const input = route.request().postDataJSON();
        assert.deepEqual(Object.keys(input).sort(), ["categories", "courses", "email", "enabled", "procedures", "push", "timezone"]);
        preferences = input;
        saved++;
        return json({
          preferences: readPreferences(),
          status: preferences.enabled ? "preparing" : "paused",
        });
      }
      if (path === "/api/app/proactive/nickname" && method === "POST") {
        nicknameCalls++;
        nickname = JSON.parse(route.request().postData()).nickname || null;
        return json({ nickname, suggestedNickname: "Alejo" });
      }
      if (path === "/api/app/proactive/calendar") {
        const body = method === "POST" ? JSON.parse(route.request().postData() || "{}") : {};
        calendarCalls.push(method + (body.reset ? " reset" : ""));
        if (method === "DELETE") calendarUrl = null;
        else if (!calendarUrl || body.reset)
          calendarUrl = "https://campuscli.com/cal/" + "T".repeat(40) + calendarCalls.length + ".ics";
        return json({ calendarUrl });
      }
      // Correos importantes de la UPC: permiso con su texto, conexión con Microsoft y quitar.
      if (path === "/api/app/proactive/outlook") {
        const body = method === "POST" ? JSON.parse(route.request().postData() || "{}") : {};
        outlookCalls.push(method === "POST" ? "POST " + JSON.stringify(body) : method);
        if (method === "POST") {
          if (body.consent !== true || body.policy !== outlook.policy)
            return route.fulfill({ status: 409, contentType: "application/json", body: JSON.stringify({ error: "OUTLOOK_POLICY_CHANGED" }) });
          outlook = { ...outlook, enabled: true };
        }
        if (method === "DELETE") outlook = { ...outlook, enabled: false, connection: "not_connected" };
        if (method === "GET" && outlookFailGet)
          return route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ error: "PROACTIVE_UNAVAILABLE" }) });
        // Respuesta atrasada: el estado de cuando se pidió, ya conectado, llega tarde.
        if (method === "GET" && outlookSlowGet) {
          const stale = { ...outlook, connection: "connected" };
          await new Promise((r) => setTimeout(r, outlookSlowGet));
          return json(stale);
        }
        // Microsoft termina después de la primera consulta de espera.
        if (method === "GET" && outlook.connection === "pending_login" && ++outlookPolls > 1) outlook = { ...outlook, connection: "connected" };
        return json(outlook);
      }
      if (path === "/api/app/proactive/outlook/connect" && method === "POST") {
        outlookCalls.push("CONNECT");
        outlook = { ...outlook, connection: "pending_login" };
        outlookPolls = 0;
        // Con la sesión de Microsoft de Campus va sola (silent); sin ella, hay que entrar.
        return json({ status: "pending_login", loginUrl: "https://www.browserbase.com/devtools-internal/fixture", ...(outlookSilent ? { silent: true } : {}) });
      }
      if (path === "/api/app/proactive/data" && method === "DELETE") {
        deleted++;
        return json({ status: "disabled" });
      }
      return json({});
    });
    try {
      const seen = [];
      const checkHome = (req) => {
        const u = new URL(req.url());
        if (u.pathname.startsWith("/api/app/proactive/")) seen.push(u.pathname + u.search);
      };
      page.on("request", checkHome);
      reviewsPaused = true;
      await page.goto(base + "/app/");
      await page.getByRole("heading", { name: "Revisiones automáticas en pausa" }).waitFor();
      assert.match(await page.locator("#subtitle").innerText(), /Última revisión completa/);
      const savedLink = page.getByRole("link", { name: "Ver avisos", exact: true });
      assert.equal(await savedLink.getAttribute("href"), "/app/novedades/?ver=avisos");
      assert.ok(await savedLink.evaluate(link => {
        const range = document.createRange();
        range.selectNodeContents(link);
        return range.getBoundingClientRect().width < link.clientWidth - 12;
      }), "el acceso de Inicio deja margen a ambos lados");
      reviewsPaused = false;
      await page.goto(base + "/app/");
      await page.getByRole("heading", { name: "Todo tranquilo" }).waitFor();
      assert.deepEqual(seen, Array(2).fill("/api/app/proactive/status/?view=home"));
      page.off("request", checkHome);
      reviewsPaused = true;
      await page.goto(base + "/app/novedades/");
      await page.locator("[data-reviews-paused]").waitFor();
      const pastNotices = page.locator("[data-reviews-paused] a");
      assert.equal(await pastNotices.getAttribute("href"), "/app/novedades/?ver=avisos");
      assert.ok((await pastNotices.boundingBox()).height >= 44);
      await page.evaluate((detail) => {
        window.dispatchEvent(new CustomEvent("campus:session-updated", { detail }));
      }, session);
      assert.equal(weekStarted, 0);
      assert.equal(await page.getByRole("button", { name: "Volver a intentar" }).count(), 0);
      reviewsPaused = false;
      pageCalls = statusCalls = 0;
      // El detalle (ajustes, cursos, lo que se revisó) está detrás de un botón.
      const openDetail = async () => {
        const boton = page.getByRole("button", { name: /Más ajustes/ });
        const detalle = page.locator("#avisos");
        await boton.or(detalle).first().waitFor();
        if (await boton.count()) await boton.click();
      };
      // Desde el enlace del correo no debe verse, ni un momento, la bienvenida ni los ajustes.
      await page.addInitScript(() => {
        window.__campuFlash = [];
        new MutationObserver(() => {
          for (const sel of [".campu-heading", ".campu-status"])
            if (document.querySelector(sel) && !window.__campuFlash.includes(sel)) window.__campuFlash.push(sel);
        }).observe(document, { childList: true, subtree: true });
      });
      const pedidas = [];
      const anotar = (req) => {
        const u = new URL(req.url());
        if (u.pathname.startsWith("/api/app/")) pedidas.push(req.method() + " " + u.pathname);
      };
      page.on("request", anotar);
      await page.goto(base + "/app/novedades/" + noticeId + "/");
      // Un aviso de cambios abre con el cambio primero, no con los ajustes.
      const cambios = page.locator(".campu-home .campu-changes");
      await cambios.waitFor();
      page.off("request", anotar);
      // Ninguna consulta rebota por la barra final, y el aviso y su semana se piden una sola vez.
      assert.deepEqual(pedidas.filter((r) => !r.endsWith("/")), [], "todas con barra final");
      for (const ruta of ["/api/app/proactive/status/", "/api/app/proactive/notices/" + noticeId + "/", "/api/app/proactive/contexts/" + contextId + "/"])
        assert.equal(pedidas.filter((r) => r === "GET " + ruta).length, 1, ruta);
      // Si el adelanto falla por la red, la página lo vuelve a pedir y abre el reporte igual.
      let cortes = 0;
      const cortar = (route) => (cortes++ === 0 ? route.abort() : route.fallback());
      await page.route("**/api/app/proactive/notices/" + noticeId + "/", cortar);
      await page.goto(base + "/app/novedades/" + noticeId + "/");
      await cambios.waitFor();
      await page.unroute("**/api/app/proactive/notices/" + noticeId + "/", cortar);
      assert.ok(cortes >= 2, "se volvió a pedir el aviso");
      // Con el relay armando la página: una sola consulta trae el reporte entero, sin
      // pedir estado, lista, aviso ni semana por separado.
      await page.evaluate(() => localStorage.removeItem("campu_report_v1"));
      pageOn = true;
      const enUna = [];
      const anotarUna = (req) => {
        const u = new URL(req.url());
        if (u.pathname.startsWith("/api/app/proactive/")) enUna.push(req.method() + " " + u.pathname);
      };
      page.on("request", anotarUna);
      await page.goto(base + "/app/novedades/" + noticeId + "/");
      await cambios.waitFor();
      await page.waitForTimeout(300);
      page.off("request", anotarUna);
      pageOn = false;
      assert.deepEqual(
        enUna.filter((r) => r.startsWith("GET ")),
        ["GET /api/app/proactive/page/" + noticeId + "/"],
        "una sola consulta de lectura",
      );
      assert.ok(await page.locator(".campu-upcoming").count(), "con su semana");
      // Si /page falla por la red, no se vuelve a pedir: se usan las consultas de siempre.
      const pedidasCorte = [];
      const anotarCorte = (req) => {
        const u = new URL(req.url());
        if (u.pathname.startsWith("/api/app/proactive/")) pedidasCorte.push(req.method() + " " + u.pathname);
      };
      const cortarPagina = (route) => route.abort();
      await page.route("**/api/app/proactive/page/**", cortarPagina);
      page.on("request", anotarCorte);
      await page.goto(base + "/app/novedades/" + noticeId + "/");
      await cambios.waitFor();
      page.off("request", anotarCorte);
      await page.unroute("**/api/app/proactive/page/**", cortarPagina);
      assert.equal(pedidasCorte.filter((r) => r === "GET /api/app/proactive/page/" + noticeId + "/").length, 1, "/page se pide una vez");
      // Servidor lento y la sesión revalidándose a mitad de la carga: la carga en curso
      // no se reinicia, así que cada consulta sale una sola vez y el reporte termina.
      await page.evaluate(() => localStorage.removeItem("campu_report_v1"));
      const pedidasLentas = [];
      const anotarLentas = (req) => {
        const u = new URL(req.url());
        if (u.pathname.startsWith("/api/app/proactive/")) pedidasLentas.push(req.method() + " " + u.pathname);
      };
      const muyLento = async (route) => { await new Promise((r) => setTimeout(r, 1500)); return route.fallback(); };
      await page.route("**/api/app/proactive/**", muyLento);
      page.on("request", anotarLentas);
      await page.goto(base + "/app/novedades/" + noticeId + "/");
      for (let i = 0; i < 3; i++) {
        await page.waitForTimeout(400);
        await page.evaluate((detail) => window.dispatchEvent(new CustomEvent("campus:session-updated", { detail })), session);
      }
      await cambios.waitFor();
      page.off("request", anotarLentas);
      await page.unroute("**/api/app/proactive/**", muyLento);
      for (const ruta of ["/api/app/proactive/status/", "/api/app/proactive/notices/" + noticeId + "/"])
        assert.equal(pedidasLentas.filter((r) => r === "GET " + ruta).length, 1, "sin reinicios: " + ruta);
      // Segunda visita: el reporte guardado aparece al instante, aunque el servidor tarde.
      assert.ok(await page.evaluate(() => localStorage.getItem("campu_report_v1")), "quedó guardado");
      const lento = async (route) => { await new Promise((r) => setTimeout(r, 4000)); return route.fallback(); };
      await page.route("**/api/app/proactive/**", lento);
      const inicio = Date.now();
      await page.goto(base + "/app/novedades/" + noticeId + "/");
      await cambios.waitFor({ timeout: 3000 });
      assert.ok(Date.now() - inicio < 3000, "abre con lo guardado sin esperar al servidor");
      await page.unroute("**/api/app/proactive/**", lento);
      // Lo guardado de otra cuenta se borra en cuanto la sesión dice quién eres.
      await page.evaluate(() => {
        const g = JSON.parse(localStorage.getItem("campu_report_v1"));
        localStorage.setItem("campu_report_v1", JSON.stringify({ ...g, owner: "campus:otra-cuenta" }));
      });
      // Las fechas de ejemplo son de setiembre: «hoy» tiene que estar en esa semana.
      await page.clock.setFixedTime(new Date("2026-09-22T15:00:00-05:00"));
      await page.goto(base + "/app/novedades/" + noticeId + "/");
      await cambios.waitFor();
      assert.equal(
        JSON.parse(await page.evaluate(() => localStorage.getItem("campu_report_v1")) ?? "{}").owner,
        session.analyticsId,
        "lo de otra cuenta se reemplaza por el reporte propio",
      );
      // Lo guardado nunca lleva el pedido preparado para la IA.
      assert.ok(!(await page.evaluate(() => localStorage.getItem("campu_report_v1") ?? "")).includes('"prompt"'), "sin pedido para la IA");
      assert.deepEqual(await page.evaluate(() => window.__campuFlash), [], "nada parpadea antes del reporte");
      assert.equal(await page.locator(".campu-loading").count(), 0);
      const titularCambio = (await page.locator(".campu-home h1").innerText()).replace(/\s+/g, " ");
      assert.match(titularCambio, /^(Encontré \d+ cambios en tus cursos\.|Cambió |Publicaron |Ya no aparece|Hay un anuncio)/, titularCambio);
      assert.equal(await page.getByRole("heading", { name: "Ajustes de avisos" }).count(), 0);
      assert.match(await cambios.innerText(), /nota oficial en mi upc/i, "el cambio se ve sin abrir nada");
      // Y el orden: el cambio va antes que lo que viene.
      const orden = await page.evaluate(() => {
        const q = (s) => document.querySelector(s);
        const c = q(".campu-home .campu-changes"), w = q(".campu-home .campu-upcoming");
        return !w || Boolean(c.compareDocumentPosition(w) & Node.DOCUMENT_POSITION_FOLLOWING);
      });
      assert.equal(orden, true, "el cambio va primero");
      await openDetail();
      await page
        .getByRole("heading", { name: "Esto es lo que pude revisar." })
        .waitFor();
      assert.equal(await page.evaluate(() => window.permissionRequests), 0);
      assert.equal(await page.evaluate(() => !!window.injected), false);
      assert.ok(await page.getByText("0 / 20").count());
      // Procedencia: una nota de Mi UPC no se presenta como de Blackboard.
      assert.ok(
        await page.getByText("Nota oficial en Mi UPC · 202620", { exact: false }).count(),
      );
      assert.ok(await page.getByText("Antes no tenía nota registrada.").count());
      assert.ok(await page.getByText("Peso: 15%").count());
      // Lo que viene: Campito lo cuenta bajo el titular y cada momento se ve sin tocar nada.
      const viene = page.locator(".campu-upcoming");
      const frase = (await page.locator(".campu-home .campu-next-line").innerText()).replace(/\s+/g, " ");
      assert.ok(frase.startsWith("Esta semana tienes 2 entregas"), frase);
      // Un domingo sigue siendo de su semana: la próxima tiene dos cosas.
      assert.ok(frase.endsWith("La próxima, 2 entregas."), frase);
      // El título con HTML queda como texto.
      assert.ok(await viene.locator("li").getByText("TB2", { exact: true }).count());
      assert.equal(await viene.getByText("TB1", { exact: true }).count(), 0);
      const adelante = viene.getByRole("button", { name: "Semana siguiente" });
      await adelante.click();
      const proxima = (await viene.innerText()).replace(/\s+/g, " ");
      assert.match(proxima, /Próxima semana/, proxima);
      assert.ok(await viene.locator("li").getByText("TP1", { exact: true }).count());
      assert.match(proxima, /28 set–4 oct/, proxima);
      assert.ok(await viene.locator("li").getByText("Entrega del domingo", { exact: true }).count());
      assert.ok(await viene.getByText("Aún sin publicar").count());
      while (await adelante.isEnabled()) await adelante.click();
      assert.ok(await viene.locator("li").getByText("Examen parcial", { exact: true }).count());
      assert.equal(await viene.locator("li").getByText("TP1", { exact: true }).count(), 0);
      // Lo que no tiene fecha no entra en la tira: va en una línea aparte.
      assert.equal(await viene.locator("li").getByText("Examen final", { exact: true }).count(), 0);
      assert.equal(
        (await viene.locator(".campu-undated").innerText()).trim(),
        "Sin fecha confirmada: Examen final",
      );
      // Un curso sin cronograma se nombra con su motivo, sin el sufijo "- Virtual".
      const sinCronograma = (await viene.locator(".campu-uncovered").innerText()).replace(/\s+/g, " ");
      assert.match(sinCronograma, /solo te aviso lo que publiquen en Blackboard/, sinCronograma);
      assert.match(sinCronograma, /Matemática Computacional no encontré su sílabo ni un cronograma/, sinCronograma);
      assert.equal(await page.evaluate(() => !!window.injected), false);
      // Un material retirado se resume en una línea; no se lista página por página.
      const cambiosTexto = (await page.locator(".campu-changes").first().innerText()).replace(/[^\S\n]+/g, " ");
      assert.match(cambiosTexto, /Tu profe retiró o reorganizó una página de material\. No necesitas hacer nada\./, cambiosTexto);
      assert.equal(await page.getByText("Ya no aparece en la fuente", { exact: false }).count(), 0);
      assert.ok(!cambiosTexto.includes("Planificar la gestión de los Riesgos"), cambiosTexto);
      // Un material cambiado de un aviso antiguo: sin nombre interno, sin fecha como estado y sin entidades.
      assert.match(cambiosTexto, /Página del curso/, cambiosTexto);
      assert.match(cambiosTexto, /Control & Monitoreo:\nValidar el alcance\./, cambiosTexto);
      // Comparaciones y ejemplos escritos por el profesor no se borran al limpiar.
      assert.ok(cambiosTexto.includes("Usa 0 < x < 10 y x > 2, y escribe <section> como ejemplo."), cambiosTexto);
      // Un correo de la UPC: qué hacer y hasta cuándo, sin estado ni categoría internos,
      // y el enlace solo va a Outlook.
      assert.match(cambiosTexto, /Correo de la UPC · Te pide hacer algo\s+Revisa la constancia solicitada/i, cambiosTexto);
      assert.match(cambiosTexto, /Hasta el viernes, 27 de noviembre|Hasta el viernes 27 de noviembre/, cambiosTexto);
      assert.ok(!/Estado: action|documents/.test(cambiosTexto), cambiosTexto);
      const enlaceCorreo = page.locator(".campu-changes").first().getByRole("link", { name: "Abrir Outlook" });
      assert.equal(await enlaceCorreo.getAttribute("href"), "https://outlook.cloud.microsoft/mail/");
      assert.equal(await page.locator('a[href^="https://evil.test"]').count(), 0);
      const pagina = await page.locator("body").innerText();
      for (const raro of ["ultraDocumentBody", "&nbsp;", "&amp;", "Estado: 2026-"]) assert.ok(!pagina.includes(raro), raro);
      assert.ok(
        await page
          .getByText("Notas oficiales de Mi UPC: necesita que renueves la conexión")
          .count(),
      );
      // Lo revisado llega plegado: la frase se ve y el detalle se abre a pedido.
      const revisado = page.locator("details.campu-context");
      assert.equal(await revisado.getAttribute("open"), null);
      assert.ok(await revisado.locator(":scope > summary").getByText(prepared.summary).isVisible());
      await revisado.locator(":scope > summary").click();
      await page
        .getByRole("button", { name: "Copiar pedido preparado" })
        .click();
      assert.equal(
        (await page.evaluate(() => window.copies))[0],
        prepared.prompt,
      );
      // Los ajustes van después de los avisos. En el detalle llegan plegados; en la
      // vista simple ya se pidieron con su botón y llegan abiertos.
      const plegados = page.locator("details#avisos");
      assert.ok(
        await page.evaluate(() => {
          const pos = (sel) => document.querySelector(sel)?.getBoundingClientRect().top ?? -1;
          return pos(".campu-notices") < pos("details#avisos");
        }),
        "avisos, luego ajustes",
      );
      if ((await plegados.getAttribute("open")) === null)
        await plegados.locator(":scope > summary").click();
      await page.getByLabel("Por correo").uncheck();
      await page.getByRole("button", { name: "Guardar ajustes" }).click();
      await page
        .getByText("Listo. Reviso tus cursos", { exact: false })
        .waitFor();
      assert.equal(saved, 1);
      assert.equal(preferences.email, false);
      // Apodo: sugerido de entrada, símbolos rechazados sin llamar al servidor,
      // y guardarlo no toca las preferencias.
      const apodo = page.getByLabel("Mi apodo");
      assert.equal(await apodo.getAttribute("placeholder"), "Alejo");
      await apodo.fill("<b>x</b>");
      await page.getByRole("button", { name: "Guardar apodo" }).click();
      await page.getByText("Usa solo letras", { exact: false }).waitFor();
      assert.equal(nicknameCalls, 0);
      await apodo.fill("Ale");
      // La sesión se revalida cada 15 s y avisa a la página: eso no debe
      // vaciar la pantalla, volver a pedir el estado ni borrar lo escrito.
      const antes = statusCalls;
      await page.evaluate(async () => {
        const detail = await (await fetch("/api/app/session")).json();
        for (let i = 0; i < 3; i++)
          window.dispatchEvent(new CustomEvent("campus:session-updated", { detail }));
      });
      await page.waitForTimeout(400);
      assert.equal(statusCalls, antes);
      assert.equal(await apodo.inputValue(), "Ale");
      await page.getByRole("button", { name: "Guardar apodo" }).click();
      await page.getByText("Listo, te voy a decir Ale.").waitFor();
      assert.equal(nickname, "Ale");
      assert.equal(saved, 1);
      await apodo.fill("");
      await page.getByRole("button", { name: "Guardar apodo" }).click();
      await page.getByText("Listo, vuelvo a usar tu nombre.").waitFor();
      assert.equal(nickname, null);
      assert.equal(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        true,
      );
      assert.equal(
        await page.evaluate(
          (t) =>
            JSON.stringify({ ...localStorage, ...sessionStorage }).includes(t),
          prepared.prompt,
        ),
        false,
      );
      await mkdir(".test-results/proactive", { recursive: true });
      await page.screenshot({
        path: `.test-results/proactive/${width}.png`,
        fullPage: true,
      });
      await page
        .getByRole("button", { name: "Eliminar mis preparaciones y pausar" })
        .click();
      assert.equal(deleted, 0);
      await page.getByRole("button", { name: "Sí, borrar" }).click();
      await page
        .getByText(
          "Tus preparaciones se eliminaron y el seguimiento quedó desactivado.",
        )
        .waitFor();
      assert.equal(deleted, 1);
      // Borrar deja el navegador sin reporte guardado, también si una carga termina después.
      await page.waitForTimeout(300);
      assert.equal(await page.evaluate(() => localStorage.getItem("campu_report_v1")), null, "sin reporte guardado tras borrar");
      assert.equal(
        await page.getByText("Trabajo privado", { exact: false }).count(),
        0,
      );
      await page.evaluate(
        (detail) =>
          window.dispatchEvent(
            new CustomEvent("campus:session-updated", { detail }),
          ),
        {
          ...session,
          authenticated: false,
          analyticsId: undefined,
          email: undefined,
        },
      );
      await page
        .getByRole("heading", { name: "Mira tu semana sin abrir el aula virtual." })
        .waitFor();
      // El botón de entrar se lee bien: contraste AA (4.5:1) entre texto y fondo.
      const contraste = await page
        .getByRole("link", { name: "Continuar con Google" })
        .evaluate((el) => {
          const s = getComputedStyle(el);
          const lum = (c) => {
            const [r, g, b] = c.match(/\d+(\.\d+)?/g).slice(0, 3).map((v) => {
              const x = v / 255;
              return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
            });
            return 0.2126 * r + 0.7152 * g + 0.0722 * b;
          };
          const [a, b] = [lum(s.color), lum(s.backgroundColor)].sort((x, y) => y - x);
          return (a + 0.05) / (b + 0.05);
        });
      assert.ok(contraste >= 4.5, "contraste de Entrar a Campus: " + contraste.toFixed(2));
      assert.equal(
        await page
          .getByRole("button", { name: "Guardar ajustes" })
          .count(),
        0,
      );
      // Si /status carga pero los avisos fallan, el siguiente evento de sesión
      // vuelve a intentarlo en vez de dejar la pantalla sin contenido.
      failNotices = true;
      await page.reload();
      for (let i = 0; i < 50 && !noticesFailed; i++)
        await page.waitForTimeout(100);
      assert.ok(noticesFailed >= 1);
      // El fallo puede llegar por el adelanto antes de que la página escuche eventos:
      // se espera a que la página lo muestre para que el reintento no se pierda.
      await page.locator(".campu-alert").first().waitFor();
      failNotices = false;
      const antesReintento = statusCalls;
      await page.evaluate(
        (detail) =>
          window.dispatchEvent(
            new CustomEvent("campus:session-updated", { detail }),
          ),
        session,
      );
      // Con el aviso ya abierto, la vista pasa a la simple: el detalle se abre después.
      await page.locator(".campu-home").waitFor();
      await openDetail();
      await page
        .getByRole("heading", { name: "Esto es lo que pude revisar." })
        .waitFor();
      assert.equal(statusCalls, antesReintento + 1);
      // El resumen semanal aún no está listo: el siguiente evento reintenta solo
      // /week, sin vaciar la pantalla ni borrar lo escrito.
      failWeek = true;
      await page.goto(base + "/app/novedades/?ver=avisos");
      for (let i = 0; i < 50 && !weekFailed; i++)
        await page.waitForTimeout(100);
      assert.ok(weekFailed >= 1);
      // Sin semana preparada, los correos de la UPC siguen a mano para activarlos o quitarlos.
      await page.locator('[data-strip="mail"], .campu-mail').first().waitFor();
      await openDetail();
      await page.locator("#avisos").waitFor();
      const apodoSemana = page.getByLabel("Mi apodo");
      await apodoSemana.fill("Ale");
      failWeek = false;
      const antesSemana = statusCalls;
      const semanaLista = page.waitForResponse((r) => r.url().includes("/api/app/proactive/week") && r.ok());
      await page.evaluate(
        (detail) =>
          window.dispatchEvent(
            new CustomEvent("campus:session-updated", { detail }),
          ),
        session,
      );
      await semanaLista;
      // Tras la campana no salen lo revisado, el dispositivo ni la zona horaria.
      for (const sel of [".campu-context", ".campu-device", 'select'])
        assert.equal(await page.locator(".campu-updates " + sel).count(), 0, sel);
      // La semana tardó: se actualiza una sola vez lo que faltaba revisar, sin tocar lo escrito.
      for (let i = 0; i < 40 && statusCalls === antesSemana; i++) await page.waitForTimeout(50);
      assert.equal(statusCalls, antesSemana + 1);
      assert.equal(await apodoSemana.inputValue(), "Ale");
      // Un evento de sesión llega mientras el primer /week sigue en vuelo: la
      // lectura nueva no se salta por la anterior y el resumen termina cargando.
      weekDelay = 1500;
      const empezadas = weekStarted;
      await page.goto(base + "/app/novedades/?ver=avisos");
      for (let i = 0; i < 50 && weekStarted === empezadas; i++)
        await page.waitForTimeout(100);
      assert.ok(weekStarted > empezadas);
      weekDelay = 0;
      const semanaNueva = page.waitForResponse(
        (r) => r.url().includes("/api/app/proactive/week") && r.ok(),
        { timeout: 8000 },
      );
      await page.evaluate(
        (detail) =>
          window.dispatchEvent(
            new CustomEvent("campus:session-updated", { detail }),
          ),
        session,
      );
      await semanaNueva;
      await openDetail();
      await page.getByText("Cómo uso tus datos").waitFor();
      // Vista simple: una frase, lo próximo y lo nuevo por día; el detalle, tras un botón.
      await page.clock.setFixedTime(new Date("2026-09-22T15:00:00-05:00"));
      await page.goto(base + "/app/novedades/");
      const home = page.locator(".campu-home");
      await home
        .locator("h1")
        .getByText("Esta semana tienes", { exact: false })
        .waitFor();
      const titular = (await home.locator("h1").innerText()).replace(/\s+/g, " ");
      assert.ok(titular.startsWith("Esta semana tienes 2 entregas"), titular);
      assert.equal(await page.evaluate(() => !!window.injected), false);
      // La tira de la semana y una lista por día, sin pestañas.
      const cal = home.locator(".campu-upcoming");
      assert.equal(await cal.getByRole("tab").count(), 0);
      const dia = cal.locator('[data-day="2026-09-25"]');
      assert.match(await dia.getAttribute("aria-label"), /1 entrega/);
      await dia.click();
      assert.equal(await dia.getAttribute("aria-pressed"), "true");
      const semana = (await cal.innerText()).replace(/\s+/g, " ");
      // Un título con HTML se muestra limpio: ni se ejecuta ni se ven las etiquetas.
      assert.ok(semana.includes("TB2") && !semana.includes("<img"), semana);
      assert.equal((await page.locator("body").innerText()).includes("onerror"), false);
      assert.ok(semana.includes("Curso de prueba"), semana);
      assert.ok(semana.includes("Avance 4") && semana.includes("Otro curso"), semana);
      assert.match(semana, /Viernes 25 Avance 4 Otro curso (11:59|23:59)/i, semana);
      assert.equal(await cal.locator(".campu-item").count(), 2);
      // Lo que solo tiene semana dice el rango, no un día inventado.
      const hora = async (title) =>
        (await cal.locator(".campu-item", { hasText: title }).locator(".campu-time").innerText()).replace(/\s+/g, " ");
      assert.match(await hora("TB2"), /^21–27 se[pt]/);
      // Una entrega publicada en Blackboard no dice que falte publicarla.
      const avance = cal.locator(".campu-item", { hasText: "Avance 4" });
      await avance.locator(".campu-item-head").click();
      assert.equal(await avance.locator(".campu-item-more").getByText("Todavía no está como tarea").count(), 0);
      await avance.locator(".campu-item-head").click();
      // La próxima semana, con la flecha: lo no publicado se dice y la hora del cronograma va en 24 h.
      await cal.getByRole("button", { name: "Semana siguiente" }).click();
      const proximaSemana = (await cal.innerText()).replace(/\s+/g, " ");
      assert.ok(/TP1.*Aún sin publicar/.test(proximaSemana), proximaSemana);
      assert.match(proximaSemana, /Entrega del domingo.*23:30/, proximaSemana);
      assert.match(await hora("TP1"), /^28 se[pt]–4 oct/);
      // Una entrega se abre para ver de dónde sale, con ratón y con teclado.
      const tp1 = cal.locator(".campu-item", { hasText: "TP1" });
      const cabeza = tp1.locator(".campu-item-head");
      assert.equal(await cabeza.getAttribute("aria-expanded"), "false");
      assert.equal(await tp1.locator(".campu-item-more").count(), 0);
      await cabeza.click();
      assert.equal(await cabeza.getAttribute("aria-expanded"), "true");
      const mas = (await tp1.locator(".campu-item-more").innerText()).replace(/\s+/g, " ");
      assert.ok(mas.includes("De dónde lo sé") && mas.includes("Sílabo oficial · Página 2"), mas);
      assert.ok(mas.includes("Semana 10: evaluación."), mas);
      assert.ok(mas.includes("Todavía no está como tarea en Blackboard"), mas);
      await cabeza.click();
      assert.equal(await cabeza.getAttribute("aria-expanded"), "false");
      await cabeza.focus();
      await page.keyboard.press("Enter");
      assert.equal(await cabeza.getAttribute("aria-expanded"), "true");
      await page.keyboard.press("Enter");
      assert.equal(await cabeza.getAttribute("aria-expanded"), "false");
      // Tus entregas en Google Calendar u Outlook: un botón bajo la semana, que abre la
      // tarjeta en una hoja inferior. En la portada no hay franjas de avisos.
      const calFranja = page.locator('.campu-upcoming .campu-cal-strip[data-strip="calendar"]');
      await calFranja.waitFor();
      assert.equal(await page.locator(".campu-cal-sync:not(.campu-mail)").count(), 1, "una sola vez");
      assert.equal(await page.locator("[data-wa-strip]").isVisible(), false, "WhatsApp va tras la campana");
      assert.equal(await page.locator('[data-strip="mail"], .campu-mail').count(), 0);
      assert.match(await calFranja.innerText(), /Tus entregas en tu calendario\s*Agregar/);
      if (process.env.CAL_SHOT_DIR && width === 390) await page.screenshot({ path: process.env.CAL_SHOT_DIR + "/celular-franjas.png" });
      const calHoja = page.locator('.campu-cal-sheet[data-sheet="calendar"]');
      assert.equal(await calHoja.isVisible(), false);
      await calFranja.click();
      await calHoja.waitFor();
      const sync = calHoja.locator(".campu-cal-sync");
      // Sin paso previo: cada calendario es un botón con su logo. El primer toque crea el
      // enlace y abre Google en una pestaña que se pidió antes de esperar al servidor.
      assert.deepEqual(
        await sync.locator(".campu-cal-sync-target").allInnerTexts(),
        ["Google Calendar", "Outlook", "iPhone o Mac", "Copiar enlace"],
      );
      await page.context().route("https://calendar.google.com/**", (r) =>
        r.fulfill({ status: 200, contentType: "text/html", body: "ok" }),
      );
      const [pestana] = await Promise.all([
        page.waitForEvent("popup"),
        sync.getByRole("button", { name: "Google Calendar" }).click(),
      ]);
      await pestana.waitForURL(/^https:\/\/calendar\.google\.com\//);
      const first = calendarUrl;
      assert.equal(pestana.url(), "https://calendar.google.com/calendar/render?cid=" + encodeURIComponent(first));
      assert.equal(await pestana.evaluate(() => window.opener), null, "sin acceso a Campus");
      await pestana.close();
      const google = sync.getByRole("link", { name: "Google Calendar" });
      await google.waitFor();
      assert.equal(
        await google.getAttribute("href"),
        "https://calendar.google.com/calendar/render?cid=" + encodeURIComponent(first),
      );
      assert.match(await sync.getByRole("link", { name: "Outlook", exact: true }).getAttribute("href"), /^https:\/\/outlook\.office\.com\/calendar\/0\/addfromweb\?url=https%3A%2F%2Fcampuscli\.com%2Fcal%2F/);
      assert.equal(await sync.getByRole("link", { name: "iPhone o Mac" }).getAttribute("href"), first.replace("https:", "webcal:"));
      await sync.getByRole("button", { name: "Copiar enlace" }).click();
      await sync.getByRole("status").waitFor();
      assert.equal(await page.evaluate(() => window.copies.at(-1)), first);
      // El enlace es una credencial: no queda en el reporte guardado del navegador.
      assert.ok(!(await page.evaluate(() => localStorage.getItem("campu_report_v1") ?? "")).includes("/cal/"), "sin enlace en caché");
      await sync.locator("summary", { hasText: "Tu enlace es privado" }).click();
      await sync.getByRole("button", { name: "Cambiar enlace" }).click();
      await sync.getByText(/tu enlace es nuevo/).waitFor();
      assert.notEqual(calendarUrl, first);
      assert.equal(await sync.getByRole("link", { name: "iPhone o Mac" }).getAttribute("href"), calendarUrl.replace("https:", "webcal:"));
      await sync.getByRole("button", { name: "Quitar" }).click();
      await sync.getByRole("button", { name: "Google Calendar" }).waitFor();
      assert.deepEqual(calendarCalls, ["POST", "POST reset", "DELETE"]);
      if (process.env.CAL_SHOT_DIR && width === 390) await page.screenshot({ path: process.env.CAL_SHOT_DIR + "/celular-hoja.png" });
      await calHoja.getByRole("button", { name: "Cerrar" }).click();
      await calHoja.waitFor({ state: "hidden" });
      // Por debajo de la columna lateral, WhatsApp va en una franja en los avisos
      // (sin Plus en esta prueba) que abre la misma tarjeta en una hoja y la devuelve al cerrar.
      const franja = page.locator('.campu-channel[data-channel="whatsapp"]');
      await page.goto(base + "/app/novedades/?ver=avisos");
      await franja.waitFor();
      assert.match(await franja.innerText(), /WhatsApp\s*Plus\s*Resumen semanal/);
      assert.ok((await franja.boundingBox()).y > (await home.boundingBox()).y, "los avisos van antes que la franja");
      assert.equal(await page.locator("[data-wa-strip]").isVisible(), false, "sin franja repetida");
      // Con la franja, la tarjeta no se repite al final de la página.
      assert.equal(await page.locator(".novedades-extra [data-whatsapp-reminders]").isVisible(), false);
      await franja.click();
      const hoja = page.locator("[data-wa-sheet]");
      await hoja.locator("[data-whatsapp-reminders] [data-wa-upsell] a").waitFor();
      assert.equal(await hoja.evaluate((d) => d.open), true);
      await page.keyboard.press("Escape");
      await page.locator(".novedades-extra [data-whatsapp-reminders]").waitFor({ state: "attached" });
      assert.equal(await hoja.evaluate((d) => d.open), false);
      // Correos importantes de la UPC: son una fuente, no un canal de entrega. Un solo
      // toque acepta el permiso (con su texto a la vista) y conecta. Con la sesión de
      // Microsoft de Campus no se abre ninguna pestaña: la tarjeta pasa sola a «Activo».
      const fuentes = page.getByRole("region", { name: "¿Qué revisa Campito?" });
      const correoFranja = fuentes.locator('[data-strip="mail"]');
      assert.equal(await page.locator('#canales [data-strip="mail"]').count(), 0);
      await correoFranja.waitFor();
      await fuentes.getByRole("checkbox", { name: /Tus cursos/ }).waitFor();
      const cajaCorreo = await correoFranja.boundingBox();
      assert.ok(cajaCorreo.y >= (await franja.boundingBox()).y, "debajo de los canales");
      assert.match(await correoFranja.innerText(), /Correos de la UPC\s*Reviso si te piden algo\s*Activar/);
      assert.ok(cajaCorreo.height <= 76, "nombre y una explicación corta");
      if (process.env.CAL_SHOT_DIR) await correoFranja.screenshot({ path: process.env.CAL_SHOT_DIR + `/franja-correos-${width}.png` });
      await correoFranja.click();
      const correoHoja = page.locator('.campu-cal-sheet[data-sheet="mail"]');
      await correoHoja.waitFor();
      const activar = correoHoja.getByRole("button", { name: "Aceptar y activar" });
      assert.equal(await correoHoja.getByRole("checkbox").count(), 0, "un solo toque, sin casilla");
      assert.match(await correoHoja.innerText(), /Al aceptar autorizas lo que explica «Qué reviso y qué no»/);
      await correoHoja.locator("summary", { hasText: "Qué reviso y qué no" }).click();
      await correoHoja.getByText(outlook.permission).waitFor();
      if (process.env.CAL_SHOT_DIR && width === 390) await page.screenshot({ path: process.env.CAL_SHOT_DIR + "/celular-correos.png" });
      await page.context().route("https://www.browserbase.com/**", (r) =>
        r.fulfill({ status: 200, contentType: "text/html", body: "Microsoft" }),
      );
      outlookCalls.length = 0;
      let pestanas = 0;
      const contar = () => pestanas++;
      page.on("popup", contar);
      await activar.click();
      await correoHoja.getByText(/Conectando tu Outlook de la UPC con tu cuenta de Campus/).waitFor();
      if (process.env.CAL_SHOT_DIR && width === 390) await page.screenshot({ path: process.env.CAL_SHOT_DIR + "/celular-correos-conectando.png" });
      await correoHoja.getByText(/^Activo\./).waitFor({ timeout: 15000 });
      page.off("popup", contar);
      assert.equal(pestanas, 0, "sin abrir ninguna pestaña");
      assert.match(await correoFranja.innerText(), /Correos de la UPC\s*Reviso si te piden algo\s*Activo/);
      assert.deepEqual(outlookCalls.slice(0, 2), ['POST {"consent":true,"policy":"upc-important-mail-v3"}', "CONNECT"]);
      if (process.env.CAL_SHOT_DIR && width === 390) await page.screenshot({ path: process.env.CAL_SHOT_DIR + "/celular-correos-activo.png" });
      await correoHoja.getByRole("button", { name: "Desactivar y borrar avisos" }).click();
      await correoHoja.getByRole("button", { name: "Aceptar y activar" }).waitFor();
      assert.equal(outlookCalls.at(-1), "DELETE");
      if (width === 390) {
        // Sin la sesión de Microsoft de Campus: aparece «Entrar con Microsoft», que abre
        // la página de inicio de sesión con el toque del alumno y sin acceso a Campus.
        outlookSilent = false;
        await correoHoja.getByRole("button", { name: "Aceptar y activar" }).click();
        const entrar = correoHoja.getByRole("link", { name: "Entrar con Microsoft" });
        await entrar.waitFor();
        assert.equal(await entrar.getAttribute("href"), "https://www.browserbase.com/devtools-internal/fixture");
        assert.match(await entrar.getAttribute("rel"), /noopener/);
        const [microsoft] = await Promise.all([page.waitForEvent("popup"), entrar.click()]);
        await microsoft.waitForURL(/^https:\/\/www\.browserbase\.com\//);
        assert.equal(await microsoft.evaluate(() => window.opener), null, "sin acceso a Campus");
        await microsoft.close();
        await correoHoja.getByText(/^Activo\./).waitFor({ timeout: 20000 });
        await correoHoja.getByRole("button", { name: "Desactivar y borrar avisos" }).click();
        await correoHoja.getByRole("button", { name: "Aceptar y activar" }).waitFor();
        // Desactivar mientras una consulta de espera sigue en curso: su respuesta atrasada
        // no vuelve a mostrar Outlook como activo ni sigue preguntando.
        await correoHoja.getByRole("button", { name: "Aceptar y activar" }).click();
        await correoHoja.getByRole("link", { name: "Entrar con Microsoft" }).waitFor();
        outlookSlowGet = 3000;
        await page.waitForRequest((r) => r.method() === "GET" && new URL(r.url()).pathname === "/api/app/proactive/outlook/", { timeout: 10000 });
        await correoHoja.getByRole("button", { name: "Desactivar" }).click();
        await correoHoja.getByRole("button", { name: "Aceptar y activar" }).waitFor();
        const antes = outlookCalls.length;
        await page.waitForTimeout(outlookSlowGet + 5000);
        assert.equal(await correoHoja.getByText(/^Activo\./).count(), 0, "la respuesta atrasada no reactiva la tarjeta");
        assert.equal(await correoHoja.getByRole("button", { name: "Aceptar y activar" }).count(), 1);
        assert.equal(outlookCalls.slice(antes).filter((c) => c === "GET").length, 0, "no sigue preguntando");
        outlookSlowGet = 0;
        outlookSilent = true;
        // Va sola pero las consultas fallan: a los 45 s vuelven «Entrar con Microsoft» y
        // «Desactivar»; la tarjeta no se queda en «Conectando» sin salida.
        outlookFailGet = true;
        await correoHoja.getByRole("button", { name: "Aceptar y activar" }).click();
        await correoHoja.getByText(/Conectando tu Outlook de la UPC con tu cuenta de Campus/).waitFor();
        await correoHoja.getByRole("link", { name: "Entrar con Microsoft" }).waitFor({ timeout: 60000 });
        assert.equal(await correoHoja.getByRole("button", { name: "Desactivar" }).count(), 1);
        outlookFailGet = false;
        await correoHoja.getByRole("button", { name: "Desactivar" }).click();
        await correoHoja.getByRole("button", { name: "Aceptar y activar" }).waitFor();
        // Cambia la cuenta con la página abierta: el enlace de Microsoft de la anterior
        // no queda a la vista para la nueva.
        outlookSilent = false;
        await correoHoja.getByRole("button", { name: "Aceptar y activar" }).click();
        await correoHoja.getByRole("link", { name: "Entrar con Microsoft" }).waitFor();
        await correoHoja.getByRole("button", { name: "Cerrar" }).click();
        const cambiarA = (detail) => page.evaluate((d) => window.dispatchEvent(new CustomEvent("campus:session-updated", { detail: d })), detail);
        await cambiarA({ ...session, analyticsId: "campus:otra-cuenta", email: "otra@example.test" });
        await correoFranja.waitFor();
        await correoFranja.click();
        await correoHoja.getByText(/Conectando tu Outlook de la UPC|Falta conectar|Falta un paso/).waitFor();
        assert.equal(await correoHoja.getByRole("link", { name: "Entrar con Microsoft" }).count(), 0, "sin el enlace de la otra cuenta");
        await correoHoja.getByRole("button", { name: "Desactivar" }).click();
        await correoHoja.getByRole("button", { name: "Aceptar y activar" }).waitFor();
        await correoHoja.getByRole("button", { name: "Cerrar" }).click();
        await cambiarA(session);
        await correoFranja.waitFor();
        await correoFranja.click();
        await correoHoja.getByRole("button", { name: "Aceptar y activar" }).waitFor();
        outlookSilent = true;
      }
      await correoHoja.getByRole("button", { name: "Cerrar" }).click();
      await correoHoja.waitFor({ state: "hidden" });
      // En escritorio es la misma columna: sin tarjeta lateral que compita con las entregas.
      if (width === 1100) {
        await page.setViewportSize({ width: 1280, height: 844 });
        await correoFranja.waitFor();
        assert.equal(await page.locator(".novedades-extra").isVisible(), false, "sin columna lateral");
        await page.setViewportSize({ width, height: 844 });
      }
      // Sin semana que mostrar, la portada dice por qué y deja reintentar: nunca queda vacía.
      // El navegador corre con fecha simulada: los plazos se cuentan desde su reloj.
      const ahora = await page.evaluate(() => Date.now());
      const sinGuardado = () => page.evaluate(() => localStorage.clear());
      // El reporte guardado es de otra semana: si el servidor dice que la actual no está, no se muestra.
      assert.ok(await page.evaluate(() => localStorage.length));
      weekError = [404, "CONTEXT_NOT_READY"];
      review = { nextAt: ahora + 86400_000 };
      coverage = { complete: false, failedSources: ["_1_1:assignments", "_2_1:assignments", "miupc:grades:202620", "nueva:fuente"] };
      await page.goto(base + "/app/novedades/");
      await home.getByRole("heading", { name: "Todavía no tengo lista tu semana" }).waitFor();
      await home.getByText("Mi próxima revisión:").waitFor();
      await home.getByText("Tareas de Blackboard, Notas oficiales de Mi UPC, otras fuentes. Lo intento de nuevo en mi próxima revisión").waitFor();
      // Una revisión que ya pasó no se anuncia como próxima.
      review = { nextAt: ahora - 1000 };
      await page.goto(base + "/app/novedades/");
      await home.getByText("La verás aquí después de mi próxima revisión.").waitFor();
      review = null;
      const reintentar = home.getByRole("button", { name: "Volver a intentar" });
      await reintentar.click();
      await home.getByText(/Consulté a las .*Aún no hay una semana nueva/).waitFor();
      weekError = [503, "TEMPORAL"];
      await reintentar.click();
      await home.getByRole("heading", { name: "No pude cargar tu semana" }).waitFor();
      // El botón y el reintento automático comparten la misma consulta.
      weekError = null;
      coverage = { complete: true };
      weekDelay = 400;
      const antesCompartida = weekStarted;
      await reintentar.click();
      await page.evaluate((detail) => window.dispatchEvent(new CustomEvent("campus:session-updated", { detail })), session);
      await home.locator(".campu-upcoming").waitFor();
      weekDelay = 0;
      assert.equal(weekStarted, antesCompartida + 1);
      // Al llegar la semana también se actualiza lo que faltaba revisar.
      await home.locator(".campu-partial").waitFor({ state: "detached" });
      // La carga se corta antes de pedir la semana: tampoco se queda "Revisando".
      await sinGuardado();
      failNotices = true;
      await page.goto(base + "/app/novedades/");
      await home.getByRole("heading", { name: "No pude cargar tu semana" }).waitFor();
      failNotices = false;
      // Una conexión vencida no se arregla esperando: se pide renovarla.
      await sinGuardado();
      weekError = [409, "CONNECTION_REQUIRED"];
      await page.goto(base + "/app/novedades/");
      await home.getByRole("link", { name: "Renovar la conexión" }).waitFor();
      weekError = null;
      // Hay revisión pero ninguna semana. Los materiales aplazados no cuentan como faltantes.
      await sinGuardado();
      noTerm = [];
      coverage = { complete: false, failedSources: [], deferredSources: ["_1_1:materials"] };
      await page.goto(base + "/app/novedades/");
      await home.getByRole("heading", { name: "No encontré entregas próximas con fecha" }).waitFor();
      assert.equal(await home.locator(".campu-partial").count(), 0);
      assert.equal(await reintentar.count(), 0);
      // Lo abierto con fecha se muestra aunque venga en la segunda tanda; lo entregado y lo vencido, no.
      await sinGuardado();
      const tarea = (id, title, days, extra = {}) => ({ id, kind: "assignment", course: "Curso de prueba", title, dueAt: new Date(ahora + days * 86400_000).toISOString(), source: "blackboard_list_assignments", ...extra });
      noTerm = [tarea("t1", "Tarea vencida", -1), tarea("t2", "Tarea entregada", 5, { submitted: true }), tarea("t3", "Tarea abierta", 5)];
      await page.goto(base + "/app/novedades/");
      await home.getByRole("heading", { name: "Esto es lo que ya tiene fecha" }).waitFor();
      assert.equal(await home.locator(".campu-open-facts article").count(), 1);
      await home.locator(".campu-open-facts").getByText("Tarea abierta").waitFor();
      noTerm = null;
      coverage = { complete: false };
      // Entregas no lleva avisos ni ajustes: van tras la campana.
      await page.goto(base + "/app/novedades/");
      await home.locator(".campu-upcoming").waitFor();
      assert.equal(await home.locator(".campu-notice-list, .campu-home-foot").count(), 0);
      await page.goto(base + "/app/novedades/?ver=avisos");
      await home.getByRole("heading", { name: "Tus avisos" }).waitFor();
      assert.equal(await home.locator(".campu-upcoming").count(), 0);
      assert.equal(
        await home.getByRole("link", { name: /Ya preparé tu semana/ }).getAttribute("href"),
        "/app/novedades/" + noticeId + "/",
      );
      // El dispositivo ya aceptó push. Tras registrarlo también debe guardarse
      // la preferencia, incluso si la respuesta anterior incluía metadatos.
      await page.evaluate(() => {
        window.Notification.requestPermission = async () => "granted";
        Object.defineProperty(navigator.serviceWorker, "ready", {
          value: Promise.resolve({ pushManager: { getSubscription: async () => ({
            endpoint: "https://example.test/device", toJSON: () => ({ keys: {} }),
          }) } }),
        });
      });
      const pushToggle = home.getByRole("switch", { name: /Notificaciones/ });
      const registered = page.waitForResponse(r => r.url().includes("/proactive/subscriptions") && r.ok());
      await pushToggle.click();
      await registered;
      await home.locator('[role="switch"][aria-checked="true"]').filter({hasText:"Notificaciones"}).waitFor();
      assert.equal(preferences.push, true);
      // Antes se guardaron las preferencias sin correo: el interruptor lo muestra y lo enciende.
      const correoCanal = home.getByRole("switch", { name: /Correo/ });
      const antesCorreo = preferences.email;
      assert.equal(await correoCanal.getAttribute("aria-checked"), String(antesCorreo));
      await correoCanal.click();
      await page.waitForFunction(
        (on) => document.querySelector('.campu-channel[role="switch"]')?.getAttribute("aria-checked") === on,
        String(!antesCorreo),
      );
      assert.equal(preferences.email, !antesCorreo);
      await correoCanal.click();
      await page.waitForFunction(
        (on) => document.querySelector('.campu-channel[role="switch"]')?.getAttribute("aria-checked") === on,
        String(antesCorreo),
      );
      // La cobertura incompleta no se esconde con el detalle.
      assert.ok(await home.getByText("Todavía me falta revisar una parte.").count());
      // Lo que depende de la persona se pide con su enlace; nunca se la manda a mirar su aula.
      assert.equal(await home.locator(".campu-partial").getByRole("link", { name: "renueves tu conexión" }).getAttribute("href"), "/app/perfil/");
      assert.equal(await home.getByText("míralo en tu aula").count(), 0);
      // Los ajustes siguen la misma columna que los avisos, sin otro botón.
      const ajustes = page.getByRole("heading", { name: "¿Qué revisa Campito?" });
      await ajustes.waitFor();
      assert.equal(await page.locator(".campu-context").count(), 0);
      // De qué te aviso: cada tema se prende y apaga de un toque, sin botón de guardar.
      const tema = home.getByRole("button", { name: "Anuncios" });
      const conAnuncios = preferences.categories.includes("announcements");
      await tema.click();
      await page.waitForFunction(
        (on) => [...document.querySelectorAll(".campu-topics button")].find((b) => b.textContent.startsWith("Anuncios"))?.getAttribute("aria-pressed") === on,
        String(!conAnuncios),
      );
      assert.equal(preferences.categories.includes("announcements"), !conAnuncios);
      assert.equal(await home.getByRole("button", { name: /Más ajustes|Ocultar ajustes/ }).count(), 0);
      const inboxBox = await home.boundingBox();
      for (const selector of ["#avisos", ".campu-privacy"]) {
        const box = await page.locator(selector).boundingBox();
        assert.ok(Math.abs(box.width - inboxBox.width) < 1 && Math.abs(box.x - inboxBox.x) < 1);
      }
      // El resumen cambia con la celda elegida ya vacía: vuelve a la primera con algo.
      weeklyNotice = true;
      await page.goto(base + "/app/novedades/" + noticeId + "/");
      // El aviso sin cambios (como el del correo) abre la vista simple, con el detalle plegado.
      await page.locator(".campu-home").waitFor();
      assert.equal(await page.locator(".campu-heading").count(), 0);
      await openDetail();
      const cambio = page.locator(".campu-upcoming");
      await cambio.getByRole("button", { name: "Semana siguiente" }).click();
      weekAlt = true;
      await page.getByRole("button", { name: "Ver mi resumen de esta semana" }).click();
      await cambio.locator("li").getByText("TB2", { exact: true }).waitFor();
      weekAlt = false;
      assert.equal(await cambio.locator(".campu-item").count(), 1);
      weeklyNotice = false;
      assert.deepEqual(errors, []);
      console.log(
        JSON.stringify({
          width,
          weekInFlightRace: true,
          retryWeekWithoutReset: true,
          retryAfterFailure: true,
          simpleHome: true,
          copy: true,
          preferences: true,
          noAutomaticPermission: true,
          escapedContent: true,
          deletion: true,
          accountIsolation: true,
          noOverflow: true,
        }),
      );
    } finally {
      await ctx.close();
    }
  }
} finally {
  await browser.close();
  await new Promise((r) => server.close(r));
}
