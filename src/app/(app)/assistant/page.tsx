import { Chat } from "@/components/chat";
import { requirePage } from "@/lib/auth";
export const metadata = { title: "AI Assistant" };
export default async function Page() { await requirePage("assistant"); return <div className="flex h-[calc(100dvh-6rem)] flex-col"><h1 className="mb-4 text-2xl font-semibold tracking-tight">AI Assistant</h1><div className="card flex min-h-0 flex-1 flex-col"><Chat /></div></div>; }
