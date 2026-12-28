import { createRoot } from "react-dom/client";
import { QueryClientProvider, useQuery } from "@tanstack/react-query";
import { cache, request } from "./bridge.jsx";
import { FinanceWorkspace } from "@finance";
function Workspace() {
	const { data, error } = useQuery({
		queryKey: ["company"],
		queryFn: () => request("company"),
	});
	if (error)
		return (
			<p role="alert">Unable to load workspace. Sign in again and refresh.</p>
		);
	if (!data) return <p>Loading workspace…</p>;
	const path = location.pathname;
	return (
		<>
			<nav className="flex flex-wrap gap-5 border-b pb-5 mb-6">
				<a className="font-semibold" href="/">
					TWN Group / CapTable
				</a>
				<a href="/">Overview</a>
				<a href="/company/fundraise/planning">Funding & valuation</a>
			</nav>
			{!data.live && (
				<p role="status" className="rounded-lg bg-amber-50 p-4 mb-6">
					Preview only. Company data has not been migrated. You can model
					assumptions here. Saving is disabled.
				</p>
			)}
			{path === "/company/records" ? (
				<Records />
			) : path === "/company/captable" ? (
				<Ownership />
			) : (
				<FinanceWorkspace
					companyName={data.name}
					currency={data.currency}
					publicId="company"
					title={
						path.endsWith("/planning")
							? "Funding & valuation"
							: "Business overview"
					}
				/>
			)}
		</>
	);
}
function Ownership() {
	const { data, error } = useQuery({
		queryKey: ["ownership"],
		queryFn: () => request("ownership"),
	});
	if (error) return <p role="alert">Could not load ownership.</p>;
	if (!data?.snapshot)
		return <p>No verified share snapshot has been imported.</p>;
	return (
		<section>
			<h1 className="text-xl font-semibold">
				Active shares · {data.snapshot.activeShares}
			</h1>
			<table className="w-full text-left">
				<thead>
					<tr>
						<th>Stakeholder ID</th>
						<th>Share class ID</th>
						<th>Shares</th>
					</tr>
				</thead>
				<tbody>
					{data.snapshot.holdings.map((row, i) => (
						<tr key={i}>
							<td>{row.stakeholderId}</td>
							<td>{row.shareClassId}</td>
							<td>{row.quantity}</td>
						</tr>
					))}
				</tbody>
			</table>
		</section>
	);
}
createRoot(document.getElementById("app")).render(
	<QueryClientProvider client={cache}>
		<main className="mx-auto max-w-6xl px-5 py-8">
			<Workspace />
		</main>
	</QueryClientProvider>,
);
function Records() {
	const { data, error } = useQuery({
		queryKey: ["records"],
		queryFn: () => request("records"),
	});
	return (
		<section>
			<h1 className="text-xl font-semibold">Company records</h1>
			{error ? (
				<p role="alert">Unable to load company records.</p>
			) : !data?.records ? (
				<p>Company records remain on the original CapTable server.</p>
			) : (
				<>
					<p>Imported snapshot · {data.records.length} records</p>
					{data.records.map(({ kind, title, detail }, i) => (
						<div className="border-b py-3" key={i}>
							<p>{kind}</p>
							<strong>{title}</strong>
							<p>{detail}</p>
						</div>
					))}
				</>
			)}
		</section>
	);
}
