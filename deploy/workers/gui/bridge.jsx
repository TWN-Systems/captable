import { QueryClient, useQuery, useMutation } from "@tanstack/react-query";
export const cache = new QueryClient({
  defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
});
export async function request(path, data) {
  const response = await fetch("/api/captable/v1/" + path, {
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
export const api = {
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
    finance: { overview: invalidate("plan"), scenarios: invalidate("catalog") },
  }),
};
