import { getAuthContext } from "@/lib/auth/context";
import { getMediaVersionFile } from "@/lib/domain/media";
import { AppError } from "@/lib/errors";

export async function GET(_request: Request, context: { params: Promise<{ versionId: string }> }) {
  const auth = await getAuthContext();
  if (!auth) return new Response("Unauthorized", { status: 401 });

  try {
    const { versionId } = await context.params;
    const { version, object } = await getMediaVersionFile(auth, versionId);
    const filename = encodeURIComponent(version.filename);

    const headers: Record<string, string> = {
      "Content-Type": version.mimeType,
      "Content-Length": String(version.sizeBytes || object.size),
      "Content-Disposition": `inline; filename*=UTF-8''${filename}`,
      "Cache-Control": "private, max-age=0, must-revalidate",
      "X-Content-Type-Options": "nosniff",
      "Cross-Origin-Resource-Policy": "same-origin",
    };
    if (version.mimeType.toLowerCase() === "image/svg+xml") {
      headers["Content-Security-Policy"] = "sandbox; default-src 'none'; style-src 'unsafe-inline'";
    }

    return new Response(object.body, { headers });
  } catch (error) {
    if (error instanceof AppError) {
      return new Response(error.message, { status: error.status });
    }
    throw error;
  }
}
