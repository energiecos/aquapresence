import { trainingsSchema } from "@aquapresence/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../../lib/api";

/** The shared library is online only: what a session needs is copied onto it. */
export const useTrainings = () =>
  useQuery({
    queryKey: ["trainings"],
    queryFn: ({ signal }) => api("/api/trainings", { schema: trainingsSchema, signal }),
    networkMode: "always",
    retry: false,
  });

export function useTrainingWrite(method: "POST" | "PATCH" | "DELETE") {
  const qc = useQueryClient();
  return useMutation({
    networkMode: "always",
    mutationFn: ({ id, body }: { id?: string; body?: object }) =>
      api("/api/trainings" + (id ? "/" + id : ""), { method, body: body ?? {} }),
    onSettled: () => qc.invalidateQueries({ queryKey: ["trainings"] }),
  });
}
