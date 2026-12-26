import { JobView } from "@/components/job-view";
import { requirePage } from "@/lib/auth";
import { can } from "@/lib/permissions";
export const metadata = { title: "Research progress" };
export default async function Page({ params }: { params: Promise<{ id: string }> }) { const u = await requirePage(); return <div className="pt-2"><JobView id={(await params).id} canRun={can(u.role, "research")} /></div>; }
