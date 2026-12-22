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

async function visitModule(page: Page, lessonsReady: Promise<void>) {
  await page.route("http://127.0.0.1:3201/dashboard/modules/7/**", async route => {
    const request = route.request();
    if (request.method() !== "GET" || request.headers().authorization !== `Bearer ${access}`) {
      return route.abort();
    }
    if (new URL(request.url()).pathname.endsWith("/lessons/")) {
      await lessonsReady;
      return route.fulfill({ json: [{ id: 11, name: "Aula inicial", order: 4, lesson_type: "live" }] });
    }
    return route.fulfill({ json: { id: 7, name: "Módulo teste", image: "/icons/icon-192.png" } });
  });
  await page.goto("/login");
  await login(page, password);
  await expect(page).toHaveURL("http://127.0.0.1:3200/");
  await page.goto("/courses/modules/7");
  const image = page.getByRole("img", { name: "Módulo teste" });
  await expect(image).toHaveAttribute("src", "/icons/icon-192.png");
  await expect.poll(() => image.evaluate(element => (element as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
}

async function openModule(page: Page, lessonsReady: Promise<void>) {
  await visitModule(page, lessonsReady);
  await page.getByRole("button", { name: "Adicionar aula" }).click();
  return page.getByRole("dialog", { name: "Adicionar aula" });
}

test("mantém a ordem editada quando a lista de aulas chega e recalcula ao reabrir", async ({ page }) => {
  let release!: () => void;
  const ready = new Promise<void>(resolve => { release = resolve; });
  const dialog = await openModule(page, ready);
  const order = dialog.getByRole("spinbutton");
  await order.fill("8");
  release();
  await expect(page.getByText("Aula inicial", { exact: true })).toBeVisible();
  await expect(order).toHaveValue("8");
  await dialog.getByRole("button", { name: "Fechar modal" }).click();
  await page.getByRole("button", { name: "Adicionar aula" }).click();
  await expect(order).toHaveValue("5");
});

test("mantém a prévia ativa e libera as URLs ao substituir e fechar", async ({ page }) => {
  const dialog = await openModule(page, Promise.resolve());
  await dialog.getByPlaceholder("Nome da aula").fill("Rascunho");
  await dialog.getByRole("button", { name: "Proxima" }).click();
  const input = dialog.locator('input[type="file"]').last();
  const video = dialog.locator("video");
  async function select(name: string) {
    const previous = await video.count() ? await video.getAttribute("src") : null;
    await input.setInputFiles({ name, mimeType: "video/mp4", buffer: Buffer.from(name) });
    await expect(video).toHaveAttribute("src", /^blob:/);
    if (previous) await expect(video).not.toHaveAttribute("src", previous);
    return (await video.getAttribute("src"))!;
  }
  const readable = (url: string) => page.evaluate(async value => {
    try {
      return await (await fetch(value)).text();
    } catch {
      return null;
    }
  }, url);
  const first = await select("um.mp4");
  await expect.poll(() => readable(first)).toBe("um.mp4");
  const second = await select("dois.mp4");
  await expect.poll(() => readable(first)).toBeNull();
  await expect.poll(() => readable(second)).toBe("dois.mp4");
  await dialog.getByRole("button", { name: "Fechar modal" }).click();
  await expect.poll(() => readable(second)).toBeNull();
});

test("cancelar edição da aula descarta o vídeo local e restaura o nome", async ({ page }) => {
  await page.route("http://127.0.0.1:3201/dashboard/lessons/11/**", route => {
    const request = route.request();
    if (request.method() !== "GET" || request.headers().authorization !== `Bearer ${access}`) {
      return route.abort();
    }
    if (request.url().endsWith("/caption/")) return route.fulfill({ json: null });
    return route.fulfill({
      json: { id: 11, module: 7, name: "Aula inicial", lesson_type: "live", order: 4, content: null },
    });
  });
  await visitModule(page, Promise.resolve());
  await page.getByRole("link", { name: /Aula inicial/ }).click();
  const edit = page.getByRole("button", { name: "Editar aula" });
  const name = page.getByLabel("Nome da aula");
  await edit.click();
  await name.fill("Rascunho");
  await page.getByRole("button", { name: /Abrir video/ }).click();
  await page.locator('input[type="file"]').setInputFiles({
    name: "previa.mp4", mimeType: "video/mp4", buffer: Buffer.from("video de teste"),
  });
  await expect(page.locator("video")).toHaveAttribute("src", /^blob:/);
  await expect(name).toHaveValue("Rascunho");
  await page.getByRole("button", { name: "Cancelar edicao" }).click();
  await expect(page.locator("video")).toHaveCount(0);
  await edit.click();
  await expect(name).toHaveValue("Aula inicial");
});
