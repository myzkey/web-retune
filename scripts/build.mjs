import { build } from "esbuild";
import { cp, mkdir, rm, writeFile } from "node:fs/promises";
await rm("dist", { recursive: true, force: true });
await mkdir("dist", { recursive: true });
await cp("public", "dist", {
  recursive: true,
  filter: (source) => !/demo\.(html|js)$/.test(source),
});
await build({
  entryPoints: [
    "src/background.ts",
    "src/content.ts",
    "src/popup.ts",
    "src/options.ts",
  ],
  outdir: "dist",
  bundle: true,
  format: "iife",
  target: "chrome120",
  minify: true,
  legalComments: "eof",
});
await writeFile(
  "dist/manifest.json",
  JSON.stringify(
    {
      manifest_version: 3,
      name: "__MSG_extensionName__",
      version: "0.1.0",
      description: "__MSG_extensionDescription__",
      default_locale: "en",
      minimum_chrome_version: "120",
      permissions: ["activeTab", "scripting", "storage"],
      optional_host_permissions: ["https://*/*", "http://*/*"],
      action: {
        default_popup: "popup.html",
        default_title: "__MSG_extensionName__",
      },
      background: { service_worker: "background.js" },
      options_ui: { page: "options.html", open_in_tab: true },
      icons: { 16: "icon16.png", 48: "icon48.png", 128: "icon128.png" },
      content_security_policy: {
        extension_pages: "script-src 'self'; object-src 'self'",
      },
    },
    null,
    2,
  ),
);
console.log("Built dist/ (Manifest V3)");
