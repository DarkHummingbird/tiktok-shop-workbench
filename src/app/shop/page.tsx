import type { Metadata } from "next";
import { ShopWorkbench } from "./workbench";

export const metadata: Metadata = { title: "TikTok Shop 视频工作台 · ClipForge" };

export default function ShopPage() {
  return <ShopWorkbench />;
}
