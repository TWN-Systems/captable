import { DurableObject } from "cloudflare:workers";
import { createRemoteJWKSet, jwtVerify } from "jose";
import { initSync, evaluate } from "./build/captable_edge.js";
import wasm from "./build/captable_edge_bg.wasm";
initSync({ module: wasm });

const valid = (id) =>
	typeof id === "string" && /^[A-Za-z0-9_-]{1,100}$/.test(id);
const keys = new Map();
async function principal(req, env) {
	const issuer = env.ACCESS_ISSUER;
	if (
		!/^https:\/\/[a-z0-9-]+\.cloudflareaccess\.com$/.test(issuer) ||
		!env.ACCESS_AUD ||
		!env.CAPTABLE_ADMINS ||
		!valid(env.COMPANY_ID) ||
		new URL(req.url).origin !== "https://" + env.CAPTABLE_HOST
	)
		return;
	const assertion = req.headers.get("cf-access-jwt-assertion");
	if (!assertion) return;
	if (!keys.has(issuer))
		keys.set(
			issuer,
			createRemoteJWKSet(new URL(issuer + "/cdn-cgi/access/certs")),
		);
	const { payload } = await jwtVerify(assertion, keys.get(issuer), {
		issuer,
		audience: env.ACCESS_AUD,
		algorithms: ["RS256"],
		requiredClaims: ["email", "sub", "iat", "exp"],
	});
	const admins = env.CAPTABLE_ADMINS.toLowerCase()
		.split(",")
		.map((s) => s.trim())
		.filter(Boolean);
	if (
		typeof payload.email === "string" &&
		admins.includes(payload.email.toLowerCase()) &&
		valid(payload.sub)
	)
		return payload.sub;
}

function reply(data, status = 200) {
	return Response.json(data, {
		status,
		headers: { "Cache-Control": "private, no-store" },
	});
}
const fail = (status, error) => reply({ error }, status);
const empty = () => ({
	document: null,
	model: null,
	history: [],
	scenarios: [],
	comparison_compatible: true,
});

function summary(id, { revision, plan }, model) {
	const { label, currency, tax_basis, start_month, reference } = plan;
	const {
		equity_value,
		post_money,
		closing_cash,
		first_shortfall,
		first_shortfall_with_raise,
		new_investor_percent,
	} = model;
	const { month: end_month, closing_cash_with_raise } =
		model.projections.at(-1);
	return {
		id,
		revision,
		label,
		currency,
		tax_basis,
		start_month,
		reference,
		equity_value,
		post_money,
		closing_cash,
		first_shortfall,
		first_shortfall_with_raise,
		new_investor_percent,
		end_month,
		closing_cash_with_raise,
	};
}

export class CompanyBook extends DurableObject {
	constructor(ctx, env) {
		super(ctx, env);
		ctx.storage.sql.exec(`CREATE TABLE IF NOT EXISTS revisions(
      scenario TEXT NOT NULL, version INTEGER NOT NULL, document TEXT NOT NULL, summary TEXT NOT NULL,
      PRIMARY KEY(scenario, version))`);
	}

	list() {
		const scenarios = this.ctx.storage.sql
			.exec(`SELECT r.summary FROM revisions r JOIN
      (SELECT scenario, max(version) AS version FROM revisions GROUP BY scenario)
      USING (scenario, version) ORDER BY scenario`)
			.toArray()
			.map((row) => JSON.parse(row.summary));
		const comparison_compatible = scenarios.every(
			(s) =>
				s.tax_basis !== "not_recorded" &&
				["currency", "tax_basis", "start_month", "end_month"].every(
					(k) => s[k] === scenarios[0][k],
				),
		);
		return { ...empty(), scenarios, comparison_compatible };
	}

