import Link from "next/link";
export default function N() { return <main className="grid min-h-screen place-items-center text-center"><div><h1 className="text-xl font-semibold">Page not found</h1><p className="mt-1 text-muted">The record may have been deleted.</p><Link className="lnk mt-4 inline-block" href="/">Go to the dashboard</Link></div></main>; }
