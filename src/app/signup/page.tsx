import { redirect } from "next/navigation";
import { AuthForm } from "@/components/auth-form";
import { currentUser } from "@/lib/auth";
import { one } from "@/lib/db";
export const metadata = { title: "Sign up" };
export default async function Page() { if (!(await one("select 1 x from users limit 1"))) redirect("/setup"); if (await currentUser()) redirect("/"); return <AuthForm mode="signup" />; }
