import { expect, test, type Page } from "@playwright/test";
import { createServer } from "node:http";

const email = "admin@example.test";
const password = "test-only-123";
const payload = Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 3600 })).toString("base64url");
const access = `mock.${payload}.mock`;

// NextAuth calls this endpoint server-side. Keep the real session and CSRF flow.
const api = createServer(async (req, res) => {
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
    ? { access, refresh: "mock", role: "admin", full_name: "Admin Teste" }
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

test.describe("Datas das turmas em Salvador", () => {
  test.use({ timezoneId: "America/Bahia" });

  test("mantém o período civil no resumo e nos detalhes", async ({ page }) => {
    const group = {
      student_class_id: 9, course_name: "Francês A1", teacher_name: "Prof. Teste",
      start_date: "2027-01-11", finish_date: "2028-02-13", time: "09:00:00", students_count: 0,
    };
    await page.route("**/dashboard/student-classes/summary/", route => route.fulfill({
      json: { students_by_active_class: [
        group,
        { ...group, student_class_id: 1, course_name: "Inglês A1", start_date: "2027-01-12" },
      ] },
    }));
    await page.route("**/dashboard/student-classes/?*", route => route.fulfill({
      json: { count: 0, results: [], next: null },
    }));
    await page.route("**/dashboard/student-classes/9/", route => route.fulfill({
      json: {
        ...group, id: 9, course: 1, days_of_week: ["Monday"], is_active: true,
        start_date: "11/01/2027", finish_date: "13/02/2028",
      },
    }));
    await page.goto("/login");
    await login(page, password);
    const summary = page.getByRole("region", { name: "Turmas ativas" });
    await expect(summary.getByRole("row", { name: /Francês/ })).toContainText(/11 de jan.*2027 - 13 de fev.*2028/);
    await expect(summary.getByRole("row", { name: /Inglês/ })).toContainText(/12 de jan.*2027/);
    await page.goto("/classes/9");
    await expect(page.getByText("11/01/2027", { exact: true })).toBeVisible();
    await expect(page.getByText("13/02/2028", { exact: true })).toBeVisible();
  });
});
