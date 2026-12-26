export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs" || process.env.NEXT_PHASE === "phase-production-build") return;
  const { isServerless, startWorker } = await import("./lib/jobs");
  if (!isServerless()) startWorker();
}
