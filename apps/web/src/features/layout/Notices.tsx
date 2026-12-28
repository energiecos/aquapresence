import { noticeSchema } from "@aquapresence/shared";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Sheet } from "../../components/ui/Sheet";
import { Button } from "../../components/ui/Button";
import { api } from "../../lib/api";
export function Notices({ userId }: { userId: string }) {
  const q = useQuery({
    queryKey: ["notices", userId],
    queryFn: async ({ signal }) => {
      const result = await api<{ notices: unknown[] }>("/api/notices", { signal });
      return noticeSchema.array().parse(result.notices);
    },
    retry: false,
    refetchInterval: 30000,
    refetchOnMount: "always",
    refetchOnWindowFocus: "always",
    gcTime: 0,
  });
  const [read, ack] = useState<string[]>([]);
  const n = q.data?.find((a) => !read.includes(a.revision));
  if (!n || q.isError) return null;
  const close = () => ack((ids) => [...ids, n.revision]);
  return (
    <Sheet open key={n.revision} title={n.title} onClose={close}>
      <div className="space-y-4">
        <p
          className={n.level === "important" ? "text-danger font-bold" : "text-brand font-semibold"}
        >
          {{ info: "Information", important: "Urgent", event: "Événement" }[n.level]}
        </p>
        <p className="whitespace-pre-wrap wrap-anywhere">{n.message}</p>
        <Button className="w-full" onClick={close}>
          J’ai lu
        </Button>
      </div>
    </Sheet>
  );
}
