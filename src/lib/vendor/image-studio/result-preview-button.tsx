/* china-luo/ImageStudioRemasteredVersion @ d3622ac, planner/ProjectResults.tsx. MIT. */
import Image from "next/image";
import { EyeIcon } from "lucide-react";

export function ResultPreviewButton({ number, src, caption, status, selected, disabled, onPreview }: {
  number: number; src: string; caption: string; status: string;
  selected: boolean; disabled: boolean; onPreview: () => void;
}) {
  return (
            <button
              className="project-image group relative w-full"
              type="button"
              aria-label={`查看版本 ${number} 图片 1`}
              onClick={onPreview}
              aria-pressed={selected}
              disabled={disabled}
            >
              <Image src={src} alt={`版本 ${number} 图片 1`} width={112} height={112} unoptimized />
              <span
                aria-hidden="true"
                className="pointer-events-none absolute right-2 top-2 inline-flex items-center gap-1 rounded-full bg-black/55 px-2 py-1 text-[10.5px] font-semibold text-white opacity-0 backdrop-blur-sm transition group-hover:opacity-100"
              >
                <EyeIcon className="h-3 w-3" />
                大图
              </span>
              <span>{caption}</span><small>{status}</small>
            </button>
  );
}
