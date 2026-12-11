"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowDown, ArrowUp, Film, Play, Plus, Save } from "lucide-react";
import { categories, compilePrompt, formats, isClipAsset, roles, type Account, type Asset, type Dossier, type Format } from "@/lib/commerce/compiler";
import { playbooks, seedScript, seedStoryboard, shotLines, type Production, type Shot } from "@/lib/commerce/storyboard";
import { defaultStudio, studioShot, studioSteps, type StudioProgress, type StudioStep } from "@/lib/commerce/studio";
import type { TimelineState } from "@/lib/commerce/timeline";
import { buildShotImageEditPrompt } from "@/lib/vendor/atlas-marketing-studio/shot-image-prompts";
import { parseMarketingPlan } from "@/lib/vendor/atlas-marketing-studio/schema";
import { planTaskResume } from "@/lib/vendor/atlas-marketing-studio/resume";
import { TimelinePanel } from "./timeline-panel";
import { recipes } from "./creation-home";
import { SkillHistory } from "./skill-history";
import { ShotAssistant } from "./shot-assistant";
import { ScriptReviewPanel, type ReviewState } from "./script-review-panel";
import { imageEstimate, videoEstimate } from "@/lib/commerce/cost-estimate";
import { confirmMedia } from "./media-model-select";
import type { MediaChoice, ShopVideoTask, VideoGenerationSpec } from "@/lib/commerce/media-catalog";
import { StudioPanel } from "./studio-panel";
import type { Job } from "@/lib/commerce/store";
import styles from "./workbench.module.css";
import { clearRecovery, editorRecoveryKey, newProjectRecoveryKey, readRecovery, writeRecovery } from "./recovery";
import { SaveQueue } from "./save-queue";

type DraftResult = { draft: Production; previews: string[]; studio: StudioProgress; timeline: TimelineState };
type Props = {
  accounts: Account[]; dossiers: Dossier[]; assets: Asset[];
  request: <T>(body?: object | FormData, query?: string) => Promise<T>;
  uploadAsset: (body: FormData) => Promise<Asset>;
  onLibrary: (skuId: string) => void; onReview: (id: string) => Promise<void>;
  openId: string; apiRevision: number; workspaceKey: string;
  initialFormat?: Format;
  initialStage?: "script" | "shots" | "studio" | "timeline";
  initialShotId?: string;
  onLocation: (id?: string, stage?: "script" | "shots" | "studio" | "timeline", shotId?: string) => void;
  imageSeed?: { skuId: string; refs: string[] };
  onDirty: (dirty: boolean) => void;
  onQuick: (draft: Production) => void;
  idea?: { skuId: string; accountId?: string; format: Format; hook: string };
};
const endpoint = "/api/shop";
type SaveState = "saved" | "dirty" | "saving" | "error";
type NewProjectSnapshot = {
  title: string; accountId: string; skuId: string; format: Format; refs: string[];
  cuts?: number[]; uploadRole: Asset["role"]; inputs: Record<string, string>;
};

