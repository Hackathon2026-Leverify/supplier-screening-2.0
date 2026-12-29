"use client";
/** Choosing from a list applies it at once, so the lists always match the results below them. */
export function FilterForm({ path, children }: { path: string; children: React.ReactNode }) {
  return <form action={path} onChange={(e) => { if (e.target instanceof HTMLSelectElement) e.currentTarget.requestSubmit(); }} className="flex flex-wrap items-end gap-2 border-b border-line p-4">{children}</form>;
}
