import { chromium, expect } from "@playwright/test";
const origin = new URL(process.argv[2] || "http://127.0.0.1:3125").origin;
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM });
try {
  for (const width of [1440, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    const failures = [];
    page.on("pageerror", (error) => failures.push(error.message));
    await page.route("**/*", (route) => {
      const req = route.request();
      const url = new URL(req.url());
      if (
        url.origin !== origin ||
        !["GET", "HEAD"].includes(req.method()) ||
        /^\/(dashboard|api)\//.test(url.pathname)
      ) {
        failures.push(req.method() + " " + url.origin + url.pathname);
        return route.abort();
      }
      return route.continue();
    });
    await page.goto(origin + "/billing");
    await expect(page.getByText(/Ambiente de homologação/)).toBeVisible();
    await expect(page.getByText("R$ 190,33", { exact: true })).toBeVisible();
    await expect(page.getByText("Avulsas Stripe: R$ 2,67")).toBeVisible();
    const scenario = page.getByLabel("Cenário");
    await scenario.selectOption("pending");
    await expect(page.getByText("Cobranças a conciliar: 1")).toBeVisible();
    await scenario.selectOption("empty");
    await expect(page.getByText("Nenhum pagamento recebido")).toBeVisible();
    await scenario.selectOption("normal");
    await page.locator('a[href="/billing/received-payments/1"]').first().click({ timeout: 5000 });
    await expect(page.getByText("Aluno Teste 1").first()).toBeVisible();
    await page.reload();
    await expect(page.getByText("Aluno Teste 1").first()).toBeVisible();
    await page.goto(origin + "/billing/received-payments");
    await expect(page.getByText("Aluno Teste 2").first()).toBeVisible();
    expect(failures).toEqual([]);
    console.log(width, "OK");
    await page.close();
  }
} finally {
  await browser.close();
}