export function ProductionEditor({ accounts, dossiers, assets, request, uploadAsset, onLibrary, onReview, openId, apiRevision, workspaceKey, initialFormat, initialStage, initialShotId, onLocation, imageSeed, onDirty, onQuick, idea }: Props) {
  const [drafts, setDrafts] = useState<Production[]>([]);
  const [draft, setDraft] = useState<Production>();
  const [previews, setPreviews] = useState<string[]>([]);
  const [timeline, setTimeline] = useState<TimelineState>({});
  const [mediaTasks, setMediaTasks] = useState<ShopVideoTask[]>([]);
  const [studio, setStudio] = useState<StudioProgress>({ shots: {} });
  const [dirty, setDirty] = useState(false);
  const [stage, setStage] = useState<"script" | "shots" | "studio" | "timeline">("script");
  const [accountId, setAccountId] = useState(idea?.accountId ?? accounts.find(account => account.category === dossiers.find(item => item.id === (imageSeed?.skuId ?? idea?.skuId))?.category)?.id ?? accounts[0]?.id ?? "");
  const [skuId, setSkuId] = useState(imageSeed?.skuId ?? idea?.skuId ?? "");
  const [format, setFormat] = useState<Format>(initialFormat ?? idea?.format ?? "ugc");
  const [refs, setRefs] = useState<string[]>(() => imageSeed?.refs ?? assets.filter(asset => idea && asset.skuId === idea.skuId && asset.role === "product").slice(0,1).map(asset => asset.id));
  const [cuts, setCuts] = useState<number[]>();
  const [uploadRole, setUploadRole] = useState<Asset["role"]>("product");
  const [uploadFile, setUploadFile] = useState<File>();
  const [variantBatch, setVariantBatch] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [activeShot, setActiveShot] = useState("");
  const [saveState, setSaveState] = useState<SaveState>("saved");
  const [title, setTitle] = useState("");
  const [creativeInputs, setCreativeInputs] = useState<Record<string, string>>({});
  const [newFormDirty, setNewFormDirty] = useState(false);
  const [newRecoveryLoaded, setNewRecoveryLoaded] = useState(false);
  const locationRef = useRef("");
  const saveQueue = useRef(new SaveQueue());
  const pollingTasks = useRef(new Set<string>());
  const draftRef = useRef<Production | undefined>(undefined);
  const [accountChangeNote, setAccountChangeNote] = useState("");
  const [scriptReview, setScriptReview] = useState<ReviewState>();
  const [reviewRunning, setReviewRunning] = useState(false);
  const [assistantTarget, setAssistantTarget] = useState("");
  const account = accounts.find(item => item.id === accountId);
  const dossier = dossiers.find(item => item.id === skuId && item.category === account?.category);
  const draftAccount = accounts.find(item => item.id === draft?.accountId);
  const draftDossier = dossiers.find(item => item.id === draft?.skuId);
  const available = assets.filter(asset => dossier && (!asset.skuId || asset.skuId === dossier.id) && (format === "remake" || asset.role !== "pacing"));
  const selected = refs.map(id => available.find(asset => asset.id === id)).filter((asset): asset is Asset => Boolean(asset));
  const chosen = draft?.refs.map(id => assets.find(asset => asset.id === id)).filter((asset): asset is Asset => Boolean(asset)) ?? [];
  const images = chosen.filter(asset => asset.role !== "pacing" && asset.role !== "voiceover");
  const voices = chosen.filter(asset => asset.role === "voiceover");
  const unboundImages = assets.filter(asset => draft && asset.role !== "pacing" && !draft.refs.includes(asset.id)
    && (!asset.skuId || asset.skuId === draft.skuId));
  const pacing = selected.find(asset => asset.role === "pacing");
  const shot = draft?.shots.find(shot => shot.id === activeShot) ?? draft?.shots[0];
  const shotMedia = images.find(asset => asset.id === shot?.assetId);
  const canStart = selected.some(asset => asset.role === "product") && (format !== "remake" || Boolean(pacing));
  const awaitingScriptReview = scriptReview?.id === draft?.id && scriptReview?.revision === draft?.revision && scriptReview?.pending;
  const total = draft?.shots.reduce((sum, shot) => sum + shot.seconds, 0) ?? 0;

  useEffect(() => { draftRef.current = draft; }, [draft]);
  useEffect(() => { onDirty(draft ? dirty : newFormDirty); }, [draft, dirty, newFormDirty, onDirty]);
  useEffect(() => {
    const protect = (event: BeforeUnloadEvent) => {
      if (!(draft ? dirty : newFormDirty)) return;
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", protect);
    return () => window.removeEventListener("beforeunload", protect);
  }, [draft, dirty, newFormDirty]);

  useEffect(() => {
    if (openId) return;
    const recovered = readRecovery<NewProjectSnapshot>(newProjectRecoveryKey(workspaceKey));
    if (recovered) {
      setTitle(recovered.title);
      setAccountId(accounts.some(item => item.id === recovered.accountId) ? recovered.accountId : accounts[0]?.id ?? "");
      setSkuId(dossiers.some(item => item.id === recovered.skuId) ? recovered.skuId : "");
      if (Object.hasOwn(playbooks, recovered.format)) setFormat(recovered.format);
      setRefs(recovered.refs.filter(id => assets.some(asset => asset.id === id)));
      setCuts(recovered.cuts);
      setUploadRole(recovered.uploadRole);
      setCreativeInputs(recovered.inputs);
      setNewFormDirty(true);
      setMessage("已恢复新建表单的本机内容，文件需要重新选择");
    }
    setNewRecoveryLoaded(true);
  }, [workspaceKey, openId, accounts, dossiers, assets]);

  useEffect(() => {
    if (!newRecoveryLoaded || draft || openId) return;
    setNewFormDirty(Boolean(title.trim() || refs.length || cuts || Object.values(creativeInputs).some(value => value.trim())));
    writeRecovery(newProjectRecoveryKey(workspaceKey), { title, accountId, skuId, format, refs, cuts, uploadRole, inputs: creativeInputs });
  }, [newRecoveryLoaded, draft, openId, workspaceKey, title, accountId, skuId, format, refs, cuts, uploadRole, creativeInputs]);

  useEffect(() => {
    if (!draft || !dirty) return;
    writeRecovery(editorRecoveryKey(workspaceKey, draft.id, draft.revision), draft);
  }, [draft, dirty, workspaceKey]);

  useEffect(() => {
    if (!draft || !dirty || saveQueue.current.pending > 0 || saveState === "error") return;
    const timer = window.setTimeout(() => {
      void persistRef.current(draft).catch(failure => setError(failure instanceof Error ? failure.message : "自动保存失败，修改仍在本机"));
    }, 900);
    return () => window.clearTimeout(timer);
  }, [draft, dirty, saveState]);

  useEffect(() => {
    if (!draft) {
      if (locationRef.current !== "empty") {
        locationRef.current = "empty";
        onLocation();
      }
      return;
    }
    if (openId && draft.id !== openId) return;
    const shotId = stage === "script" ? undefined : activeShot || draft.shots[0]?.id;
    const location = `${draft.id}:${stage}:${shotId ?? ""}`;
    if (locationRef.current === location) return;
    locationRef.current = location;
    onLocation(draft.id, stage, shotId);
  }, [draft, openId, stage, activeShot, onLocation]);

  useEffect(() => {
    let active = true;
    request<Production[]>(undefined, "?drafts=1").then(items => { if (active) setDrafts(items); }, failure => {
      if (active) setError(failure.message);
    });
    if (openId) {
      request<DraftResult>(undefined, `?draft=${openId}`).then(result => {
        if (!active) return;
        setDraft(result.draft);
        setPreviews(result.previews);
        setStudio(result.studio);
        setTimeline(result.timeline);
        if (initialStage === "studio" && !result.draft.studio && result.draft.shots.length) {
          const favorite = accounts.find(account => account.id === result.draft.accountId)?.profile?.presenterAssetId;
          const presenters = result.draft.refs.filter(id => favorite === id || assets.some(asset => asset.id === id && asset.role === "presenter"));
          if (favorite && presenters.includes(favorite)) {
            presenters.splice(presenters.indexOf(favorite), 1);
            presenters.unshift(favorite);
          }
          setDraft({ ...result.draft, studio: defaultStudio(result.draft, presenters) });
          setDirty(true);
          setSaveState("dirty");
        }
        setStage(result.draft.shots.length ? (initialStage ?? (Object.values(result.timeline).some(slot => slot.versions.length) ? "timeline" : result.draft.studio ? "studio" : result.draft.creative ? "script" : "shots")) : "script");
        setActiveShot(initialShotId && result.draft.shots.some(shot => shot.id === initialShotId) ? initialShotId : "");
        const recovered = readRecovery<Production>(editorRecoveryKey(workspaceKey, result.draft.id, result.draft.revision));
        if (recovered && recovered.id === result.draft.id && recovered.revision === result.draft.revision &&
          Array.isArray(recovered.script) && Array.isArray(recovered.shots) && JSON.stringify(recovered) !== JSON.stringify(result.draft)) {
          setDraft(recovered);
          setDirty(true);
          setSaveState("dirty");
          setMessage("已恢复本机未保存修改；保存后才会更新服务端草稿");
        }
      }, failure => { if (active) setError(failure.message); });
    }
    return () => { active = false; };
  }, [request, openId, initialStage, initialShotId, workspaceKey, accounts, assets]);

  async function operate(work: () => Promise<void>) {
    setBusy(true);
    setMessage("");
    setError("");
    try {
      await work();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "操作失败");
    } finally {
      setBusy(false);
    }
  }

  function accept(result: DraftResult) {
    saveQueue.current.edit();
    setDraft(result.draft);
    setPreviews(result.previews);
    setStudio(result.studio);
    setTimeline(result.timeline);
    setDirty(false);
    setSaveState("saved");
    setVariantBatch([]);
    setDrafts(items => [result.draft, ...items.filter(item => item.id !== result.draft.id)]);
  }

  function persist(next: Production) {
    const { result } = saveQueue.current.run(async snapshotVersion => {
      setSaveState("saving");
      try {
        const result = await request<DraftResult>({ action: "save-production", draft: next, revision: next.revision });
        if (saveQueue.current.current === snapshotVersion && (!draftRef.current || draftRef.current.id === next.id)) {
          accept(result);
        } else {
          setDraft(current => current && current.id === next.id ? { ...current, revision: result.draft.revision } : current);
          setDrafts(items => [result.draft, ...items.filter(item => item.id !== result.draft.id)]);
          setSaveState("dirty");
        }
        clearRecovery(editorRecoveryKey(workspaceKey, next.id, next.revision));
        return result;
      } catch (error) {
        setSaveState("error");
        throw error;
      }
    });
    return result;
  }
  const persistRef = useRef(persist);
  useEffect(() => { persistRef.current = persist; });

  function edit(next: Production) {
    saveQueue.current.edit();
    setDraft(next);
    setDirty(true);
    setSaveState("dirty");
  }

  function start(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!account || !dossier || !canStart) return;
    const form = new FormData(event.currentTarget);
    const inputs = Object.fromEntries(playbooks[format].fields.map(([id]) => [id, String(form.get(id) ?? "").trim()]));
    const script = seedScript(format, inputs, dossier, account.language).map(beat => ({
      action: beat.action.slice(0, 600), lineA: beat.lineA.slice(0, 1400), lineB: beat.lineB.slice(0, 600),
    }));
    void operate(async () => {
      await persist({ id: crypto.randomUUID(), revision: 0, accountId, skuId, format, refs: selected.map(asset => asset.id),
        title: (String(form.get("title") ?? "").trim() || `${dossier.name} · ${formats[format].label}`).slice(0, 120), inputs, script, shots: [] });
      clearRecovery(newProjectRecoveryKey(workspaceKey));
      setNewFormDirty(false);
      setStage("script");
      setActiveShot("");
      setMessage("脚本草稿已建立");
    });
  }

  function openDraft(id: string) {
    if (dirty && !window.confirm("当前草稿有未保存的修改。切换草稿？")) return;
    void operate(async () => {
      const result = await request<DraftResult>(undefined, `?draft=${id}`);
      accept(result);
      const recovered = readRecovery<Production>(editorRecoveryKey(workspaceKey, result.draft.id, result.draft.revision));
      if (recovered && recovered.id === result.draft.id && recovered.revision === result.draft.revision &&
        Array.isArray(recovered.script) && Array.isArray(recovered.shots) && JSON.stringify(recovered) !== JSON.stringify(result.draft)) {
        setDraft(recovered);
        setDirty(true);
        setSaveState("dirty");
        setMessage("已恢复本机未保存修改；保存后才会更新服务端草稿");
      }
      setStage(result.draft.shots.length ? (Object.values(result.timeline).some(slot => slot.versions.length) ? "timeline" : result.draft.studio ? "studio" : result.draft.creative ? "script" : "shots") : "script");
      setActiveShot("");
    });
  }

  function updateShot(update: Partial<Shot>) {
    if (!draft || !shot) return;
    edit({ ...draft, shots: draft.shots.map(item => item.id === shot.id ? { ...item, ...update } : item) });
  }

  function moveShot(by: number) {
    if (!draft || !shot) return;
    const index = draft.shots.findIndex(item => item.id === shot.id);
    const destination = index + by;
    if (destination < 0 || destination >= draft.shots.length) return;
    const shots = [...draft.shots];
    [shots[index], shots[destination]] = [shots[destination], shots[index]];
    edit({ ...draft, shots });
  }

  function showShot(shotId: string) {
    if (!draft) return;
    void operate(async () => {
      const current = dirty ? (await persist(draft)).draft : draft;
      const result = await request<{ previews: string[] }>({ action: "render-shot", id: current.id, revision: current.revision, shotId });
      setPreviews(result.previews);
      setMessage("镜头模拟预览已生成");
    });
  }

  function openStudio() {
    if (!draft) return;
    const favorite = draftAccount?.profile?.presenterAssetId;
    const presenters = chosen.filter(asset => asset.role === "presenter").map(asset => asset.id);
    if (favorite && presenters.includes(favorite)) {
      presenters.splice(presenters.indexOf(favorite),1);
      presenters.unshift(favorite);
    }
    if (!draft.studio) edit({ ...draft, studio: defaultStudio(draft, presenters) });
    setStage("studio");
  }

  useEffect(() => {
    if (!draft?.id || stage !== "studio") return;
    let active = true;
    request<ShopVideoTask[]>(undefined, `?mediaVideoTasks=${draft.id}`).then(tasks => {
      if (active) setMediaTasks(tasks);
    }, failure => {
      if (active) setError(failure.message);
    });
    return () => { active = false; };
  }, [draft?.id, stage, request]);

  function recordMediaTask(task: ShopVideoTask) {
    setMediaTasks(current => [task, ...current.filter(item => item.id !== task.id)]);
  }

  function pollMediaTask(taskId: string, background = false) {
    if (!draft || dirty || pollingTasks.current.has(taskId)) return;
    pollingTasks.current.add(taskId);
    const work = async () => {
      try {
        const result = await request<{ task: ShopVideoTask; progress: StudioProgress }>({
          action: "check-media-video", id: draft.id, taskId,
        });
        recordMediaTask(result.task);
        setStudio(result.progress);
        if (result.task.status === "ready") setMessage("逐镜视频已取回，可以加入剪辑");
      } finally {
        pollingTasks.current.delete(taskId);
      }
    };
    if (background) void work().catch(failure => setError(failure instanceof Error ? failure.message : "查询原任务失败"));
    else void operate(work);
  }

  const pollRef = useRef(pollMediaTask);
  useEffect(() => { pollRef.current = pollMediaTask; });

  useEffect(() => {
    if (!draft || stage !== "studio" || dirty) return;
    const poll = () => {
      if (document.visibilityState !== "visible" || busy) return;
      for (const task of mediaTasks) {
        if ((task.status === "queued" || task.status === "running") && !task.error) pollRef.current(task.id, true);
      }
    };
    const timer = window.setInterval(poll, 8000);
    document.addEventListener("visibilitychange", poll);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", poll);
    };
  }, [draft, stage, dirty, busy, mediaTasks]);

  async function generateStudio(current: Production, step: StudioStep, shotId?: string, modelChoice?: MediaChoice) {
    const progress = await request<StudioProgress>({ action: "render-studio",
      id: current.id, revision: current.revision, step, shotId, modelChoice, confirmed: true });
    setStudio(progress);
    return progress;
  }

  function runStudio(step: StudioStep, shotId?: string, modelChoice?: MediaChoice) {
    if (!draft) return;
    const target = draft.shots.find(item => item.id === shotId);
    const estimate = modelChoice && target && imageEstimate(modelChoice, 1, studioShot(draft, target).frame.cast ? 2 : 1, 1080, 1920);
    if (!confirmMedia({ choice: modelChoice, estimate })) return;
    void operate(async () => {
      const current = dirty ? (await persist(draft)).draft : draft;
      await generateStudio(current, step, shotId, modelChoice);
      setMessage(`${modelChoice?.mode === "live" ? "" : "模拟"}${studioSteps[step].label}已更新`);
    });
  }

  async function fillStudioShot(current: Production, shotId: string, progress: StudioProgress, redo = false) {
    const existing = progress.shots[shotId];
    const plan = planTaskResume({ imgUrl: existing?.frame?.token, vidUrl: existing?.motion?.token }, 0, 0);
    if (redo || plan.needsImageSubmission) progress = await generateStudio(current, "frame", shotId);
    if (redo || plan.needsVideoSubmission) progress = await generateStudio(current, "motion", shotId);
    for (const step of ["voice", "sync"] as const) {
      if (redo || !progress.shots[shotId]?.[step]) progress = await generateStudio(current, step, shotId);
    }
    return progress;
  }

  function runStudioShot(shotId: string, redo: boolean, frameModel?: MediaChoice, videoModel?: MediaChoice, videoSpec?: VideoGenerationSpec) {
    if (!draft) return;
    const pending = mediaTasks.find(item => item.shotId === shotId && ["queued", "running", "submitting", "unknown"].includes(item.status));
    if (videoModel && pending) {
      if (pending.remoteId) pollMediaTask(pending.id);
      else setError("本镜已有提交结果未知的视频任务，请先核对供应商控制台");
      return;
    }
    void operate(async () => {
      const saved = dirty ? await persist(draft) : { draft, studio };
      let progress = saved.studio;
      const target = saved.draft.shots.find(item => item.id === shotId);
      if (!target) return;
      const requestFrame = !progress.shots[shotId]?.frame || Boolean(redo && frameModel);
      const frameEstimate = frameModel && requestFrame
        ? imageEstimate(frameModel, 1, studioShot(saved.draft, target).frame.cast ? 2 : 1, 1080, 1920) : undefined;
      if (!confirmMedia({ choice: requestFrame ? frameModel : undefined, estimate: frameEstimate },
        { choice: videoModel, estimate: videoModel && videoSpec && videoEstimate(videoModel, videoSpec) })) return;
      if (!progress.cast) progress = await generateStudio(saved.draft, "cast");
      if (frameModel || videoModel) {
        if (requestFrame) {
          progress = await generateStudio(saved.draft, "frame", shotId, frameModel);
        }
        if (videoModel) {
          const task = await request<ShopVideoTask>({ action: "queue-media-video", id: saved.draft.id, revision: saved.draft.revision,
            shotId, requestId: crypto.randomUUID(), modelChoice: videoModel, videoSpec, confirmed: true });
          recordMediaTask(task);
          setActiveShot(shotId);
          setMessage(task.remoteId ? "视频任务已保存，刷新后可继续查询" : "视频任务状态见下方任务列表");
          return;
        }
      }
      await fillStudioShot(saved.draft, shotId, progress, redo && !frameModel);
      setMessage("本镜模拟视频已更新");
    });
  }

  function completeStudio() {
    if (!draft) return;
    void operate(async () => {
      const saved = dirty ? await persist(draft) : { draft, studio };
      let progress = saved.studio;
      if (!progress.cast) progress = await generateStudio(saved.draft, "cast");
      for (const shot of saved.draft.shots) progress = await fillStudioShot(saved.draft, shot.id, progress);
      setMessage("已补齐所有模拟制作预览");
    });
  }

  function uploadReference() {
    if (!dossier || !uploadFile || selected.length >= 8) return;
    const body = new FormData();
    body.set("skuId", dossier.id);
    body.set("role", uploadRole);
    body.set("file", uploadFile);
    void operate(async () => {
      const added = await uploadAsset(body);
      setRefs(previous => [...previous.filter(id => uploadRole !== "pacing" || assets.find(item => item.id === id)?.role !== "pacing"), added.id]);
      setUploadFile(undefined);
      if (added.role === "pacing") setCuts(undefined);
      setMessage("已上传并带入当前项目");
    });
  }

  function fillTimelineVersions() {
    if (!draft) return;
    void operate(async () => {
      const current = dirty ? (await persist(draft)).draft : draft;
      let latest = (await request<DraftResult>(undefined, `?draft=${current.id}`)).timeline;
      setTimeline(latest);
      for (const shot of current.shots) {
        if (latest[shot.id]?.selected) continue;
        const asset = assets.find(item => item.id === shot.assetId);
        const result = await request<{ timeline: TimelineState }>({
          action: "create-timeline-version", id: current.id, revision: current.revision, shotId: shot.id,
          versionId: crypto.randomUUID(), source: "asset", assetId: shot.assetId, seconds: shot.seconds,
          sourceStart: shot.sourceStart ?? 0, framing: shot.framing, voiceId: shot.voiceId,
          keepAudio: shot.keepAudio ?? Boolean(asset?.audio), select: true, title: "按分镜制作的版本",
        });
        latest = result.timeline;
        setTimeline(latest);
      }
      setMessage("已补齐未选版本，可以预览并送审");
    });
  }

  function continueToTimeline() {
    if (!draft || awaitingScriptReview) return;
    if (!dirty) {
      setStage("timeline");
      return;
    }
    void operate(async () => {
      await persist(draft);
      setStage("timeline");
      setMessage("已保存修改，继续剪辑");
    });
  }

  function useStudioShot(shotId: string) {
    if (!draft || dirty) return;
    const outputs = studio.shots[shotId];
    const studioStep = outputs?.sync ? "sync" : "motion";
    const output = outputs?.[studioStep];
    if (!output) return;
    const vendor = mediaTasks.find(task => task.outputToken === output.token);
    const shot = draft.shots.find(item => item.id === shotId);
    if (!shot) return;
    void operate(async () => {
      const result = await request<{ timeline: TimelineState }>({
        action: "create-timeline-version", id: draft.id, revision: draft.revision, shotId,
        versionId: crypto.randomUUID(), source: "studio", seconds: shot.seconds, sourceStart: 0,
        framing: "fit", keepAudio: studioStep === "sync", select: true, studioStep, studioToken: output.token,
        title: vendor ? `${vendor.mode === "fixture" ? "模拟 · " : ""}${vendor.model}` : "模拟制作版",
      });
      setTimeline(result.timeline);
      setActiveShot(shotId);
      setStage("timeline");
      setMessage("本镜已选用到剪辑，原版本仍可比较或回退");
    });
  }

  function addTimelineVersion(shotId: string, input: object) {
    if (!draft) return;
    void operate(async () => {
      const current = dirty ? (await persist(draft)).draft : draft;
      const result = await request<{ timeline: TimelineState }>({ ...input, action: "create-timeline-version",
        id: current.id, revision: current.revision, shotId, versionId: crypto.randomUUID() });
      setTimeline(result.timeline);
      setMessage("镜头版本已保存");
    });
  }

  function changeTimelineSelection(shotId: string, versionId?: string) {
    if (!draft) return;
    void operate(async () => {
      const current = dirty ? (await persist(draft)).draft : draft;
      setTimeline(await request<TimelineState>({ action: "select-timeline-version", id: current.id,
        revision: current.revision, shotId, versionId, rollback: !versionId }));
      setMessage(versionId ? "已替换时间线镜头" : "已回退到上个选用版本");
    });
  }

  function confirmTimelineSelection(shotId: string, versionId: string) {
    if (!draft || dirty) return;
    void operate(async () => {
      setTimeline(await request<TimelineState>({ action: "confirm-timeline-version", id: draft.id,
        revision: draft.revision, shotId, versionId }));
      setMessage("已确认沿用该镜头的原画面、声音和字幕");
    });
  }

  function assemble() {
    if (!draft) return;
    void operate(async () => {
      const current = dirty ? (await persist(draft)).draft : draft;
      const job = await request<Job>({ action: "assemble-production", id: current.id, revision: current.revision, timeline: true });
      await onReview(job.id);
    });
  }

  return <div className={styles.production}>
    <section className={`${styles.panel} ${styles.projectBar}`}>
      <div className={styles.jobHeader}>
        <div><h2>创作项目</h2><p>竖屏分镜、镜头制作与整片交付</p></div>
        {draft && <button disabled={busy} onClick={() => {
          if (dirty && !window.confirm("当前草稿有未保存的修改。返回新建？")) return;
          setDraft(undefined); setDirty(false); setPreviews([]); setMessage("");
        }}><Plus size={15} /> 新项目</button>}
      </div>
      {drafts.length > 0 && <label className={styles.field}>打开草稿
        <select disabled={busy} value={draft?.id ?? ""} onChange={event => { if (event.target.value) openDraft(event.target.value); }}>
          <option value="">选择已保存的项目</option>
          {drafts.map(item => <option value={item.id} key={item.id}>{item.title} · {formats[item.format].label}</option>)}
        </select>
      </label>}
    </section>
    {error && <p className={styles.error} role="alert">{error}</p>}
    {(busy || message) && <p className={styles.feedback} role="status">{busy ? "正在处理…" : message}</p>}
    {!draft && idea && <p className={styles.callout}>创意方向 · {idea.hook}</p>}
    {!draft && <form className={styles.panel} onSubmit={start}>
      <fieldset disabled={busy} className={styles.stack}>
        <h2>{initialFormat ? recipes[format].name : "选择创作玩法"}</h2>
        <details open={!initialFormat}><summary>选择或更换玩法</summary><div className={styles.playbooks}>{(Object.keys(playbooks) as Format[]).map(item =>
          <button type="button" key={item} aria-pressed={format === item} onClick={() => {
            setFormat(item); setCuts(undefined); setUploadRole("product"); setUploadFile(undefined); if (item !== "remake") setRefs(refs.filter(id => assets.find(asset => asset.id === id)?.role !== "pacing"));
          }}><strong>{formats[item].label}</strong><span>{recipes[item].result}</span></button>
        )}</div></details>
        <div className={styles.form}>
          <label className={styles.field}>账号<select aria-label="账号" value={accountId} onChange={event => {
            setAccountId(event.target.value);
            const next = accounts.find(item => item.id === event.target.value);
            if (next?.category !== account?.category) {
              setSkuId(""); setRefs([]); setCuts(undefined); setUploadFile(undefined);
              setAccountChangeNote("已切换账号，商品和素材选择已重置。请确认市场、口播语言并重新选择 SKU。");
            } else {
              setAccountChangeNote(`当前为 ${next?.market} / ${next?.language}，已保留同品类商品和素材选择。`);
            }
          }}>
            {accounts.map(item => <option key={item.id} value={item.id}>{item.name} · {item.market}/{item.language} · {categories[item.category].label}</option>)}
          </select></label>
          <label className={styles.field}>商品<select aria-label="商品" value={skuId} onChange={event => {
            setSkuId(event.target.value); setRefs([]); setCuts(undefined); setUploadFile(undefined);
            setAccountChangeNote("已切换商品，素材选择已重置，请重新核对商品图与参考片。");
          }}>
            <option value="">选择 SKU</option>{dossiers.filter(item => item.category === account?.category).map(item =>
              <option key={item.id} value={item.id}>{item.name} · {item.sku}</option>)}
          </select></label>
          <label className={styles.field}>项目名称（可选）<input name="title" maxLength={120} value={title} onChange={event => setTitle(event.target.value)} /></label>
        </div>
        {accountChangeNote && <p className={styles.flowHint} role="status">{accountChangeNote}</p>}
        {dossier && <div className={styles.callout}><strong>{dossier.name}</strong><p>{dossier.facts}</p>{dossier.claims && <p>可用卖点 · {dossier.claims}</p>}</div>}
        <h3>准备商品与参考素材</h3>
        <p>本玩法需要 {recipes[format].input}。</p>
        <p>选该 SKU 的商品原图，可加人物与场景图。参考复刻还需选择一条节奏视频。</p>
        {dossier ? <details>
          <summary>上传素材并带入本项目</summary>
          <div className={styles.form}>
            <label className={styles.field}>上传用途<select value={uploadRole} onChange={event => {
              setUploadRole(event.target.value as Asset["role"]); setUploadFile(undefined);
            }}>
              {(Object.keys(roles) as Asset["role"][]).filter(role => role !== "pacing" || format === "remake")
                .map(role => <option key={role} value={role}>{role === "pacing" ? "参考广告（节奏视频）" : roles[role]}</option>)}
            </select></label>
            <label className={styles.field}>本地素材文件<input key={`${skuId}-${uploadRole}-${assets.length}`}
              type="file" accept={uploadRole === "pacing" || isClipAsset(uploadRole) ? "video/mp4,video/quicktime"
                : uploadRole === "voiceover" ? "audio/wav,.wav" : "image/png,image/jpeg"}
              onChange={event => setUploadFile(event.target.files?.[0])} /></label>
            <div><button type="button" disabled={!uploadFile || selected.length >= 8} onClick={uploadReference}>上传并带入</button></div>
          </div>
        </details> : null}
        <div><button type="button" onClick={() => onLibrary(skuId)}>去商品与素材补资料</button></div>
        {dossier && !selected.some(asset => asset.role === "product") && <p className={styles.callout}>下一步：先勾选一张商品原图，或在上方直接上传。</p>}
        {dossier && format === "remake" && !pacing && <p className={styles.callout}>参考广告还需要一条最长 15 秒的参考视频。上传用途选「参考广告（节奏视频）」。</p>}
        <div className={styles.references}>{available.map(asset => <label key={asset.id}>
          <input type="checkbox" disabled={!refs.includes(asset.id) && (selected.length >= 8 || (asset.role === "pacing" && Boolean(pacing)))}
            checked={refs.includes(asset.id)} onChange={event => {
            setRefs(event.target.checked ? [...refs, asset.id] : refs.filter(id => id !== asset.id));
            if (asset.role === "pacing") setCuts(undefined);
          }} />
          <span>{roles[asset.role]} · {asset.name}</span>
        </label>)}</div>
        {pacing && <video className={styles.referenceVideo} aria-label="节奏参考片" controls preload="metadata" src={`${endpoint}?asset=${pacing.id}`} />}
        {pacing && <div className={styles.stack}>
          <button type="button" onClick={() => void operate(async () => {
            setCuts(await request<number[]>({ action: "reference-cuts", id: pacing.id }));
          })}>本地检测参考片切点</button>
          {cuts && <p role="status">{cuts.length ? `建议检查切点 · ${cuts.map(time => time.toFixed(2) + " 秒").join(" / ")}` : "未检测到明显切点，可手工记录节奏。"}</p>}
        </div>}
        <h3>{recipes[format].name}的创作要求</h3>
        <div key={`${format}-${account?.id}`} className={styles.form}>{playbooks[format].fields.map(([id, label]) => {
          const fallback = id === "presenter" ? account?.profile?.presenter : ["problem", "rewrite", "setup", "resolution"].includes(id) ? idea?.hook ?? account?.profile?.strategy : "";
          return <label key={id} className={styles.field}>{label}<textarea name={id} required maxLength={300} value={creativeInputs[id] ?? fallback}
            onChange={event => setCreativeInputs(current => ({ ...current, [id]: event.target.value }))} /></label>;
        })}</div>
        <button className={styles.primary} disabled={!canStart}>建立脚本草稿</button>
      </fieldset>
    </form>}
    {draft && <section className={styles.panel}>
      <fieldset disabled={busy || reviewRunning}>
        <div className={styles.jobHeader}><div><h2>{draft.title}</h2>
          <p>{draftAccount?.name} · {draftAccount?.market}/{draftAccount?.language} · {formats[draft.format].label} · {draftDossier?.sku}</p></div>
          <span className={styles.badge}>{saveState === "saving" ? "保存中" : saveState === "error" ? "保存失败，修改仍在本机" : dirty ? "未保存" : "已保存"}</span>
        </div>
        <p className={styles.flowHint}>
          {stage === "script" ? "先确认脚本和商品卖点，然后进入分镜。"
            : stage === "shots" ? "按镜头安排素材和时长。可以使用已有素材继续剪辑，也可以生成新镜头。"
            : stage === "studio" ? "制作新镜头后，把它们放入剪辑，与实拍素材一起送审。"
            : "为每个镜头选定一个版本，合成后送审与下载。"}
        </p>
        <nav className={styles.steps} aria-label="创作步骤">
          <button type="button" aria-pressed={stage === "script"} onClick={() => setStage("script")}>1. 脚本</button>
          <button type="button" aria-pressed={stage === "shots"} disabled={!draft.shots.length || Boolean(awaitingScriptReview)} onClick={() => setStage("shots")}>2. 分镜与镜头</button>
          <button type="button" aria-pressed={stage === "timeline"} disabled={!draft.shots.length || Boolean(awaitingScriptReview)} onClick={continueToTimeline}>3. 剪辑与送审</button>
          <button type="button" aria-pressed={stage === "studio"} disabled={!draft.shots.length || Boolean(awaitingScriptReview)} onClick={openStudio}>镜头制作</button>
        </nav>
        <div className={styles.actions}>
          {stage === "shots" && <>
            <button type="button" className={styles.primary} onClick={continueToTimeline}>使用已有素材继续剪辑</button>
            <button type="button" onClick={openStudio}>需要新镜头，去制作</button>
          </>}
          {stage === "studio" && <button type="button" className={styles.primary} onClick={continueToTimeline}>继续到剪辑与送审</button>}
          <button type="button" onClick={() => void operate(async () => {
            const current = dirty ? (await persist(draft)).draft : draft;
            onQuick(current);
          })}>批量试做</button>
          <button type="button" onClick={() => void operate(async () => {
            const current = dirty ? (await persist(draft)).draft : draft;
            const ids = Array.from({ length: 3 }, () => crypto.randomUUID());
            const items = await request<Production[]>({ action: "create-variants", id: current.id, revision: current.revision, variantIds: ids });
            setDrafts(previous => [...items, ...previous]);
            setVariantBatch(ids);
            setMessage("已创建问题、特写、场景三个独立版本");
          })}>批量建立创意变体</button>
        </div>
        {variantBatch.length > 0 && <div className={styles.actions}>
          {variantBatch.map(id => <button key={id} onClick={() => openDraft(id)}>{drafts.find(item => item.id === id)?.title}</button>)}
          <button className={styles.primary} onClick={() => void operate(async () => {
            let last: Job | undefined;
            for (const id of variantBatch) {
              const { draft: variant } = await request<DraftResult>(undefined, `?draft=${id}`);
              const current = variant.shots.length ? variant : (await request<DraftResult>({
                action: "save-production", draft: { ...variant, shots: seedStoryboard(variant, chosen, draftAccount?.profile?.seconds) },
                revision: variant.revision,
              })).draft;
              for (const shot of current.shots) {
                await request({ action: "render-shot", id, revision: current.revision, shotId: shot.id });
              }
              last = await request<Job>({ action: "assemble-production", id, revision: current.revision });
            }
            if (last) await onReview(last.id);
          })}>批量合成这些变体并送审</button>
        </div>}
        {stage === "script" && <>
          {draft.creative && <details><summary>策划依据与参考区间</summary>
            <p>{draft.creative.angle}</p><p>{draft.creative.skuFacts}</p>
            {draft.creative.sourcedClaim && <p>已填写来源的卖点 · {draft.creative.sourcedClaim}</p>}
            {draft.creative.commentTopic && <p>评论类别 · {draft.creative.commentTopic}</p>}
            <ul>{draft.creative.quotes.map(line => <li key={line}>{line}</li>)}</ul>
            {draft.creative.referenceName && <p>参考结构 · {draft.creative.referenceName} · {draft.creative.cuts?.join(" / ")}</p>}
          </details>}
          <details><summary>查看创意与商品依据</summary>
            <dl className={styles.briefList}>{playbooks[draft.format].fields.map(([key, label]) =>
              <div key={key}><dt>{label}</dt><dd>{draft.inputs[key]}</dd></div>)}</dl>
            <p>{draftDossier?.facts}</p>
            {draft.format === "remake" && chosen.filter(asset => asset.role === "pacing").map(asset =>
              <video key={asset.id} className={styles.referenceVideo} aria-label="节奏参考片" controls preload="metadata" src={`${endpoint}?asset=${asset.id}`} />)}
            <div className={styles.references}>{unboundImages.map(asset => <label key={asset.id}>
              <input type="checkbox" disabled={draft.refs.length >= 8} onChange={() => edit({ ...draft, refs: [...draft.refs, asset.id] })} />
              <span>加入本项目 · {roles[asset.role]} · {asset.name}</span>
            </label>)}</div>
          </details>
          <div className={styles.jobs}>{draft.script.map((beat, index) =>
            <article className={styles.job} key={index}>
              <h3>{playbooks[draft.format].stages[index]}</h3>
              <div className={styles.stack}>{([
                ["action", "画面动作"], ["lineA", draft.format === "skit" ? "角色 A 台词" : "主角／口播台词"],
                ["lineB", draft.format === "skit" ? "角色 B 台词" : "对手／第二人台词"],
              ] as const).map(([key, label]) => <label key={key} className={styles.field}>{label}
                <textarea aria-label={`${playbooks[draft.format].stages[index]} · ${label}`} value={beat[key]} maxLength={key === "lineA" ? 1400 : 600}
                  onChange={event => edit({ ...draft, script: draft.script.map((item, i) => i === index ? { ...item, [key]: event.target.value } : item) })} />
              </label>)}</div>
            </article>
          )}</div>
          <ScriptReviewPanel apiRevision={apiRevision} key={draft.id} draft={draft} dirty={dirty} request={request}
            save={async () => (await persist(draft)).draft} onReviewState={setScriptReview} onBusy={setReviewRunning}
            onApply={result => accept(result as DraftResult)} />
          {awaitingScriptReview && <p className={styles.flowHint}>本版脚本已评审，请先确认采用建议或保留原稿，再进入分镜。</p>}
          <div className={styles.toolbar}>
            <button disabled={!dirty} onClick={() => void operate(async () => { await persist(draft); setMessage("脚本已保存"); })}><Save size={15} /> 保存脚本</button>
            <button className={styles.primary} disabled={Boolean(awaitingScriptReview)} onClick={() => void operate(async () => {
              const shots = draft.shots.length ? draft.shots : seedStoryboard(draft, chosen, draftAccount?.profile?.seconds);
              await persist({ ...draft, shots }); setStage("shots"); setActiveShot("");
            })}>{draft.shots.length ? "保存并打开分镜" : "从脚本生成分镜"}</button>
          </div>
        </>}
        {stage === "timeline" && shot && <TimelinePanel draft={draft} shot={shot} assets={chosen} timeline={timeline} studio={studio}
          busy={busy} dirty={dirty} selectShot={setActiveShot} moveShot={moveShot} openStudio={openStudio}
          saveOrder={() => void operate(async () => { await persist(draft); setMessage("镜头顺序已保存"); })}
          add={addTimelineVersion} fill={fillTimelineVersions} select={changeTimelineSelection} confirm={confirmTimelineSelection} assemble={assemble} />}
        {stage === "studio" && shot && draft.studio && <StudioPanel key={`studio:${draft.id}`} draft={draft} shot={shot} assets={chosen}
          mediaTasks={mediaTasks} pollTask={pollMediaTask} request={request} progress={studio} dirty={dirty} busy={busy} selectShot={setActiveShot}
          editSceneShot={update => edit({ ...draft, shots: draft.shots.map(item => item.id === update.id ? update : item) })}
          runShot={runStudioShot}
          edit={config => edit({ ...draft, studio: config })}
          save={() => void operate(async () => { await persist(draft); setMessage("制作设置已保存"); })}
          run={runStudio} runRemaining={completeStudio} selectVersion={useStudioShot} />}
        <SkillHistory key={`skills:${draft.id}`} scope={draft.id} request={request} refresh={draft.revision} />
        {stage === "shots" && shot && <>
          <div className={styles.timeline} role="group" aria-label="镜头顺序">{draft.shots.map((item, index) =>
            <button key={item.id} aria-pressed={shot.id === item.id} onClick={() => setActiveShot(item.id)}>
              镜头 {index + 1} · {item.seconds} 秒 {previews.includes(item.id) && !dirty ? "✓" : ""}
            </button>)}</div>
          <div className={styles.grid}>
            <div className={styles.stack}>
              <div className={styles.actions}>
                <button aria-label="前移镜头" disabled={draft.shots[0].id === shot.id} onClick={() => moveShot(-1)}><ArrowUp size={15} /></button>
                <button aria-label="后移镜头" disabled={draft.shots.at(-1)?.id === shot.id} onClick={() => moveShot(1)}><ArrowDown size={15} /></button>
                <button disabled={draft.shots.length >= 8} onClick={() => {
                  const id = crypto.randomUUID(); edit({ ...draft, shots: [...draft.shots, { ...shot, id }] }); setActiveShot(id);
                }}><Plus size={15} /> 复制为新镜头</button>
                <button disabled={draft.shots.length <= 1} onClick={() => {
                  edit({ ...draft, shots: draft.shots.filter(item => item.id !== shot.id) }); setActiveShot("");
                }}>移除镜头</button>
              </div>
              <div className={styles.form}>
                <label className={styles.field}>脚本段落<select value={shot.beat} onChange={event => updateShot({ beat: Number(event.target.value) })}>
                  {playbooks[draft.format].stages.map((label, index) => <option value={index} key={label}>{label}</option>)}
                </select></label>
                <label className={styles.field}>镜头时长（秒）<input type="number" min={1} max={15} value={shot.seconds || ""}
                  onChange={event => updateShot({ seconds: Number(event.target.value) })} /></label>
                <label className={styles.field}>构图<select value={shot.framing} onChange={event => updateShot({ framing: event.target.value as Shot["framing"] })}>
                  <option value="fit">完整保留</option><option value="crop">居中裁切</option><option value="blur">模糊背景</option>
                </select></label>
                <label className={styles.field}>画面素材<select value={shot.assetId} onChange={event => {
                  const media = images.find(asset => asset.id === event.target.value);
                  updateShot({ assetId: event.target.value, refs: [...new Set([event.target.value, ...shot.refs])],
                    sourceStart: 0, keepAudio: false, ...(media && isClipAsset(media.role) && { seconds: Math.min(shot.seconds, Math.max(1, Math.floor(media.duration ?? 1))) }) });
                }}>{images.map(asset => <option value={asset.id} key={asset.id}>{asset.name}</option>)}</select></label>
              </div>
              {voices.length > 0 && <label className={styles.field}>本镜配音<select value={shot.voiceId ?? ""}
                onChange={event => updateShot({ voiceId: event.target.value || undefined })}>
                <option value="">无单独配音</option>{voices.map(voice => <option key={voice.id} value={voice.id}>{voice.name}</option>)}
              </select></label>}
              {shotMedia && isClipAsset(shotMedia.role) && <div className={styles.form}>
                <label className={styles.field}>实拍起点（秒）<input type="number" min={0} step={0.01} value={shot.sourceStart ?? 0}
                  onChange={event => updateShot({ sourceStart: Number(event.target.value) })} /></label>
                <label className={styles.inlineField}><input type="checkbox" checked={Boolean(shot.keepAudio)} disabled={!shotMedia.audio}
                  onChange={event => updateShot({ keepAudio: event.target.checked })} /> 保留实拍原声</label>
                <p>源片 {shotMedia.duration?.toFixed(2)} 秒，镜头时长决定截取终点。</p>
              </div>}
              <label className={styles.field}>镜头画面指令<textarea maxLength={600} value={shot.direction} onChange={event => updateShot({ direction: event.target.value })} /></label>
              <label className={styles.inlineField}><input type="checkbox" checked={Boolean(shot.dialogue)} onChange={event =>
                updateShot({ dialogue: event.target.checked ? shotLines(shot, draft.script) : undefined })} /> 单独修改本镜台词</label>
              {shot.dialogue && <div className={styles.form}>{(["lineA", "lineB"] as const).map((line, index) =>
                <label key={line} className={styles.field}>{index === 0 ? "本镜台词 A" : "本镜台词 B"}
                  <textarea value={shot.dialogue![line]} maxLength={index === 0 ? 1400 : 600}
                    onChange={event => updateShot({ dialogue: { ...shot.dialogue!, [line]: event.target.value } })} />
                </label>)}</div>}
              <h3>本镜使用的素材</h3>
              <div className={styles.references}>{images.map(asset => <label key={asset.id}>
                <input type="checkbox" disabled={asset.id === shot.assetId} checked={shot.refs.includes(asset.id)} onChange={event => updateShot({
                  refs: event.target.checked ? [...shot.refs, asset.id] : shot.refs.filter(id => id !== asset.id),
                })} /><span>{roles[asset.role]} · {asset.name}</span>
              </label>)}</div>
              <details><summary>查看本镜编译指令</summary><pre>{draftAccount && draftDossier && shotPrompt(draft, shot, draftAccount, draftDossier, chosen)}</pre></details>
              <div className={styles.toolbar}>
                <button disabled={!dirty} onClick={() => void operate(async () => { await persist(draft); setMessage("分镜已保存"); })}><Save size={15} /> 保存分镜</button>
                <button className={styles.primary} onClick={() => showShot(shot.id)}><Play size={15} /> 模拟预览本镜</button>
              </div>
            </div>
            <div className={styles.stack}>
              <ShotAssistant key={`${draft.id}:${draft.revision}:${shot.id}`} draft={draft} shot={shot} busy={busy} dirty={dirty}
                request={request} open={assistantTarget === shot.id} onTarget={id => { setAssistantTarget(id); setActiveShot(id); }} onApply={result => {
                  accept(result as DraftResult);
                  setMessage("已修改当前分镜。可重新生成预览或更新剪辑版本。");
                }} />
              <h3>镜头预览</h3>
              {previews.includes(shot.id) && !dirty
                ? <video aria-label="镜头模拟预览" className={styles.video} controls preload="metadata"
                    src={`${endpoint}?draft=${draft.id}&shot=${shot.id}&revision=${draft.revision}`} />
                : <div className={styles.emptyPreview}><Film size={24} /><p>保存并模拟预览后，可在这里播放本镜。</p></div>}
              <p>{shotLines(shot, draft.script).lineA}</p><p>{shotLines(shot, draft.script).lineB}</p>
            </div>
          </div>
          <div className={styles.toolbar}>
            <button type="button" className={styles.primary} onClick={continueToTimeline}>继续到剪辑与送审</button>
            <span>{draft.shots.length} 镜 · {total} 秒 · 已预览 {dirty ? "待保存" : `${previews.length}/${draft.shots.length}`}</span>
            <button onClick={() => void operate(async () => {
              const current = dirty ? (await persist(draft)).draft : draft;
              let result = { previews };
              for (const item of current.shots) {
                result = await request<{ previews: string[] }>({ action: "render-shot", id: current.id, revision: current.revision, shotId: item.id });
                setPreviews(result.previews);
              }
              setMessage("全部镜头已模拟预览");
            })}>模拟预览全部镜头</button>
          </div>
        </>}
      </fieldset>
    </section>}
  </div>;
}

