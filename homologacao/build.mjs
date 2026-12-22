import { cpSync, mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { dirname } from "node:path";

if (process.env.VERCEL && process.env.VERCEL_ENV !== "preview") {
  throw Error("Homologação exclusiva para Preview");
}
if (existsSync("build")) throw Error("Use um checkout limpo sem build/");

function copy(source, target = source) {
  mkdirSync(dirname("build/" + target), { recursive: true });
  cpSync(source, "build/" + target, { recursive: true });
}

// Export only the billing UI. No route handlers, production layouts, middleware or public assets.
copy("postcss.config.mjs");
copy("src/app/globals.css");
copy("src/shared/lib/utils.ts");
for (const name of ["button", "card", "input", "label"])
  copy("src/shared/components/ui/" + name + ".tsx");
for (const folder of ["api", "components", "queries", "types"])
  copy("src/features/billing/" + folder);
for (const page of ["BillingDashboardPage", "ReceivedPaymentsPage", "ReceivedPaymentDetailsPage"])
  copy("src/features/billing/pages/" + page + ".tsx");
for (const path of ["billing", "billing/received-payments", "billing/received-payments/[id]"])
  copy("src/app/(protected)/" + path + "/page.tsx", "src/app/" + path + "/page.tsx");
const detail = "build/src/app/billing/received-payments/[id]/page.tsx";
writeFileSync(
  detail,
  readFileSync(detail, "utf8") +
    '\nexport function generateStaticParams() { return [{ id: "1" }, { id: "2" }]; }\n',
);
copy("homologacao/layout.tsx.txt", "src/app/layout.tsx");
copy("homologacao/fixtures.ts", "src/shared/lib/http/http.ts");
writeFileSync(
  "build/src/session.ts",
  'export const useSession = () => ({ status: "authenticated" });',
);
writeFileSync("build/src/app/page.tsx", 'export { default } from "./billing/page";');
const config = JSON.parse(readFileSync("tsconfig.json", "utf8"));
config.compilerOptions.paths["next-auth/react"] = ["./src/session.ts"];
writeFileSync("build/tsconfig.json", JSON.stringify(config));
writeFileSync("build/next.config.mjs", 'export default { output: "export" };');
execFileSync(process.execPath, ["node_modules/next/dist/bin/next", "build", "build", "--webpack"], {
  stdio: "inherit",
  env: { PATH: process.env.PATH, NEXT_TELEMETRY_DISABLED: "1" },
});
