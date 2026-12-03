import { describe, expect, it } from "vitest";

import { detectJsShell } from "../../../src/providers/fetch/dynamic.js";

const shellPage = (mount: string, script = '<script src="/bundle.js"></script>'): string =>
  `<html><head><title>App</title></head><body><div id="${mount}"></div>${script}</body></html>`;

describe("detectJsShell", () => {
  it("flags a Next.js shell", () => {
    const html = `<html><body><div id="__next"></div><script id="__NEXT_DATA__" type="application/json">{}</script></body></html>`;

    expect(detectJsShell(html, undefined)).toMatchObject({ needsJs: true });
    expect(detectJsShell(html, "")).toMatchObject({ needsJs: true, reason: expect.any(String) });
  });

  it("flags legacy React, Nuxt, SvelteKit, Vue and Angular mounts", () => {
    const cases: readonly string[] = [
      shellPage("root", '<script data-reactroot=""></script>'),
      `<html><body><div id="__nuxt"></div><script>window.__NUXT__={};</script></body></html>`,
      `<html><body><div data-sveltekit-preload-data><script>__sveltekit_1 = {};</script></div></body></html>`,
      shellPage("app", "<div data-v-app></div>"),
      `<html ng-version="17.0.0"><body><p>hi</p></body></html>`,
    ];

    for (const html of cases) {
      expect(detectJsShell(html, undefined), html).toMatchObject({ needsJs: true });
    }
  });

  it("flags a generic mount point only when scripts are present", () => {
    expect(detectJsShell(shellPage("root"), undefined)).toMatchObject({ needsJs: true });
    expect(detectJsShell(shellPage("app"), undefined)).toMatchObject({ needsJs: true });

    const handwritten = "<html><body><div id='root'>Welcome</div></body></html>";
    expect(detectJsShell(handwritten, undefined)).toMatchObject({ needsJs: false });
  });

  it("flags a noscript gate without any framework marker", () => {
    const html =
      "<html><body><noscript>Please enable JavaScript to view this page.</noscript><div id='stage'></div><script src='/main.js'></script></body></html>";
    const chinese =
      "<html><body><noscript>请启用 JavaScript 以继续</noscript><script src='/main.js'></script></body></html>";

    expect(detectJsShell(html, undefined)).toMatchObject({ needsJs: true });
    expect(detectJsShell(chinese, undefined)).toMatchObject({ needsJs: true });
  });

  it("flags a bot challenge page", () => {
    const cloudflare =
      "<html><head><title>Just a moment...</title></head><body><script src='/cdn-cgi/challenge-platform/h/b/orchestrate/jschl/v1'></script></body></html>";

    expect(detectJsShell(cloudflare, undefined)).toMatchObject({ needsJs: true });
    expect(detectJsShell(cloudflare, undefined).reason).toContain("challenge");
  });

  it("flags script-dominant markup even without markers", () => {
    const html = `<html><body><div id='stage'></div><script>${"x".repeat(2000)}</script></body></html>`;

    expect(detectJsShell(html, undefined)).toMatchObject({ needsJs: true });
    expect(detectJsShell(html, undefined).reason).toContain("script");
  });

  it("does not flag a prerendered framework page with real content", () => {
    const html = `<html><head><script id="__NEXT_DATA__" type="application/json">{}</script></head><body><div id="__next"><article><p>${"word ".repeat(120)}</p></article></div></body></html>`;

    expect(detectJsShell(html, undefined)).toMatchObject({ needsJs: false });
  });

  it("trusts extracted text over the crude body estimate", () => {
    const html = shellPage("root");
    const rich = "A readable page. ".repeat(20);

    expect(detectJsShell(html, rich).needsJs).toBe(false);
    expect(detectJsShell(html, "teaser").needsJs).toBe(true);
  });

  it("does not flag content-poor markup without any JS signal", () => {
    const html = "<html><body><p>hi</p><p>bye</p></body></html>";

    expect(detectJsShell(html, undefined)).toMatchObject({ needsJs: false });
  });

  it("does not flag pages whose markup is small next to their text", () => {
    const html = `<html><body><pre>${JSON.stringify({ a: 1 })}</pre><p>${"word ".repeat(60)}</p></body></html>`;

    expect(detectJsShell(html, undefined)).toMatchObject({ needsJs: false });
  });

  it("never flags empty input", () => {
    expect(detectJsShell("", undefined)).toMatchObject({ needsJs: false });
    expect(detectJsShell("", "")).toMatchObject({ needsJs: false });
  });

  it("reports the matched signal family as the reason", () => {
    const next = shellPage("root", '<script id="__NEXT_DATA__">{}</script>');
    expect(detectJsShell(next, undefined).reason).toContain("framework");

    const gate =
      "<html><body><noscript>enable JavaScript</noscript><script src='/x.js'></script></body></html>";
    expect(detectJsShell(gate, undefined).reason).toContain("noscript");
  });
});
