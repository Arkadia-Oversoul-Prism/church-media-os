const base = process.env.APP_URL ?? process.env.NEXT_PUBLIC_APP_URL ?? "http://127.0.0.1:3000";

async function main() {
  const health = await fetch(`${base}/api/health`);
  if (!health.ok) throw new Error(`Health check failed: ${health.status}`);
  console.log(`[smoke] health ${health.status}`);

  const version = await fetch(`${base}/api/version`);
  if (version.status !== 200) {
    throw new Error(`Revision identity probe failed: ${version.status}`);
  }
  const identity = await version.json();
  if (identity.schema !== "arkadia.product.version/v1") {
    throw new Error(`Unexpected revision schema: ${identity.schema}`);
  }
  if (typeof identity.source_revision !== "string" || identity.metadata_present !== true) {
    // A deployed artefact must be able to name the commit serving it. An absent
    // revision is a reported fact, not a crash, so this is the place that fails.
    throw new Error(
      `Deployed revision is not observable: source_revision=${identity.source_revision} ` +
        `revision_source=${identity.revision_source}`,
    );
  }
  console.log(`[smoke] revision ${identity.source_revision} via ${identity.revision_source}`);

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
