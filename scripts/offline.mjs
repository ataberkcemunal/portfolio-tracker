import { build } from "esbuild";
import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
const {
  outputFiles: [bundle],
} = await build({
  stdin: {
    contents:
      "import {createRoot} from 'react-dom/client'; import Desk from './app/Desk';createRoot(document.querySelector('#root')).render(<Desk/>)",
    resolveDir: process.cwd(),
    loader: "tsx",
  },
  jsx: "automatic",
  write: false,
  bundle: true,
  minify: true,
  define: { "process.env.NODE_ENV": '"production"' },
});
const js = bundle.text.replaceAll("</script", "<\\/script");
const hash = createHash("sha256").update(js).digest("base64");
writeFileSync(
  "Portfoyum.html",
  `<!DOCTYPE html><html lang="tr"><meta charset=utf-8><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none';script-src 'sha256-${hash}';style-src 'unsafe-inline';img-src data:;base-uri 'none';form-action 'none'"><link rel="icon" href="data:image/svg+xml;base64,${readFileSync("app/icon.svg").toString("base64")}"><title>Portföyüm</title><style>${readFileSync("app/style.css")}</style><div id="root"></div><script>${js}</script></html>`,
);
