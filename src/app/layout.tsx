import type { Metadata } from "next";
import "./globals.css";
import { Toaster } from "@/components/client";
export const metadata: Metadata = { title: { default: "Supplier Intelligence Hub", template: "%s | Supplier Intelligence Hub" }, description: "Supplier screening, brand matching and due diligence for Amazon US wholesale.", robots: { index: false } };
export const dynamic = "force-dynamic";
export default function Root({ children }: { children: React.ReactNode }) { return <html lang="en"><body><Toaster>{children}</Toaster></body></html>; }