	scenario(id, change) {
		const store = this.ctx.storage;
		return store.transactionSync(() => {
			const latest = store.sql
				.exec(
					"SELECT version,document FROM revisions WHERE scenario=? ORDER BY version DESC LIMIT 1",
					id,
				)
				.toArray()[0];
			let document, model;
			if (change) {
				const { expected, actor, forecast } = change;
				if (expected !== (latest?.version ?? 0))
					return { error: "Revision conflict", status: 409 };
				if (
					!latest &&
					store.sql
						.exec("SELECT COUNT(DISTINCT scenario) AS n FROM revisions")
						.one().n >= 32
				)
					return { error: "Scenario limit reached", status: 422 };
				document = {
					revision: expected + 1,
					actor_id: actor,
					saved_at: String(Math.floor(Date.now() / 1000)),
					plan: forecast.plan,
				};
				model = forecast.model;
				store.sql.exec(
					"INSERT INTO revisions VALUES(?,?,?,?)",
					id,
					document.revision,
					JSON.stringify(document),
					JSON.stringify(summary(id, document, model)),
				);
			} else {
				if (!latest) return empty();
				document = JSON.parse(latest.document);
				model = JSON.parse(
					evaluate(
						this.env.COMPANY_ID,
						"forecast",
						JSON.stringify(document.plan),
					),
				).model;
				if (!model || document.revision !== latest.version)
					throw Error("Invalid stored revision");
			}
			const history = store.sql
				.exec(
					"SELECT summary,document ->> '$.saved_at' AS saved_at FROM revisions WHERE scenario=? ORDER BY version DESC LIMIT 20",
					id,
				)
				.toArray()
				.map(({ summary, saved_at }) => {
					const { revision, label, equity_value, currency, reference } =
						JSON.parse(summary);
					return {
						revision,
						label,
						equity_value,
						currency,
						reference,
						saved_at,
					};
				});
			return { ...empty(), document, model, history };
		});
	}
}

async function body(req) {
	const reader = req.body?.getReader();
	if (!reader) throw fail(400, "Missing input");
	const decoder = new TextDecoder("utf-8", { fatal: true });
	let size = 0,
		raw = "";
	for (;;) {
		const { done, value } = await reader.read();
		if (done) return JSON.parse(raw + decoder.decode());
		if ((size += value.byteLength) > 131072) {
			await reader.cancel();
			throw fail(413, "Input too large");
		}
		raw += decoder.decode(value, { stream: true });
	}
}

async function handle(req, env) {
	const actor = await principal(req, env).catch(() => null);
	if (!actor) return fail(403, "Forbidden");
	const url = new URL(req.url);
	const book = () =>
		env.BOOKS.getByName("captable:v1:" + env.COMPANY_ID, {
			locationHint: "oc",
		});
	const root = "/api/captable/v1";
	const match = url.pathname.match(
		/^\/api\/captable\/v1\/scenarios\/([A-Za-z0-9_-]{1,100})$/,
	);
	if (req.method === "GET") {
		if (url.pathname === root + "/scenarios") return reply(await book().list());
		if (match) return reply(await book().scenario(match[1], null));
		return fail(404, "Unknown route");
	}
	if (req.method !== "POST") return fail(405, "Method not allowed");
	if (
		req.headers.get("origin") !== url.origin ||
		req.headers.get("content-type")?.split(";")[0] !== "application/json"
	)
		return fail(403, "Forbidden");
	const ownership = url.pathname === root + "/ownership/preview";
	if (!match && !ownership && url.pathname !== root + "/preview")
		return fail(404, "Unknown route");
	let input;
	try {
		input = await body(req);
	} catch (e) {
		return e instanceof Response ? e : fail(400, "Invalid JSON");
	}
	const fields = ownership
		? ["shares"]
		: match
			? ["plan", "expectedRevision"]
			: ["plan"];
	if (
		!input ||
		typeof input !== "object" ||
		Object.keys(input).length !== fields.length ||
		!fields.every((k) => Object.hasOwn(input, k))
	)
		return fail(400, "Invalid request fields");
	const result = JSON.parse(
		evaluate(
			env.COMPANY_ID,
			ownership ? "ownership" : "forecast",
			JSON.stringify(ownership ? input.shares : input.plan),
		),
	);
	if (result.error) return fail(422, result.error);
	if (ownership) return reply(result);
	if (!match) return reply({ ...empty(), model: result.model });
	const expected = input.expectedRevision;
	if (
		!Number.isSafeInteger(expected) ||
		expected < 0 ||
		expected >= Number.MAX_SAFE_INTEGER
	)
		return fail(400, "Invalid revision");
	const saved = await book().scenario(match[1], {
		expected,
		actor,
		forecast: result,
	});
	return saved.error ? fail(saved.status, saved.error) : reply(saved);
}
export default {
	async fetch(req, env) {
		try {
			return await handle(req, env);
		} catch {
			return fail(503, "CapTable unavailable");
		}
	},
};
