/* china-luo/ImageStudioRemasteredVersion @ d3622ac, ProjectResults.tsx. MIT.
   Original final-selection control extracted; icon and storage enter through the adapter. */
import { Check as CheckIcon } from "lucide-react";

export function FinalSelectionButton({ selected, task, slotKey: key, imageId, onFinalChange }: {
  selected: boolean; task: { id: string; status: string }; slotKey: string; imageId: string;
  onFinalChange: (key: string, taskId: string | null, imageId: string) => void;
}) {
  return (
            <button
              type="button"
              className="w-full"
              aria-pressed={selected}
              disabled={task.status !== 'done'}
              onClick={() => onFinalChange(key, selected ? null : task.id, imageId)}
            >
              {selected && <CheckIcon className="h-3.5 w-3.5" />}
              {selected ? '已定稿 · 取消' : '选为定稿'}
            </button>
  );
}
