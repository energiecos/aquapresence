import { trialsSchema, uuidv7, type Swimmer, type TrialCommand } from "@aquapresence/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { syncNow } from "../../db/sync";
import { api } from "../../lib/api";
import { useAuth } from "../auth/AuthContext";

/** Online only: the swimmers themselves are on the device, their approvals are not. */
export function useTrials() {
  const { user } = useAuth();
  return useQuery({
    queryKey: ["trials", user?.id, user?.role],
    enabled: !!user,
    queryFn: ({ signal }) => api("/api/trials", { schema: trialsSchema, signal }),
    networkMode: "always",
    retry: false,
    refetchInterval: 60_000,
  });
}

/** After either write, the lists are read again and the swimmers of the device follow. */
function useTrialWrite<T, R>(mutationFn: (input: T) => Promise<R>) {
  const qc = useQueryClient();
  return useMutation({
    networkMode: "always",
    mutationFn,
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: ["trials"] });
      void qc.invalidateQueries({ queryKey: ["admin"] });
      void syncNow(true);
    },
  });
}
export const useDecision = () =>
  useTrialWrite(({ id, ...body }: TrialCommand & { id: string }) =>
    api<{ done: boolean }>("/api/trials/" + id, { body }),
  );
export const useProposal = () =>
  useTrialWrite(({ swimmer, groupId }: { swimmer: Swimmer; groupId: string }) =>
    api("/api/swimmers", {
      body: {
        id: uuidv7(),
        groupId,
        firstName: swimmer.firstName,
        lastName: swimmer.lastName,
        sourceId: swimmer.id,
      },
    }),
  );
