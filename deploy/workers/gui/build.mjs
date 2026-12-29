import { build } from "esbuild";
import tailwind from "@tailwindcss/postcss";
import postcss from "postcss";
import { readFileSync as read, writeFileSync } from "node:fs";
import { resolve } from "node:path";
process.chdir(new URL(".", import.meta.url).pathname);
const src = resolve("../../../src"),
  dashboard = src + "/app/(authenticated)/(dashboard)/[publicId]";
const layout = read(dashboard + "/layout.tsx", "utf8");
const shell = layout.match(
  /<div className="flex min-h-screen[\s\S]*?<\/div>\s*(?=<ModalProvider)/,
)?.[0];
if (!shell) throw Error("Dashboard layout changed, review server adapter");
const ui = await build({
  absWorkingDir: process.cwd(),
  entryPoints: ["app.jsx"],
  jsx: "automatic",
  minify: true,
  bundle: true,
  write: false,
  alias: {
    "@/trpc/react": resolve("bridge.jsx"),
    "next/link": resolve("link.jsx"),
    "next/navigation": resolve("platform.jsx"),
    "next-auth/react": resolve("platform.jsx"),
    "@/components/modals": resolve("platform.jsx"),
    "@": src,
    "@pages": dashboard,
    react: resolve("node_modules/react"),
    "react-dom": resolve("node_modules/react-dom"),
  },
  plugins: [
    {
      name: "dashboard-layout",
      setup(b) {
        b.onResolve({ filter: /^\.\/company-switcher$/ }, (args) => args.importer.includes("/dashboard/sidebar/") ? ({path:resolve("company-switcher.jsx")}):null);
        b.onResolve({ filter: /^dashboard-layout$/ }, () => ({
          path: "layout",
          namespace: "dashboard",
        }));
        b.onLoad({ filter: /.*/, namespace: "dashboard" }, () => ({
          resolveDir: src,
          loader: "jsx",
          contents: `
 import { SideBar } from "@/components/dashboard/sidebar";
 import { NavBar } from "@/components/dashboard/navbar";
 export function Dashboard({companies,publicId,children}){return (${shell})}`,
        }));
      },
    },
  ],
  nodePaths: [resolve("node_modules")],
  define: { "process.env.NODE_ENV": '"production"' },
});
const input = read(src + "/styles/globals.css", "utf8")
  .replace(
    '@import "tailwindcss";',
    '@import "tailwindcss" source(none);\n@source "./*.jsx";',
  )
  .replace("../../tailwind.config.ts", "../../../tailwind.config.ts");
const result = await postcss([tailwind({ optimize: true })]).process(input, {
  from: resolve("dashboard.css"),
});
const font = read(src + "/styles/fonts/Satoshi-Variable.woff2").toString(
  "base64",
);
const css =
  result.css +
  read(src + "/styles/hint.css", "utf8") +
  `
@font-face{font-family:Satoshi;font-weight:300 900;font-display:swap;src:url(data:font/woff2;base64,${font}) format("woff2")}
:root{--font-satoshi:Satoshi,system-ui,sans-serif;--font-roboto-mono:monospace}
#app .flex-grow, #app label{min-width:0}
#app :is(input,select){max-width:100%}
#app .fixed.gap-y-4{max-height:100dvh;overflow-y:auto}
button:not(:disabled){cursor:pointer}
`;
const avatar = read("../../../public/placeholders/user.svg", "utf8");
writeFileSync(
  "../build/ui.js",
  Object.entries({ client: ui.outputFiles[0].text, style: css, avatar })
    .map(([k, v]) => "export const " + k + "=" + JSON.stringify(v))
    .join(";\n"),
);
