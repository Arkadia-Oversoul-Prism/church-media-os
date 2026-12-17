import { getAuthContext } from "@/lib/auth/context";
import { getArchiveFile } from "@/lib/domain/archive";
import { AppError } from "@/lib/errors";

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const auth = await getAuthContext();
  if (!auth) return new Response("Unauthorized", { status: 401 });

  try {
    const { id } = await context.params;
    const { record, object } = await getArchiveFile(auth, id);
    const filename = encodeURIComponent(record.filename ?? "archive-record");

    return new Response(object.body, {
      headers: {
        "Content-Type": record.mimeType ?? "application/octet-stream",
        "Content-Length": String(record.sizeBytes ?? object.size),
        "Content-Disposition": `attachment; filename*=UTF-8''${filename}`,
        "Cache-Control": "private, max-age=0, must-revalidate",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    if (error instanceof AppError) {
      return new Response(error.message, { status: error.status });
    }
    throw error;
  }
}
