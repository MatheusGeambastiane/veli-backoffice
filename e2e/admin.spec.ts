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

test("caixa usa o líquido da API e sinaliza tarifas desconhecidas", async ({ page }) => {
  await page.goto("/login");
  await login(page, password);
  await expect(page).toHaveURL("http://127.0.0.1:3200/");
  let settlement: Record<string, unknown> = {
    caixa: 173, total_fees_amount: 7, total_expenses_with_fees: 27,
    fees_by_gateway: { stripe: 5, abacatepay: 2 },
  };
  await page.route("**/dashboard/billing/summary/**", route => route.fulfill({
    json: {
      totals: { total_billed_amount: 200, total_expenses_amount: 20, ...settlement },
      billed_amount_by_offer: [], asaas_status: [],
    },
  }));
  await page.goto("/billing");
  await expect(page.getByText("R$ 173,00", { exact: true })).toBeVisible();
  const expenses = page.getByText("Despesa", { exact: true }).locator("../../..");
  for (const label of ["R$ 27,00", "Contas e pagamentos: R$ 20,00", "Taxas Stripe: R$ 5,00",
    "Taxas AbacatePay: R$ 2,00", "Taxas de processamento: R$ 7,00", "Tarifas avulsas do extrato não incluídas."]) {
    await expect(expenses.getByText(label, { exact: true })).toBeVisible();
  }
  await expect(page.getByText("R$ 200,00", { exact: true }).first()).toBeVisible();
  settlement = {
    caixa: null, pending_reconciliation_count: 1, currency_excluded_count: 1,
    fees_by_gateway: { stripe: null, abacatepay: 0 },
  };
  await page.reload();
  await expect(page.getByText("Cobranças a conciliar: 1")).toBeVisible();
  await expect(expenses.getByText("Taxas Stripe: A conciliar")).toBeVisible();
  await expect(expenses.getByText("Taxas AbacatePay: R$ 0,00")).toBeVisible();
  await expect(page.getByText(/Fora da receita em reais: 1/)).toBeVisible();
  await expect(page.getByText("A conciliar", { exact: true })).toHaveCount(2);
  settlement = {
    caixa: 173, total_fees_amount: 7, total_expenses_with_fees: 27,
    statement_fees: { stripe: 2.67, abacatepay: 0 }, total_statement_fees: 2.67,
    cash_after_statement_fees: 170.33, expenses_after_statement_fees: 29.67,
    total_net_amount: 193, statement_matched_count: 2,
  };
  const request = page.waitForRequest(req => req.url().includes("/billing/summary/"));
  await page.reload();
  expect(new URL((await request).url()).searchParams.get("include_statement_fees")).toBe("true");
  await expect(page.getByText("R$ 170,33", { exact: true })).toBeVisible();
  await expect(page.getByText("Líquida de processamento: R$ 193,00")).toBeVisible();
  await expect(page.getByText(/Conferidas no extrato: 2/)).toBeVisible();
  await expect(expenses.getByText("R$ 29,67", { exact: true })).toBeVisible();
  await expect(expenses.getByText("Avulsas Stripe: R$ 2,67")).toBeVisible();
  await expect(expenses.getByText("Avulsas AbacatePay: R$ 0,00")).toBeVisible();
  settlement = {
    caixa: 173, total_expenses_with_fees: 27,
    statement_fees: { stripe: 2.67, abacatepay: null }, total_statement_fees: null,
    cash_after_statement_fees: null, expenses_after_statement_fees: null,
  };
  await page.reload();
  await expect(expenses.getByText("Avulsas AbacatePay: A conciliar")).toBeVisible();
  await expect(page.getByText("A conciliar", { exact: true })).toHaveCount(2);
  await expect(page.getByText("R$ 173,00", { exact: true })).toHaveCount(0);
  settlement = {};
  await page.reload();
  await expect(page.getByText("A conciliar", { exact: true })).toHaveCount(2);
  await expect(page.getByText("R$ 180,00", { exact: true })).toHaveCount(0);
});

test("Stripe separa saldo zero, pendente e indisponível", async ({ page }) => {
  await page.goto("/login");
  await login(page, password);
  await expect(page).toHaveURL("http://127.0.0.1:3200/");
  await page.route("**/dashboard/billing/summary/**", route => route.fulfill({
    json: { totals: { caixa: 173 }, billed_amount_by_offer: [], asaas_status: [] },
  }));
  let failed = false;
  await page.route("**/dashboard/billing/gateway-metrics/**", route => route.fulfill({
    json: {
      gateway: "stripe",
      balance: failed ? { source: "unavailable", amounts: [] } : {
        source: "gateway", livemode: false,
        amounts: [{ currency: "BRL", amount: "0.00" }],
        pending_amounts: [{ currency: "BRL", amount: "25.00" }],
      },
      revenue: { source: "gateway", amounts: [] },
    },
  }));
  async function selectStripe() {
    await page.goto("/billing");
    await page.getByRole("button", { name: /Sincronizar com gateway/ }).click();
    await page.getByRole("checkbox", { name: "Stripe" }).click();
  }
  await selectStripe();
  const balance = page.getByText("Stripe (teste)", { exact: true }).locator("..");
  await expect(balance).toContainText("R$ 0,00");
  await expect(balance).toContainText("A liberar: R$ 25,00");
  await expect(page.getByText("R$ 173,00", { exact: true })).toBeVisible();
  failed = true;
  await selectStripe();
  await expect(page.locator("span").filter({ hasText: /^StripeIndisponível$/ }).first()).toBeVisible();
  await expect(page.getByText("A liberar: R$ 25,00")).toHaveCount(0);
});
