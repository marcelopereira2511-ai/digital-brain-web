import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth/require-user";
import { Markdown } from "@/components/markdown/markdown";
import { formatLisbon } from "@/lib/format/lisbon-time";

export default async function PlaybookPage({ params }: { params: Promise<{ playbookId: string }> }) {
  const { playbookId } = await params;
  const { supabase } = await requireUser();
  if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(playbookId)) notFound();
  const { data: playbook, error } = await supabase.from("playbooks")
    .select("id,title,summary,content,updated_at")
    .eq("id", playbookId).maybeSingle();
  if (error) throw new Error("Unable to load this playbook.");
  if (!playbook) notFound();

  return <>
    <Link className="back-link" href="/playbooks">← All playbooks</Link>
    <div className="page-heading"><div><h1>{playbook.title}</h1><p className="muted">{playbook.summary}</p></div></div>
    <p className="muted">Updated <time dateTime={playbook.updated_at}>{formatLisbon(playbook.updated_at, { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false })}</time></p>
    <section className="history-entry"><Markdown>{playbook.content}</Markdown></section>
  </>;
}
