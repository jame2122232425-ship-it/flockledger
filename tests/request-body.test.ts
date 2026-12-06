import { describe, expect, it } from "vitest";
import { readJsonBody } from "../src/lib/api";

function jsonRequest(body: string, headers: Record<string, string> = {}) {
  return new Request("https://flockledger.example/api/data", {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body,
  });
}

describe("bounded JSON request parsing", () => {
  it("parses valid JSON at the byte limit", async () => {
    const body = JSON.stringify({ value: "a".repeat(20) });
    const result = await readJsonBody(jsonRequest(body), new TextEncoder().encode(body).byteLength);
    expect(result).toEqual({ ok: true, value: { value: "a".repeat(20) } });
  });

  it("rejects a declared body larger than the route limit before parsing", async () => {
    const result = await readJsonBody(jsonRequest("{}", { "content-length": "100" }), 32);
    expect(result).toMatchObject({ ok: false, status: 413 });
  });

  it("rejects streamed data that exceeds the limit without Content-Length", async () => {
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('{"value":"1234567890"}'));
        controller.close();
      },
    });
    const request = new Request("https://flockledger.example/api/data", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: stream,
      duplex: "half",
    } as RequestInit & { duplex: "half" });
    const result = await readJsonBody(request, 8);
    expect(result).toMatchObject({ ok: false, status: 413 });
  });

  it("continues parsing JSON bodies with legacy content-type headers", async () => {
    const request = jsonRequest("{}", { "content-type": "text/plain" });
    const result = await readJsonBody(request);
    expect(result).toEqual({ ok: true, value: {} });
  });

  it("preserves malformed and invalid length responses", async () => {
    const malformed = jsonRequest("{");
    expect(await readJsonBody(malformed)).toMatchObject({ ok: false, status: 400 });
    expect(await readJsonBody(jsonRequest("{}", { "content-length": "NaN" })))
      .toMatchObject({ ok: false, status: 400 });
  });
});
