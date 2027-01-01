// Admin screens talk to the server directly (online only, no Dexie) through TanStack Query.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { syncNow } from "../../db/sync";
import { api } from "../../lib/api";

type Schema<T> = { parse(data: unknown): T };

/** `networkMode: "always"`: offline, the query fails with a message instead of waiting forever. */
export const useAdminQuery = <T>(
  key: readonly unknown[],
  path: string,
  schema: Schema<T>,
  enabled = true,
) =>
  useQuery({
    enabled,
    queryKey: ["admin", ...key],
    queryFn: ({ signal }) => api<T>(`/api/admin${path}`, { schema, signal }),
    networkMode: "always",
    retry: false,
  });

/**
 * One write; the route is given at `mutate({ path, body })`, under /api/admin unless it starts with /api/. After any admin write the admin screens
 * refetch and a sync pulls the new assignments (coach, lock, seasons) into Dexie.
 */
export function useAdminWrite<T = unknown>(
  method: "POST" | "PATCH" | "DELETE",
  schema?: Schema<T>,
) {
  const qc = useQueryClient();
  return useMutation({
    gcTime: 0, // A result can contain a temporary password. Drop it as soon as the observer is gone.
    mutationFn: ({ path, body }: { path: string; body?: unknown }) =>
      api<T>(path.startsWith("/api/") ? path : `/api/admin${path}`, {
        method,
        body: body ?? {},
        schema,
      }),
    networkMode: "always",
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["admin"] });
      void syncNow(true);
    },
  });
}
