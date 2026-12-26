"use client";
import { btn } from "@/components/ui";
export default function Err({ reset }: { error: Error; reset: () => void }) { return <div className="py-24 text-center"><h1 className="text-xl font-semibold">This page could not load</h1><p className="mt-1 text-muted">Your data is safe. Try again, and check the server log if it keeps happening.</p><button className={btn("primary", "mt-5")} onClick={reset}>Try again</button></div>; }
