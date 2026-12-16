import Link from "next/link";
import { ClipForgePreferences } from "../shop/clipforge-preferences";

export default function LegacyStart() {
  return <main className="mx-auto max-w-4xl space-y-6 px-6 py-10">
    <h1 className="text-2xl font-bold">旧版资料与偏好</h1>
    <p>旧项目可继续查看、编辑和下载。在 Shop 项目的「脚本」中展开「导入已有台词」可读取旧稿，原项目保持独立。</p>
    <div className="grid grid-cols-3 gap-4">
      {[
        ["/projects", "旧项目与成片", "找回历史脚本、镜头和导出文件"],
        ["/products", "旧商品库", "选择商品后到 Shop 核对资料"],
        ["/presenters", "旧主播库", "查看原人设和参考图"],
      ].map(([href, title, note]) => <Link key={href} href={href} className="rounded-xl border p-5 hover:bg-muted">
        <strong>{title}</strong><p className="mt-2 text-sm text-muted-foreground">{note}</p>
      </Link>)}
    </div>
    <details className="rounded-lg border p-4">
      <summary>历史批次与媒体工具</summary>
      <p className="my-4 text-sm text-muted-foreground">仅用于旧工作。这里的任务不会出现在 Shop 的任务中心。</p>
      <Link href="/batch" className="mr-6 underline">旧版批量工具</Link>
      <Link href="/media-lab" className="underline">旧版媒体工具</Link>
    </details>
    <details className="rounded-lg border p-4">
      <summary>仅用于旧项目的创作偏好</summary>
      <ClipForgePreferences />
    </details>
  </main>;
}
