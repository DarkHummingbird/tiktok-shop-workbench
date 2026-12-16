import { afterAll, beforeAll, vi } from "vitest";

// The production text client no longer accepts local model addresses. Only the
// test transport maps this reserved hostname to the suite's random HTTP port.
export function installFixtureTransport() {
  const original = globalThis.fetch;
  beforeAll(() => {
    vi.stubGlobal("fetch", (url: string | URL, options: RequestInit) =>
      original(String(url).replace(/^http:\/\/fixture\.invalid:/, "http://127.0.0.1:"), options));
  });
  afterAll(() => vi.unstubAllGlobals());
}
