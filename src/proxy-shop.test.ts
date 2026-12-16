// @vitest-environment node
import { unstable_doesMiddlewareMatch } from "next/experimental/testing/server";
import { expect, it } from "vitest";
import { config } from "./proxy";

it("streams the local Shop route without proxy body cloning and preserves other API matchers", () => {
  const matches = (url: string) => unstable_doesMiddlewareMatch({ config, nextConfig: {}, url });
  expect(matches("/api/shop")).toBe(false);
  expect(matches("/api/shop/")).toBe(false);
  expect(matches("/api/shop?backup=1")).toBe(false);
  expect(matches("/api/shopping")).toBe(true);
  expect(matches("/api/ingest/product")).toBe(true);
  expect(matches("/shop")).toBe(false);
});