function shotPrompt(draft: Production, shot: Shot, account: Account, dossier: Dossier, assets: Asset[]) {
  const selected = assets.filter(asset => shot.refs.includes(asset.id) || asset.role === "pacing");
  const product = assets.find(asset => asset.role === "product");
  if (product && !selected.some(asset => asset.role === "product")) selected.unshift(product);
  const compiled = compilePrompt(account, dossier, draft.format, selected, shot.seconds, 1);
  const { lineA, lineB } = shotLines(shot, draft.script);
  const presenter = selected.find(asset => asset.role === "presenter");
  const scene = selected.find(asset => asset.role === "scene");
  const plan = parseMarketingPlan({ title: draft.title, ratio: "9:16", formatId: draft.format,
    product: `${dossier.name} · ${dossier.facts}`,
    character: presenter?.name || draft.inputs.presenter || draft.inputs.lead || draft.inputs.actorA || "",
    scene: draft.inputs.setting || scene?.name || "",
    shots: [{ i: 1, shot: shot.direction, prompt: shot.direction }],
  });
  return [compiled.prompt, `画面 · ${shot.direction}`, ...[lineA, lineB].filter(Boolean),
    "", "Atlas Marketing Studio · 首帧编辑指令",
    buildShotImageEditPrompt(plan, plan.shots[0], Boolean(product), Boolean(presenter)),
  ].join("\n");
}
