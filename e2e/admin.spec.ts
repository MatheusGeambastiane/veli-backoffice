import { expect, test, type Page } from "@playwright/test";
import { createServer } from "node:http";

const email = "admin@example.test";
const password = "test-only-123";
const payload = Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 3600 })).toString("base64url");
const access = `mock.${payload}.mock`;

const expired = `mock.${Buffer.from(JSON.stringify({ exp: 1 })).toString("base64url")}.mock`;
let loginAccess = access;
let refreshStatus = 200;

// NextAuth calls this endpoint server-side. Keep the real session and CSRF flow.
const api = createServer(async (req, res) => {
  if (req.method === "POST" && req.url === "/dashboard/auth/refresh/") {
    res.writeHead(refreshStatus, { "Content-Type": "application/json" });
    res.end(JSON.stringify(refreshStatus === 200 ? { access: loginAccess } : { detail: "Refresh recusado" }));
    return;
  }
  if (req.method !== "POST" || req.url !== "/dashboard/auth/login/") {
    res.writeHead(404).end();
    return;
  }
  let body = "";
  for await (const chunk of req) body += chunk;
  const input = JSON.parse(body);
  const valid = input.email === email && input.password === password;
  res.writeHead(valid ? 200 : 401, { "Content-Type": "application/json" });
  res.end(JSON.stringify(valid
    ? { access: loginAccess, refresh: "mock", role: "admin", full_name: "Admin Teste" }
    : { detail: "Acesso recusado" }));
});

test.beforeAll(async () => {
  await new Promise<void>((resolve, reject) => {
    api.once("error", reject).listen(3201, "127.0.0.1", resolve);
  });
});
test.afterAll(() => { api.close(); });

test.beforeEach(async ({ page }) => {
  await page.route("**/*", async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin === "http://127.0.0.1:3200") return route.continue();
    if (url.origin !== "http://127.0.0.1:3201" || request.method() !== "GET") return route.abort();
    if (url.pathname !== "/dashboard/subscriptions/active-students/") return route.fulfill({ status: 404 });
    if (request.headers().authorization !== `Bearer ${access}`) return route.fulfill({ status: 401 });
    const results = url.searchParams.get("search") === "Inexistente" ? [] : [{
      id: 12, student: { id: 3, full_name: "Ana Teste" }, turma: { id: 7, name: "Inglês A1" },
      order_id: 42, payment_mode: "monthly", status: "active",
    }];
    return route.fulfill({ json: { count: results.length, results, next: null, previous: null } });
  });
});

async function login(page: Page, value: string) {
  await page.locator("#email").fill(email);
  await page.locator("#password").fill(value);
  await page.getByRole("button", { name: "Entrar na plataforma" }).click();
}

test("bloqueia a rota protegida antes e depois de um login inválido", async ({ page }) => {
  await page.goto("/students/active");
  await expect(page).toHaveURL(/\/login$/);
  await login(page, "invalida");
  await expect(page.getByText("Acesso recusado")).toBeVisible();
  await page.goto("/students/active");
  await expect(page).toHaveURL(/\/login$/);
});

