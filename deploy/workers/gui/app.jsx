import Developer from "./developer.jsx";
import { Module, ReportPage, AuditPage, SettingsPage, NewCompany } from "./workspace.jsx";
import { RecordsPanel } from "@/components/records/records-actions";
import { createRoot } from "react-dom/client";
import { QueryClientProvider, useQuery } from "@tanstack/react-query";
import { cache, request } from "./bridge.jsx";
import { FinanceWorkspace } from "@/components/dashboard/finance-workspace";
import { Dashboard } from "dashboard-layout";
import { Identity, usePathname } from "./platform.jsx";
import { useState, useEffect } from "react";
import AuEsop from "./au-esop.jsx";
import CapTable from "@pages/captable/page";
import EmptyState from "@/components/common/empty-state";
const modules = {
  stakeholders:"stakeholders", "share-classes":"share-classes", "equity-plans":"equity-plans",
  "securities/shares":"shares", "securities/options":"options", "securities/transactions":"transactions",
  "fundraise/safes":"safes", "fundraise/convertible-notes":"convertible-notes", "fundraise/investments":"investments",
  "documents/data-rooms":"data-rooms", "documents/esign":"esign", updates:"updates", internal:"internal",
  "settings/notifications":"notifications", "settings/profile":"profile", new:"company-requests"
};
function Content({ data }) {
  const segments=usePathname().split("/").slice(2);
  const route = (/^[0-9a-f-]{36}$/.test(segments[0])?segments.slice(1):segments).join("/");
  if (route === "records") return data.live ? <RecordsPanel /> : <Records />;
  if (route === "captable") return <Ownership />;
  if (!route || route === "fundraise/planning")
    return <FinanceWorkspace companyName={data.name} currency={data.currency} publicId="company" title={route?"Funding & valuation":"Business overview"} />;
  if (route === "au-esop") return <AuEsop />;
  if (route === "new") return <NewCompany company={data}/>;
  if (route === "settings/developer") return <Developer company={data}/>;
  if (route === "reports") return <ReportPage company={data}/>;
  if (route === "audits") return <AuditPage/>;
  if (["settings/team","settings/company","settings/billing"].includes(route)) return <SettingsPage kind={route.split("/").pop()} company={data}/>;
  if (Object.hasOwn(modules,route)) return <Module key={route} kind={modules[route]} company={data}/>;
  const label = route.split("/").pop().replaceAll("-", " ");
  return <EmptyState title={label.charAt(0).toUpperCase()+label.slice(1)} subtitle="This module is not connected to the Worker yet." />;
}
function Notice() {
  const [show, set] = useState(false);
  useEffect(() => {
    const handle = () => set(true);
    window.addEventListener("captable:unavailable", handle);
    return () => window.removeEventListener("captable:unavailable", handle);
  }, []);
  return show ? (
    <p role="status" className="mb-3 rounded border p-3">
      This action is unavailable on the Worker.{" "}
      <button onClick={() => set(false)}>Dismiss</button>
    </p>
  ) : null;
}
function Workspace() {
  const { data, error } = useQuery({
    queryKey: ["company"],
    queryFn: () => request("company"),
  });
  const directory = useQuery({queryKey:["companies"],queryFn:()=>request("companies")});
  if (error)
    return (
      <p role="alert">Unable to load workspace. Sign in again and refresh.</p>
    );
  if (!data) return <p>Loading workspace…</p>;
  const workspaceId=usePathname().match(/^\/company\/([0-9a-f-]{36})(?:\/|$)/)?.[1];
  const publicId=workspaceId?"company/"+workspaceId:"company";
  const company = {
    publicId,
    name: data.name,
    country: data.country,
  };
  const listed=directory.data?[{company:{publicId:"company",name:directory.data.base.name,country:directory.data.base.country}},...directory.data.companies.map(c=>({company:{publicId:"company/"+c.id,name:c.name,country:c.country}}))]:[{company}];
  return (
    <Identity.Provider value={{ name: data.email, email: data.email }}>
      <Dashboard companies={listed} publicId={publicId}>
        <Notice />
        {!data.live && (
          <p role="status" className="mb-4">
            Preview only · Saving disabled
          </p>
        )}
        <Content data={data} />
      </Dashboard>
    </Identity.Provider>
  );
}
function Ownership() {
  const { data, error } = useQuery({
    queryKey: ["ownership"],
    queryFn: () => request("ownership"),
  });
  if (error) return <p role="alert">Could not load ownership.</p>;
  if (!data?.snapshot)
    return (
      <fieldset disabled>
        <CapTable />
      </fieldset>
    );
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
    <main>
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
        <p>No company records have been entered.</p>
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
