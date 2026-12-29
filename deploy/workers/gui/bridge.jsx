import { toCsv } from "@/lib/business-records/rules";
import { QueryClient, useQuery, useMutation } from "@tanstack/react-query";
export const cache = new QueryClient({
  defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
});
export async function request(path, data) {
  const current=location.pathname.match(/^\/company\/([0-9a-f-]{36})(?:\/|$)/)?.[1];
  const prefix=current&&path!=="companies"?"company/"+current+"/":"";
  const response = await fetch("/api/captable/v1/" + prefix + path, {
    redirect: "error",
    cache: "no-store",
    ...(data
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(data),
        }
      : {}),
  });
  const value = await response.json();
  if (!response.ok) throw Error(value.error || "Unable to load company");
  return value;
}
const overview = {
  useQuery: ({ scenarioId }, opts) =>
    useQuery({
      ...opts,
      queryKey: ["plan", scenarioId],
      queryFn: async () => ({
        available: true,
        data: await request("scenarios/" + encodeURIComponent(scenarioId)),
      }),
    }),
};
const scenarios = {
  useQuery: (_, opts) =>
    useQuery({
      ...opts,
      queryKey: ["catalog"],
      queryFn: async () => ({
        available: true,
        data: await request("scenarios"),
      }),
    }),
};
const mutation = (fn) => ({
  useMutation: () => useMutation({ mutationFn: fn }),
});
const invalidate = (key) => ({
  invalidate: () => cache.invalidateQueries({ queryKey: [key] }),
});
async function download({ key }) {
  const data = await request("register");
  const fields =
    key === "officers"
      ? [
          "name",
          "role",
          "designation",
          "appointedAt",
          "resignedAt",
          "residenceCountry",
          "addressForService",
          "email",
          "consentStatus",
          "consentReference",
          "directorIdConfirmed",
          "appointingDirectorId",
          "proposedEndAt",
          "appointmentTerms",
        ]
      : ["type", "value", "status", "country"];
  return {
    filename: key + ".csv",
    csv: toCsv(
      fields,
      data[key].map((r) => fields.map((k) => r[k])),
    ),
  };
}
export const api = {
  records: {
    overview: {
      useQuery: () =>
        useQuery({
          queryKey: ["register"],
          queryFn: () => request("register"),
        }),
    },
    ...Object.fromEntries(
      [
        "addOfficer",
        "addIdentifier",
        "addObligation",
        "setObligationStatus",
        "ceaseOfficer",
        "updateOfficerEvidence",
      ].map((op) => [
        op,
        mutation((input) => request("register", { op, input })),
      ]),
    ),
  },
  company: {
    switchCompany: mutation(() => {
      throw Error("Separate company deployment required");
    }),
  },
  finance: {
    overview,
    scenarios,
    preview: mutation(({ plan }) => request("preview", { plan })),
    save: mutation(({ plan, expectedRevision, scenarioId }) =>
      request("scenarios/" + encodeURIComponent(scenarioId), {
        plan,
        expectedRevision,
      }),
    ),
  },
  useUtils: () => ({
    records: {
      overview: invalidate("register"),
      register: { fetch: download },
    },
    finance: { overview: invalidate("plan"), scenarios: invalidate("catalog") },
  }),
};
