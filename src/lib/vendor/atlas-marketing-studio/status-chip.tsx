/* AtlasCloudAI/atlas-marketing-studio @ 18ec178, drama-studio/page.tsx. MIT. */
import { Loader2 } from "lucide-react";

export function StatusChip({ icon, label, s }: { icon: React.ReactNode; label: string; s: 'idle' | 'run' | 'done' | 'fail' }) {
  const cls = s === 'done' ? 'text-[#7036F0]' : s === 'run' ? 'text-white' : s === 'fail' ? 'text-red-400' : 'text-white/30';
  return <span className={`inline-flex items-center gap-1 text-[10px] ${cls}`}>{s === 'run' ? <Loader2 className="w-3 h-3 animate-spin" /> : icon}{label}</span>;
}
