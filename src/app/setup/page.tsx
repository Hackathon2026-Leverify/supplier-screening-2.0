import { redirect } from "next/navigation";
import { AuthForm } from "@/components/auth-form";
import { one } from "@/lib/db";
export const metadata = { title: "Setup" };
export default async function Page() { if (await one("select 1 x from users limit 1")) redirect("/login"); return <AuthForm mode="setup" needsToken={!!process.env.DATABASE_URL && process.env.NODE_ENV === "production"} />; }