test("autentica, consulta matrícula e filtra alunos ativos", async ({ page }) => {
  await page.goto("/login");
  await login(page, password);
  await expect(page).toHaveURL("http://127.0.0.1:3200/");
  await page.goto("/students/active");
  await expect(page.getByRole("link", { name: "Ana Teste" })).toHaveAttribute("href", "/classes/7?matricula=12");
  await expect(page.getByText("Mensal", { exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Pedido #42" })).toHaveAttribute("href", "/orders/42");
  await page.getByLabel("Buscar aluno, turma ou pedido").fill("Inexistente");
  await page.getByRole("button", { name: "Buscar", exact: true }).click();
  await expect(page.getByText("Nenhum aluno encontrado.")).toBeVisible();
});

for (const width of [390, 1440]) {
  test(`calendário mensal após login em ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    // Still Monday evening in Bahia, regardless of browser timezone.
    await page.clock.setFixedTime(new Date("2024-01-02T01:00:00Z"));
    const group = {
      id: 1, course_name: "Inglês A1", teacher_full_name: "Ana Teste", total_students: 0,
      // Production DRF returns Brazilian dates. Also cover ISO responses.
      start_date: width === 390 ? "08/01/2024" : "2024-01-08",
      finish_date: width === 390 ? "15/01/2024" : "2024-01-15",
      days_of_week: ["Monday"],
      time: "08:00:00", is_active: true,
    };
    await page.route("**/dashboard/student-classes/summary/", route => route.fulfill({ json: {} }));
    let fail = true;
    await page.route("**/dashboard/student-classes/?*", route => {
      const params = new URL(route.request().url()).searchParams;
      expect(params.get("is_active")).toBe("true");
      const first = params.get("page") === "1";
      return route.fulfill({ json: {
        count: 4, next: first ? "?page=2" : null,
        results: first ? [group, { ...group, id: 2, is_active: false }] : [
          { ...group, id: 3, course_name: "Francês B2", total_students: 6 },
          { ...group, id: 4, total_students: null, days_of_week: ["Tue"] },
        ],
      } });
    });
    await page.route("**/dashboard/schedules/by_class/*/", route => {
      if (fail) return route.fulfill({ status: 503 });
      if (!route.request().url().endsWith("/3/")) {
        return route.fulfill({ status: 404, json: { detail: "Cronograma não encontrado para esta turma." } });
      }
      return route.fulfill({ json: { events: [
        { lesson: { lesson_type: "live", name: "Conversação" }, scheduled_datetime: "2024-01-09T01:30:00Z" },
        { lesson: { lesson_type: "asynchronous" }, scheduled_datetime: "2024-01-10T12:00:00Z" },
      ] } });
    });
    await page.goto("/login");
    await login(page, password);
    const calendar = page.getByRole("region", { name: "Calendário de aulas" });
    const button = (name: string) => calendar.getByRole("button", { name });
    await expect(calendar.getByRole("alert")).toBeVisible({ timeout: 15000 });
    await expect(calendar.getByText(/Nenhuma aula/)).toHaveCount(0);
    fail = false;
    await button("Tentar novamente").click();
    await expect(button("segunda-feira, 1 de janeiro")).toHaveAttribute("aria-current", "date");
    await expect(calendar.getByText(/Nenhuma aula/)).toBeVisible();
    const day = button("8 de janeiro, 2 aulas");
    await day.press("Enter");
    await expect(day).toHaveAttribute("aria-pressed", "true");
    await expect(calendar.getByRole("listitem")).toHaveCount(2);
    for (const value of ["0 alunos", "6 alunos", "22:30", "Prof. Ana Teste", "Francês B2 · Turma #3"]) {
      await expect(calendar.getByText(value, { exact: true }).first()).toBeVisible();
    }
    expect(await calendar.evaluate(el => el.scrollWidth <= el.clientWidth && el.getBoundingClientRect().right <= innerWidth)).toBe(true);
    await button("9 de janeiro, 1 aula").click();
    await expect(calendar.getByText("Total indisponível")).toBeVisible();
    await button("10 de janeiro").click();
    await expect(calendar.getByText(/Nenhuma aula/)).toBeVisible();
    await button("15 de janeiro, 1 aula").click();
    await expect(calendar.getByText("0 alunos")).toBeVisible();
    await button("22 de janeiro").click();
    await expect(calendar.getByText(/Nenhuma aula/)).toBeVisible();
    await button("Mês anterior").click();
    await expect(calendar.getByText("dezembro de 2023")).toBeVisible();
    await button("Próximo mês").click();
    await button("Próximo mês").click();
    await expect(button("29 de fevereiro")).toBeVisible();
    await button("Hoje").click();
    await expect(button("segunda-feira, 1 de janeiro")).toHaveAttribute("aria-pressed", "true");
  });
}

test.afterEach(() => {
  loginAccess = access;
  refreshStatus = 200;
});

for (const path of ["/analytics/leads", "/orders"]) {
  test(`renovação expirada em ${path} exige novo login`, async ({ page }) => {
    loginAccess = expired;
    await page.goto("/login");
    await login(page, password);
    await expect(page).toHaveURL("http://127.0.0.1:3200/");
    // Stop dashboard queries before simulating expiry on the next navigation.
    await page.goto("about:blank");
    refreshStatus = 400;
    await page.route("**/dashboard/**", route => route.fulfill({ status: 401 }));
    await page.goto(path);
    await expect(page).toHaveURL(/\/login$/);
  });
}

test("falha temporária na renovação permite recuperar a sessão sem novo login", async ({ page }) => {
  loginAccess = expired;
  await page.goto("/login");
  await login(page, password);
  await expect(page).toHaveURL("http://127.0.0.1:3200/");
  await page.goto("about:blank");
  refreshStatus = 503;
  await page.goto("/students/active");
  await expect(page.getByText("Admin Teste").first()).toBeVisible();
  await expect(page).toHaveURL(/\/students\/active$/);
  loginAccess = access;
  refreshStatus = 200;
  await page.reload();
  await expect(page.getByRole("link", { name: "Ana Teste" })).toBeVisible();
});

test("sessão expirada em tela aberta interrompe a consulta e volta ao login", async ({ page }) => {
  await page.goto("/login");
  await login(page, password);
  await expect(page).toHaveURL("http://127.0.0.1:3200/");
  await page.goto("/students/active");
  await expect(page.getByRole("link", { name: "Ana Teste" })).toBeVisible();
  let sent = false;
  await page.route("**/api/auth/session", route => route.fulfill({ json: { error: "SessionExpired" } }));
  await page.route("**/dashboard/subscriptions/active-students/**", route => {
    sent = true;
    return route.abort();
  });
  await page.getByLabel("Buscar aluno, turma ou pedido").fill("Inexistente");
  await page.getByRole("button", { name: "Buscar", exact: true }).click();
  await expect(page).toHaveURL(/\/login$/);
  expect(sent).toBe(false);
});

test("403 na consulta de pedidos mantém a sessão válida", async ({ page }) => {
  await page.route("**/dashboard/orders/**", route => route.fulfill({
    status: 403, json: { detail: "Sem permissão para consultar pedidos." },
  }));
  await page.goto("/login");
  await login(page, password);
  await expect(page).toHaveURL("http://127.0.0.1:3200/");
  await page.goto("/orders");
  await expect(page.getByText("Erro ao carregar pedidos.")).toBeVisible();
  await expect(page).toHaveURL(/\/orders$/);
  await page.goto("/students/active");
  await expect(page.getByRole("link", { name: "Ana Teste" })).toBeVisible();
});

test("Analytics mantém rótulos e totais visíveis nos rankings de Site e Aluno", async ({ page }) => {
  const pages = [
    { label: "/cursos/ingles/inscricao?utm_campaign=campanhadeconversaoinglesparaviagens", total: 1234567 },
    { label: "/teste-de-nivel", total: 3456 },
    { label: "/", total: 0 },
  ];
  const origins = [{ label: "instagram_stories_ingles_para_iniciantes_dezembro", total: 24680 }];
  const lessons = [{ label: "Como pedir informações e se localizar em uma cidade desconhecida", total: 321 }];
  const offers = [{ label: "Inglês para viagens internacionais • Plano anual", total: 12345 }];
  const students = [{ label: "Estudante de exemplo com nome completo muito longo", total: 12 }];

  await page.route("**/dashboard/analytics/?*", route => route.fulfill({ json: {
    big_numbers: { total_accesses: 2000000, unique_sessions: 50, unique_users: 32,
      offer_clicks: 10, conversion_rate: 2, average_duration_seconds: 45, errors: 0 },
    histogram: [], errors: [], funnel: [],
    placement_test: { started: 1, leads: 1, completed: 1, abandoned_after_lead: 0, converted: 1, recent_leads: [] },
    top_pages: pages, top_lessons: lessons, top_offers: offers,
    origins: origins.map(({ label, total }) => ({ origin: label, total })),
    top_students: students.map(({ label, total }) => ({ name: label, total })),
  } }));

  await page.setViewportSize({ width: 375, height: 900 });
  await page.goto("/login");
  await login(page, password);
  await expect(page).toHaveURL("http://127.0.0.1:3200/");
  await page.getByRole("link", { name: "Analytics", exact: true }).click();

  for (const source of ["Site", "Aluno"]) {
    const student = source === "Aluno";
    if (student) await page.getByRole("button", { name: source, exact: true }).click();
    await expect(page.getByRole("heading", { name: student ? "Aulas mais visitadas" : "Origens de acesso" })).toBeVisible();
    const items = [...pages, ...(student ? lessons : origins), ...offers, ...(student ? students : [])];
    const labels = page.locator("main span[title]");
    await expect(labels).toHaveText(items.map(item => item.label));
    for (const width of [320, 375, 390, 414, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      const rows = await labels.evaluateAll(nodes => nodes.map(label => {
        const value = label.nextElementSibling!;
        const left = label.getBoundingClientRect();
        const right = value.getBoundingClientRect();
        return {
          total: value.textContent,
          fits: left.left >= 0 && left.right <= right.left && right.right <= innerWidth &&
            label.scrollWidth <= label.clientWidth && value.scrollWidth <= value.clientWidth &&
            right.height <= parseFloat(getComputedStyle(value).lineHeight) + 1,
        };
      }));
      expect.soft(rows, source + " " + width).toEqual(items.map(item => ({
        total: item.total.toLocaleString("pt-BR"), fits: true,
      })));
      expect.soft(await page.locator("main").evaluate(el => el.scrollWidth <= el.clientWidth &&
        document.documentElement.scrollWidth <= innerWidth), source + " " + width).toBe(true);
    }
  }
});

test.describe("Vigência das turmas no dashboard", () => {
  test.use({ timezoneId: "America/Bahia", viewport: { width: 1440, height: 900 } });

  test("mantém as datas civis e converte apenas horários de eventos", async ({ page }) => {
    await page.clock.setFixedTime(new Date("2024-01-02T01:30:00Z"));
    const turma = {
      student_class_id: 9, course_name: "Francês Iniciante", teacher_name: "Docente",
      start_date: "2027-01-11", finish_date: "2028-02-13", time: "09:00", students_count: 3,
    };
    await page.route("**/dashboard/student-classes/summary/", route => route.fulfill({ json: {
      students_by_active_class: [
        turma,
        { ...turma, student_class_id: 1, course_name: "Inglês Iniciante", start_date: "2027-01-12" },
      ],
      next_class: {
        scheduled_datetime: "2027-01-12T01:30:00Z",
        lesson: { name: "Revisão", lesson_type: "live" },
        student_class: turma,
      },
    } }));
    await page.route("**/dashboard/student-classes/?*", route =>
      route.fulfill({ json: { results: [], count: 0, next: null } }));

    await page.goto("/login");
    await login(page, password);
    await expect(page).toHaveURL("http://127.0.0.1:3200/");
    await expect(page.getByText("Atualizado em 1 de jan. de 2024")).toBeVisible();
    const list = page.getByRole("region", { name: "Turmas ativas" });
    await expect(list.getByRole("row", { name: /Francês Iniciante/ })).toContainText(
      "11 de jan. de 2027 - 13 de fev. de 2028",
    );
    await expect(list.getByRole("row", { name: /Inglês Iniciante/ })).toContainText(
      "12 de jan. de 2027 - 13 de fev. de 2028",
    );
    await expect(page.getByText(/11 de jan\. de 2027.*22:30/)).toBeVisible();
  });
});
