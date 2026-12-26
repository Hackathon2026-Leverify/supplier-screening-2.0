import { redirect } from "next/navigation";
import { AuthForm } from "@/components/auth-form";
import { currentUser } from "@/lib/auth";
export const metadata = { title: "Change password" };
export default async function Page() { const u = await currentUser(); if (!u) redirect("/login"); return <AuthForm mode="password" forced={u.must_change_password} />; }
