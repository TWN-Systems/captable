import { build } from "esbuild";
import { compile } from "tailwindcss";
import { readFileSync as read, writeFileSync } from "node:fs";
import { resolve } from "node:path";
process.chdir(new URL(".", import.meta.url).pathname);
const component = resolve(
	"../../../src/components/dashboard/finance-workspace.tsx",
);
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
		"@/components/ui/button": resolve("button.jsx"),
		"@finance": component,
	},
	nodePaths: [resolve("node_modules")],
	define: { "process.env.NODE_ENV": '"production"' },
});
const candidates = [component, "app.jsx", "button.jsx"].flatMap((file) =>
	read(file, "utf8").split(/["'`\s]+/),
);
const css = (
	await compile(
		["theme", "preflight", "utilities"]
			.map((f) => read("node_modules/tailwindcss/" + f + ".css", "utf8"))
			.join("\n") +
			"\n@theme { --color-background:white; --color-muted-foreground:#475569; --color-muted:#f1f5f9; }\n*{border-color:#dbe1ea}body{color:#14243a}button:not(:disabled),summary{cursor:pointer}input,select,button{max-width:100%}label{min-width:0}",
	)
).build(candidates);
writeFileSync(
	"../build/ui.js",
	"export const client=" +
		JSON.stringify(ui.outputFiles[0].text) +
		";export const style=" +
		JSON.stringify(css),
);
