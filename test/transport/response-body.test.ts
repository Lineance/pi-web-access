import { describe, expect, it } from "vitest";

import {
  charsetFromContentType,
  MAX_RESPONSE_BODY_BYTES,
  MAX_SEARCH_RESPONSE_BODY_BYTES,
  readBytes,
  readResponseJson,
  readResponseText,
} from "../../src/transport/response-body.js";

/** One Response whose body streams the given chunks in order. */
function streamOf(chunks: readonly Uint8Array[]): Response {
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(chunk);
      controller.close();
    },
  });
  return new Response(stream);
}

const text = (body: string, headers?: Record<string, string>): Response =>
  new Response(body, { headers });

describe("defensive inventory #8: body caps", () => {
  it("pins the contract caps: fetch 10 MiB, search 2 MiB", () => {
    expect(MAX_RESPONSE_BODY_BYTES).toBe(10 * 1024 * 1024);
    expect(MAX_SEARCH_RESPONSE_BODY_BYTES).toBe(2 * 1024 * 1024);
  });

  it("does not report truncation when the body equals the cap exactly", async () => {
    const body = new Uint8Array(64).fill(0x41);
    const { bytes, truncated } = await readBytes(streamOf([body]), 64);

    expect(truncated).toBe(false);
    expect(bytes.byteLength).toBe(64);
  });

  it("cuts at the cap while streaming and reports it", async () => {
    const chunks = [new Uint8Array(40).fill(0x41), new Uint8Array(40).fill(0x42)];
    const { bytes, truncated } = await readBytes(streamOf(chunks), 64);

    expect(truncated).toBe(true);
    expect(bytes.byteLength).toBe(64);
    expect(bytes[0]).toBe(0x41);
    expect(bytes[63]).toBe(0x42);
  });

  it("reassembles a multi-chunk stream that fits the cap", async () => {
    const chunks = [new Uint8Array([0x61]), new Uint8Array([0x62, 0x63]), new Uint8Array([0x64])];
    const { bytes, truncated } = await readBytes(streamOf(chunks), 10);

    expect(truncated).toBe(false);
    expect(new TextDecoder().decode(bytes)).toBe("abcd");
  });

  it("caps a full-size fetch body at 10 MiB without buffering past it", async () => {
    const chunk = new Uint8Array(1024 * 1024).fill(0x41);
    const chunks = Array.from({ length: 11 }, () => chunk);
    const { bytes, truncated } = await readBytes(streamOf(chunks), MAX_RESPONSE_BODY_BYTES);

    expect(truncated).toBe(true);
    expect(bytes.byteLength).toBe(MAX_RESPONSE_BODY_BYTES);
  });

  it("handles a null body like an empty one", async () => {
    const { bytes, truncated } = await readBytes(new Response(null, { status: 204 }), 10);

    expect(truncated).toBe(false);
    expect(bytes.byteLength).toBe(0);
  });
});

describe("defensive inventory #7: charset from the content type", () => {
  it("reads a GBK page as GBK, not mojibake", async () => {
    // "中文" in GBK is D6 D0 CE C4; decoded as UTF-8 this is replacement junk.
    const gbk = new Uint8Array([0xd6, 0xd0, 0xce, 0xc4]);
    const response = streamOf([gbk]);

    const text = await readResponseText(response, 1024, "gbk");
    expect(text).toBe("中文");
  });

  it("parses charset parameters case-insensitively and quoted", () => {
    expect(charsetFromContentType("text/html; charset=GBK")).toBe("gbk");
    expect(charsetFromContentType('text/html; charset="utf-8"')).toBe("utf-8");
    expect(charsetFromContentType("application/json; CHARSET=UTF8")).toBe("utf8");
    expect(charsetFromContentType("text/html")).toBeUndefined();
    expect(charsetFromContentType("")).toBeUndefined();
    expect(charsetFromContentType(null)).toBeUndefined();
  });

  it("falls back to UTF-8 when the label is unknown", async () => {
    const response = text("hello", { "content-type": "text/html; charset=not-a-real-charset" });

    await expect(readResponseText(response, 1024, "not-a-real-charset")).resolves.toBe("hello");
  });

  it("defaults to UTF-8 when no charset is declared", async () => {
    await expect(readResponseText(text("héllo"), 1024)).resolves.toBe("héllo");
  });

  it("respects an explicit utf-8 without re-decoding", async () => {
    await expect(
      readResponseText(text("ok", { "content-type": "text/html; charset=utf-8" }), 8),
    ).resolves.toBe("ok");
  });
});

describe("readResponseJson", () => {
  it("parses a body within the cap", async () => {
    const response = text('{"a":1}', { "content-type": "application/json" });

    await expect(readResponseJson<{ a: number }>(response, 1024)).resolves.toEqual({ a: 1 });
  });

  it("throws a plain error on invalid JSON", async () => {
    const response = text("not json");

    await expect(readResponseJson(response, 1024)).rejects.toThrow(
      "response body is not valid JSON",
    );
  });
});
