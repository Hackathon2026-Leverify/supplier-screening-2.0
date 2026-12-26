/** Restarts the research driver every five minutes in case work remains. A second driver stops at once. */
export default async () => {
  const r = await fetch(`${process.env.URL}/.netlify/functions/research-driver`, { method: "POST", headers: { authorization: `Bearer ${process.env.CRON_SECRET}` }, signal: AbortSignal.timeout(25000) });
  if (!r.ok) throw new Error(`Research driver answered ${r.status}`);
};
export const config = { schedule: "*/5 * * * *" };
