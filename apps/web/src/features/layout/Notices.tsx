import { noticeSchema, type Notice } from "@aquapresence/shared";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Sheet } from "../../components/ui/Sheet";
import { Button } from "../../components/ui/Button";
import { Icon } from "../../components/ui/Icon";
import { api } from "../../lib/api";
import { useAuth } from "../auth/AuthContext";

/** The announcements shown now to this account. */
export function useNotices() {
  const { user } = useAuth();
  return useQuery({
    queryKey: ["notices", user?.id],
    enabled: !!user,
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
}
export const NoticeLines = ({ items }: { items: Notice[] }) =>
  items.map((n) => (
    <li key={n.revision} className="flex gap-3 px-4 py-3">
      <Icon name="bell" className="mt-0.5 size-5 shrink-0 text-warn" />
      <div className="min-w-0">
        <strong className="wrap-anywhere">{n.title}</strong>
        <span className="block text-sm text-muted">Annonce du club</span>
        <p className="mt-1 whitespace-pre-wrap wrap-anywhere">{n.message}</p>
      </div>
    </li>
  ));

/** Opens by itself for each announcement not read yet. */
export function Notices() {
  const q = useNotices();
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
