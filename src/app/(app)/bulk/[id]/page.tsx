import { BulkView } from "@/components/bulk";
import { requirePage } from "@/lib/auth";
export const metadata = { title: "Bulk screening" };
export default async function Page({ params }: { params: Promise<{ id: string }> }) { await requirePage("bulkScreen"); return <div className="pt-2"><BulkView id={(await params).id} /></div>; }
