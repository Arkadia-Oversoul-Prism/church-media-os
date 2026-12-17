const base = process.env.APP_URL ?? process.env.NEXT_PUBLIC_APP_URL ?? "http://127.0.0.1:3000";

async function main() {
  const health = await fetch(`${base}/api/health`);
  if (!health.ok) throw new Error(`Health check failed: ${health.status}`);
  console.log(`[smoke] health ${health.status}`);

  const overview = await fetch(`${base}/overview`, { redirect: "manual" });
  if (![302, 307, 308].includes(overview.status)) {
    throw new Error(`Unauthenticated /overview should redirect to sign-in, received ${overview.status}`);
  }
  const location = overview.headers.get("location") ?? "";
  if (!location.includes("/sign-in")) {
    throw new Error(`Unexpected redirect target: ${location}`);
  }
  console.log(`[smoke] unauthenticated /overview -> ${overview.status} ${location}`);
}

main().catch((error) => {
  console.error(`[smoke] ${error.message}`);
  process.exit(1);
});
