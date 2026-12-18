import { readFileSync, readdirSync, lstatSync } from "node:fs";
import { join } from "node:path";

const root = process.argv[2];
const allowed = /^(?:LICENSE|\.github\/workflows\/privacy\.yml|\.env\.example|\.gitignore|\.vercelignore|\.githooks\/pre-commit|[A-Z]+\.md|next\.config\.mjs|(?:package|tsconfig|vercel)\.json|pnpm-(?:lock|workspace)\.yaml|requirements\.txt|app\/(?:apple-icon\.png|favicon\.ico|icon\.svg)|(?:app|lib|scripts|docs|tests|supabase)\/[\w./-]+\.(?:tsx?|css|md|mjs|py|sql))$/;
for (const name of readdirSync(root, { recursive: true })) {
  const path = join(root, name);
  const info = lstatSync(path);
  if (info.isDirectory()) continue;
  if (!info.isFile() || !allowed.test(name) || /(^|\/)(private|secrets|backups|exports)\//i.test(name))
    throw Error("İzin verilmeyen dosya türü veya konum");
  if (/\.(png|ico)$/.test(name)) continue;
  const body = readFileSync(path, "utf8");
  if (name === ".env.example" && body.split("\n").some(line => line && !/^[A-Z_0-9]+=$/.test(line)))
    throw Error("Örnek ortam değişkenleri boş olmalı");
  if (/\bTR\d{24}\b|https?:\/\/[a-z]{20}\.supabase\.co|\/Users\/[\w.-]+\/|\b[\w.+-]+@(?!example\.test\b)[\w.-]+\.[a-z]{2,}\b/i.test(body))
    throw Error("Olası kişisel bilgi bulundu");
}
