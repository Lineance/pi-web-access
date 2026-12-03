import { describe, expect, it } from "vitest";

import { requestWithRedirectChecks } from "../../../src/providers/fetch/request.js";
import type { Transport } from "../../../src/transport/transport.js";

interface Hop {
  url: string;
  headers: Record<string, string>;
  method?: string;
  body?: string;
}

/** Replays canned replies in order and records every request the loop made. */
function hops(replies: readonly Response[]): { transport: Transport; seen: Hop[] } {
  const seen: Hop[] = [];
  const transport: Transport = async (url, init) => {
    seen.push({
      url,
      headers: (init?.headers ?? {}) as Record<string, string>,
      method: init?.method,
      body: typeof init?.body === "string" ? init.body : undefined,
    });
    const reply = replies[seen.length - 1];
    if (reply === undefined) return new Response("no reply", { status: 500 });
    return reply;
  };
  return { transport, seen };
}

const redirect = (location: string, status = 302): Response =>
  new Response(null, { status, headers: { location } });

const ok = (): Response => new Response("content", { status: 200 });

const credentials = (): Record<string, string> => ({
  Authorization: "Bearer SECRET_KEY",
  Cookie: "session=SECRET",
  "X-Api-Key": "SECRET",
  "X-Request-Id": "trace",
});

describe("requestWithRedirectChecks credential replay", () => {
  it("replays provider headers on same-origin redirect hops", async () => {
    const { transport, seen } = hops([redirect("https://vendor.example.com/moved"), ok()]);

    await requestWithRedirectChecks(
      "provider",
      transport,
      "https://vendor.example.com/",
      undefined,
      {
        method: "GET",
        headers: credentials(),
        sensitiveHeaders: ["X-Api-Key"],
      },
    );

    expect(seen[1]?.url).toBe("https://vendor.example.com/moved");
    expect(seen[1]?.headers["Authorization"]).toBe("Bearer SECRET_KEY");
    expect(seen[1]?.headers["X-Api-Key"]).toBe("SECRET");
  });

  it("drops credential headers when a redirect crosses origins", async () => {
    const { transport, seen } = hops([redirect("https://unrelated.example.net/"), ok()]);

    await requestWithRedirectChecks(
      "provider",
      transport,
      "https://vendor.example.com/",
      undefined,
      {
        method: "GET",
        headers: credentials(),
        sensitiveHeaders: ["X-Api-Key"],
      },
    );

    expect(seen[1]?.url).toBe("https://unrelated.example.net/");
    expect(seen[1]?.headers["Authorization"]).toBeUndefined();
    expect(seen[1]?.headers["Cookie"]).toBeUndefined();
    expect(seen[1]?.headers["X-Api-Key"]).toBeUndefined();
    expect(seen[1]?.headers["X-Request-Id"]).toBe("trace");
    expect(seen[1]?.headers["User-Agent"]).toBeTruthy();
    expect(seen[1]?.headers["Accept"]).toBeTruthy();
  });

  it("treats authorization and cookie as sensitive even when unmarked", async () => {
    const { transport, seen } = hops([redirect("https://unrelated.example.net/"), ok()]);

    await requestWithRedirectChecks(
      "provider",
      transport,
      "https://vendor.example.com/",
      undefined,
      {
        method: "GET",
        headers: {
          Authorization: "Bearer SECRET_KEY",
          Cookie: "session=SECRET",
          Accept: "text/plain",
        },
      },
    );

    expect(seen[1]?.headers["Authorization"]).toBeUndefined();
    expect(seen[1]?.headers["Cookie"]).toBeUndefined();
    expect(seen[1]?.headers["Accept"]).toBe("text/plain");
  });

  it("keeps credentials stripped when a later hop returns to the original origin", async () => {
    const { transport, seen } = hops([
      redirect("https://unrelated.example.net/away"),
      redirect("https://vendor.example.com/back"),
      ok(),
    ]);

    await requestWithRedirectChecks(
      "provider",
      transport,
      "https://vendor.example.com/",
      undefined,
      {
        method: "GET",
        headers: credentials(),
        sensitiveHeaders: ["X-Api-Key"],
      },
    );

    expect(seen[2]?.url).toBe("https://vendor.example.com/back");
    expect(seen[2]?.headers["Authorization"]).toBeUndefined();
    expect(seen[2]?.headers["X-Api-Key"]).toBeUndefined();
  });

  it("strips credentials on a 307 hop while keeping the method and body", async () => {
    const { transport, seen } = hops([redirect("https://unrelated.example.net/", 307), ok()]);

    await requestWithRedirectChecks(
      "provider",
      transport,
      "https://vendor.example.com/",
      undefined,
      {
        method: "POST",
        headers: credentials(),
        sensitiveHeaders: ["X-Api-Key"],
        body: '{"url":"https://example.com"}',
      },
    );

    expect(seen[1]?.method).toBe("POST");
    expect(seen[1]?.body).toBe('{"url":"https://example.com"}');
    expect(seen[1]?.headers["Authorization"]).toBeUndefined();
    expect(seen[1]?.headers["X-Api-Key"]).toBeUndefined();
  });

  it("downgrades a 302 to GET and strips credentials in one hop", async () => {
    const { transport, seen } = hops([redirect("https://unrelated.example.net/"), ok()]);

    await requestWithRedirectChecks(
      "provider",
      transport,
      "https://vendor.example.com/",
      undefined,
      {
        method: "POST",
        headers: credentials(),
        sensitiveHeaders: ["X-Api-Key"],
        body: '{"url":"https://example.com"}',
      },
    );

    expect(seen[1]?.method).toBe("GET");
    expect(seen[1]?.body).toBeUndefined();
    expect(seen[1]?.headers["Authorization"]).toBeUndefined();
  });
});
