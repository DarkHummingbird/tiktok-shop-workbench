import { checkMediaVideo } from "./media-video-store";
import { store } from "./store";

let timer: NodeJS.Timeout | undefined;
let running = false;

export async function recoverMediaVideoTasks() {
  if (running) return;
  running = true;
  try {
    const rows = store().prepare("SELECT id,draftId,payload FROM media_video_tasks WHERE draftId IN (SELECT id FROM productions)").all() as { id: string; draftId: string; payload: string }[];
    for (const row of rows) {
      const task = JSON.parse(row.payload) as { remoteId?: string; status: string; error?: string };
      if (!task.remoteId || !["queued", "running"].includes(task.status) || task.error) continue;
      await checkMediaVideo(row.draftId, row.id);
    }
  } finally {
    running = false;
  }
}

export function startMediaVideoWorker() {
  if (timer) return;
  const recover = () => {
    void recoverMediaVideoTasks().catch(() => {});
  };
  timer = setInterval(recover, 15_000);
  timer.unref();
  recover();
}
