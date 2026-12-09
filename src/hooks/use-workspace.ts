"use client";
import { useEffect, useSyncExternalStore } from "react";
import { usePathname } from "next/navigation";
import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ApiError, createApiClient } from "@/lib/api-client";
import type { Department, Workspace } from "@/types/sunroof";
import { useUi } from "./use-ui-store";

export const DEPARTMENTS: Department[] = ["design", "design-head", "measurement", "accounts", "factory", "sales-head", "sales-manager"];
export const workspaceKey = (department: string) => ["workspace", department] as const;

/** The department in the URL (/design, /accounts…). The server still decides what the user may see. */
export function useDepartment(): Department {
  const first = (usePathname() || "/").split("/")[1] as Department;
  return DEPARTMENTS.includes(first) ? first : "design";
}

async function fetchWorkspace(department: string, signal?: AbortSignal) {
  const { data } = await createApiClient().get<Workspace>("/api/sunroof/workspace", { params: { department }, signal });
  return data;
}

const noop = () => () => {};
/** False on the server and during the browser's first (hydrating) render, true afterwards. */
export function useHydrated() {
  return useSyncExternalStore(noop, () => true, () => false);
}

/**
 * Everything one department's screen needs, in one query (the backend sends it scoped to the user).
 * Refreshes every 10 s while the tab is visible and on focus, but never while a form has unsaved input.
 */
export function useWorkspace(department?: string, options: { background?: boolean } = {}) {
  const fromUrl = useDepartment();
  const dept = department ?? fromUrl;
  const editing = useUi((s) => s.editing > 0);
  const client = useQueryClient();
  const hydrated = useHydrated();
  const query = useQuery({
    queryKey: workspaceKey(dept),
    queryFn: async ({ signal }) => {
      const fresh = await fetchWorkspace(dept, signal);
      // A poll that started before a save may answer after it: never go back to an older revision.
      const cached = client.getQueryData<Workspace>(workspaceKey(dept));
      return cached && cached.revision > fresh.revision ? cached : fresh;
    },
    staleTime: 5000,
    // Laptop notifications keep one check running while the tab is hidden: every 30 s instead of 10.
    refetchInterval: editing ? false : () => (options.background && typeof document !== "undefined" && document.hidden ? 30000 : 10000),
    refetchIntervalInBackground: !!options.background,
    refetchOnWindowFocus: !editing,
    retry: (count, error) => !(error instanceof ApiError && [401, 403].includes(error.status)) && count < 2,
  });
  // The shell may already hold the workspace when a page first draws in the browser, while the server drew it loading.
  // Showing "loading" for that one first draw keeps both identical (no hydration mismatch); data appears right after.
  return hydrated ? query : ({ ...query, data: undefined, isPending: true, isSuccess: false, isError: false, status: "pending" } as unknown as typeof query);
}

/** Marks a form as having unsaved input while `dirty` is true, so background refresh does not disturb it. */
export function useEditing(dirty: boolean) {
  const begin = useUi((s) => s.beginEdit);
  const end = useUi((s) => s.endEdit);
  useEffect(() => {
    if (!dirty) return;
    begin();
    return end;
  }, [dirty, begin, end]);
}

function currentRevision(client: QueryClient, department: string) {
  return client.getQueryData<Workspace>(workspaceKey(department))?.revision;
}

export type SunroofRequest = { path: string; body?: Record<string, unknown>; method?: "post" };

/**
 * One write to /api/sunroof/<path>. Adds the cached revision, stores the workspace the server returns,
 * and on 409 refetches so the user sees the newer data; the caller's form keeps its values.
 * `optimistic` may update the cache immediately (rolled back on error) for low-risk actions like the bell.
 */
export function useSunroofMutation<V = void>(
  build: (vars: V) => SunroofRequest,
  options: {
    success?: string | ((vars: V) => string);
    optimistic?: (workspace: Workspace, vars: V) => Workspace;
    silentError?: boolean;
  } = {},
) {
  const department = useDepartment();
  const client = useQueryClient();
  const key = workspaceKey(department);
  return useMutation<Workspace, ApiError, V, { previous?: Workspace }>({
    mutationFn: async (vars) => {
      let revision = currentRevision(client, department);
      if (revision == null) revision = (await client.fetchQuery({ queryKey: key, queryFn: () => fetchWorkspace(department) })).revision;
      const { path, body } = build(vars);
      const { data } = await createApiClient().post<Workspace>(`/api/sunroof/${path}`, { ...body, revision }, { params: { department } });
      return data;
    },
    onMutate: async (vars) => {
      // Stop any poll in flight so it cannot overwrite the workspace this write returns.
      await client.cancelQueries({ queryKey: key });
      if (!options.optimistic) return {};
      const previous = client.getQueryData<Workspace>(key);
      if (previous) client.setQueryData(key, options.optimistic(previous, vars));
      return { previous };
    },
    onSuccess: (workspace, vars) => {
      client.setQueryData(key, workspace);
      const message = typeof options.success === "function" ? options.success(vars) : options.success;
      if (message) toast.success(message);
    },
    onError: (error, _vars, context) => {
      if (context?.previous) client.setQueryData(key, context.previous);
      if (error.conflict) void client.invalidateQueries({ queryKey: key });
      if (!options.silentError) toast.error(error.message);
    },
  });
}

/** Read-only GET against /api/sunroof/<path> (calendar, designer ranking). */
export function useSunroofQuery<T>(path: string | null, params?: Record<string, string | number>) {
  return useQuery({
    queryKey: ["sunroof", path, params],
    enabled: !!path,
    queryFn: async ({ signal }) => (await createApiClient().get<T>(`/api/sunroof/${path}`, { params, signal })).data,
    staleTime: 10000,
  });
}
