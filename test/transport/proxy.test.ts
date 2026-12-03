import { describe, expect, it } from "vitest";

import { WebSearchError } from "../../src/orchestrator/errors.js";
import { assertSupportedProxy, isSupportedProxyUrl } from "../../src/transport/proxy.js";

describe("proxy URL support", () => {
  it("accepts HTTP CONNECT proxies only", () => {
    expect(isSupportedProxyUrl("http://127.0.0.1:7890")).toBe(true);
    expect(isSupportedProxyUrl("https://proxy.example.com")).toBe(true);
    expect(isSupportedProxyUrl("socks5://127.0.0.1:1080")).toBe(false);
    expect(isSupportedProxyUrl("socks4://127.0.0.1:1080")).toBe(false);
    expect(isSupportedProxyUrl("not a url")).toBe(false);
    expect(isSupportedProxyUrl("")).toBe(false);
  });

  it("rejects a socks proxy with a config-kind error", () => {
    const error = (() => {
      try {
        assertSupportedProxy("socks5://127.0.0.1:1080");
        return undefined;
      } catch (caught) {
        return caught;
      }
    })();

    expect(error).toBeInstanceOf(WebSearchError);
    expect((error as WebSearchError).kind).toBe("config");
    expect((error as WebSearchError).message).toContain("socks is not supported");
  });

  it("passes an http proxy through", () => {
    expect(() => assertSupportedProxy("http://127.0.0.1:7890")).not.toThrow();
  });
});
