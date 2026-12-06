import { NextResponse } from "next/server";

export type JsonBodyResult =
  | { ok: true; value: unknown }
  | { ok: false; message: string; status: 400 | 413 };

export async function readJsonBody(
  request: Request,
  maxBytes = 64 * 1024,
): Promise<JsonBodyResult> {
  const contentLength = request.headers.get("content-length");
  if (contentLength !== null) {
    if (!/^\d+$/.test(contentLength)) {
      return { ok: false, message: "Invalid Content-Length header.", status: 400 };
    }
    if (Number(contentLength) > maxBytes) {
      return { ok: false, message: "Request body is too large.", status: 413 };
    }
  }

  if (!request.body) return { ok: false, message: "Request body must be valid JSON.", status: 400 };

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        try {
          await reader.cancel();
        } catch {
          // Preserve the size-limit response even if the incoming stream is already closed.
        }
        return { ok: false, message: "Request body is too large.", status: 413 };
      }
      chunks.push(value);
    }
  } catch {
    return { ok: false, message: "Request body could not be read.", status: 400 };
  }

  const bytes = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }

  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    return { ok: true, value: JSON.parse(text) as unknown };
  } catch {
    return { ok: false, message: "Request body must be valid JSON.", status: 400 };
  }
}

export function apiError(message: string, status: number) {
  return NextResponse.json({ error: message }, { status });
}

export function isUuid(value: string) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    value,
  );
}
