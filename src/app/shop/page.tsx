import type { Metadata } from "next";
import { ShopWorkbench } from "./workbench";

export const metadata: Metadata = {
  title: "TikTok Shop 工作台",
  // Existing macOS launchers look for this name in the server-rendered HTML.
  applicationName: "TikTok Shop 视频工作台",
};

export default function ShopPage() {
  return <ShopWorkbench />;
}
