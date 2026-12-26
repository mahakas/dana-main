import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const swSource = readFileSync(resolve(__dirname, "../public/sw.js"), "utf8");

describe("service worker cache strategy", () => {
  it("does not stay on the first cache version that served stale Next chunks", () => {
    const version = swSource.match(/const VERSION = "([^"]+)"/)?.[1];
    expect(version).toBeTruthy();
    expect(version).not.toBe("dana-shell-v1");
  });

  it("loads Next.js static chunks network-first so old cached code is not mixed with new HTML", () => {
    expect(swSource).toContain("function isNextStaticAsset");
    expect(swSource).toContain("url.pathname.startsWith(\"/_next/static/\")");
    expect(swSource).toContain("event.respondWith(networkFirstAsset(request))");
    expect(swSource).not.toMatch(/isCacheableAsset[\s\S]*?_next\/static/);
  });

  it("clears outdated caches and refreshes open pages after an upgrade", () => {
    expect(swSource).toContain("caches.delete(key)");
    expect(swSource).toContain("if (outdated.length > 0)");
    expect(swSource).toContain("client.navigate(client.url)");
  });

  it("never caches authenticated or shared pages and clears them on logout", () => {
    expect(swSource).toContain('matchesPrefix(url.pathname, "/a")');
    expect(swSource).toContain('matchesPrefix(url.pathname, "/admin")');
    expect(swSource).toContain('matchesPrefix(url.pathname, "/shared")');
    expect(swSource).toContain('"CLEAR_PRIVATE_CACHE"');
    expect(swSource).toContain("caches.delete(PAGE_CACHE)");
  });
});
