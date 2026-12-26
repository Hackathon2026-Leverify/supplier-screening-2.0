/** Picks up unfinished research every five minutes, even when nobody has the app open. */
export default async () => {
  const r = await fetch(`${process.env.URL}/api/cron/worker`, { headers: { authorization: `Bearer ${process.env.CRON_SECRET}` }, signal: AbortSignal.timeout(25000) });
  if (!r.ok) throw new Error(`Research worker answered ${r.status}`);
};
export const config = { schedule: "*/5 * * * *" };
