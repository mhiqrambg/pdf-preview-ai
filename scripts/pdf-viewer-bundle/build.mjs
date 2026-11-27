import { build } from "esbuild";
import { copyFile, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(fileURLToPath(import.meta.url));
const output = resolve(root, "../../pdf-preview-ai/PDFViewer");

await rm(output, { recursive: true, force: true });
await mkdir(output, { recursive: true });
await mkdir(resolve(output, "assets"), { recursive: true });

await build({
  entryPoints: { "pdf-viewer": resolve(root, "src/main.ts") },
  bundle: true,
  format: "esm",
  outdir: output,
  target: "safari18",
  loader: {
    ".woff": "dataurl",
    ".woff2": "dataurl",
    ".ttf": "dataurl",
    ".png": "dataurl",
  },
  sourcemap: false,
  minify: true,
  legalComments: "none",
});

await Promise.all([
  copyFile(resolve(root, "src/index.html"), resolve(output, "index.html")),
  copyFile(
    resolve(root, "node_modules/pdfjs-dist/build/pdf.worker.min.mjs"),
    resolve(output, "pdf.worker.min.mjs"),
  ),
  ...["empty-document"].map((name) => (
    copyFile(
      resolve(root, `src/assets/${name}.png`),
      resolve(output, `assets/${name}.png`),
    )
  )),
]);

// KaTeX ships woff2, woff and ttf copies of the same fonts. WebKit reads
// woff2, so keep that one and drop the other two copies from the CSS; they are
// most of the stylesheet's size.
const cssPath = resolve(output, "pdf-viewer.css");
const css = await readFile(cssPath, "utf8");
await writeFile(
  cssPath,
  css.replace(
    /,url\(data:font\/(?:woff|ttf);base64,[^)]*\)\s*format\("(?:woff|truetype)"\)/g,
    "",
  ),
);
