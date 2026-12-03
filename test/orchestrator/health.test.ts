import { describe, expect, it } from "vitest";

import { createChainHealth, NOOP_HEALTH } from "../../src/orchestrator/health.js";

/** A controllable clock: tests never wait on a real one. */
function clock(): { now: () => number; advance: (ms: number) => void } {
  let current = 1_000_000;
  return { now: () => current, advance: (ms) => (current += ms) };
}

describe("createChainHealth", () => {
  it("cools a provider after a quota failure for five minutes", () => {
    const { now, advance } = clock();
    const health = createChainHealth({ now });

    health.recordFailure("search", "tavily", "quota");
    expect(health.isCooled("search", "tavily")).toBe(true);

    advance(5 * 60_000 - 1);
    expect(health.isCooled("search", "tavily")).toBe(true);

    advance(1);
    expect(health.isCooled("search", "tavily")).toBe(false);
  });

  it("cools transient failures for a shorter window than quota", () => {
    const { now, advance } = clock();
    const health = createChainHealth({ now });

    health.recordFailure("fetch", "local", "timeout");
    advance(60_000);
    expect(health.isCooled("fetch", "local")).toBe(false);

    health.recordFailure("fetch", "local", "transport");
    advance(59_999);
    expect(health.isCooled("fetch", "local")).toBe(true);
    advance(1);
    expect(health.isCooled("fetch", "local")).toBe(false);
  });

  it("never cools query-dependent or deterministic kinds", () => {
    const { now } = clock();
    const health = createChainHealth({ now });

    health.recordFailure("search", "bing", "empty");
    health.recordFailure("fetch", "raw", "unsupported");
    health.recordFailure("fetch", "local", "config");

    expect(health.isCooled("search", "bing")).toBe(false);
    expect(health.isCooled("fetch", "raw")).toBe(false);
    expect(health.isCooled("fetch", "local")).toBe(false);
  });

  it("clears a cooldown on success", () => {
    const { now } = clock();
    const health = createChainHealth({ now });

    health.recordFailure("search", "tavily", "quota");
    health.recordSuccess("search", "tavily");
    expect(health.isCooled("search", "tavily")).toBe(false);
  });

  it("extends the window on repeated failures", () => {
    const { now, advance } = clock();
    const health = createChainHealth({ now });

    health.recordFailure("search", "tavily", "quota");
    advance(4 * 60_000);
    health.recordFailure("search", "tavily", "quota");

    advance(4 * 60_000);
    expect(health.isCooled("search", "tavily")).toBe(true);
    advance(1 * 60_000 + 1);
    expect(health.isCooled("search", "tavily")).toBe(false);
  });

  it("isolates capabilities and providers", () => {
    const { now } = clock();
    const health = createChainHealth({ now });

    health.recordFailure("fetch", "local", "timeout");

    expect(health.isCooled("search", "local")).toBe(false);
    expect(health.isCooled("fetch", "raw")).toBe(false);
    expect(health.isCooled("fetch", "local")).toBe(true);
  });

  it("answers false for providers it never saw", () => {
    const { now } = clock();
    const health = createChainHealth({ now });

    expect(health.isCooled("search", "unknown")).toBe(false);
  });
});

describe("NOOP_HEALTH", () => {
  it("stays inert", () => {
    NOOP_HEALTH.recordFailure("search", "tavily", "quota");
    NOOP_HEALTH.recordSuccess("search", "tavily");

    expect(NOOP_HEALTH.isCooled("search", "tavily")).toBe(false);
  });
});
