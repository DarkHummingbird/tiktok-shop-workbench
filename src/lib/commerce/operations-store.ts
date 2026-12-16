import { type LinkedMetric, type Metric } from "./operations";
import { studioShot } from "./studio";
import { shotLines } from "./storyboard";
import { readJob, store } from "./store";

export function saveMetrics(metrics: Metric[]) {
  const db = store();
  db.transaction(() => {
    const write = db.prepare("INSERT INTO campaign_metrics VALUES (?,?) ON CONFLICT(id) DO UPDATE SET payload=excluded.payload");
    for (const metric of metrics) {
      const job = readJob(metric.jobId);
      if (job.status !== "approved") throw new Error("运营记录必须关联已通过审核的成片");
      write.run(job.id, JSON.stringify(metric));
    }
  }).immediate();
}
export function operationsData() {
  const db = store();
  const metrics = (db.prepare("SELECT * FROM campaign_metrics").all() as { id: string; payload: string }[]).map(row => {
    const job = readJob(row.id);
    const production = job.snapshot.production;
    const opener = production?.shots[0];
    const hook = job.snapshot.timelineCut?.clips[0]?.captions[0]?.text ??
      (production && opener ? (job.snapshot.studioCut ? studioShot(production, opener).voice.lineA : shotLines(opener, production.script).lineA) : undefined);
    return {
      ...JSON.parse(row.payload), accountId: job.accountId, skuId: job.snapshot.dossier.id, sku: job.snapshot.dossier.sku,
      hook, creativeCode: production?.creative?.code, costUsd: job.actual === null ? undefined : job.actual / 100,
      format: job.snapshot.format, title: job.snapshot.production?.title ?? job.snapshot.dossier.name,
    } as LinkedMetric;
  });
  const research = db.prepare("SELECT skuId,comments FROM product_research").all() as { skuId: string; comments: string }[];
  // Review pagination and filters must not limit the list of eligible videos.
  const approved = db.prepare(`
    SELECT id, accountId, json_extract(snapshot, '$.dossier.id') AS skuId, json_extract(snapshot, '$.dossier.sku') AS sku,
      coalesce(json_extract(snapshot, '$.production.title'), json_extract(snapshot, '$.dossier.name')) AS title
    FROM jobs WHERE status = 'approved' ORDER BY rowid DESC
  `).all() as { id: string; accountId: string; skuId: string; sku: string; title: string }[];
  return { metrics, research, approved };
}
