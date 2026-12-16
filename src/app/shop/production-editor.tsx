"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { StoryAuditPanel } from "./story-audit-panel";
import { DirectionEditor } from "./direction-editor";
import { shotIssues } from "@/lib/commerce/shot-check";
import { ReferencePlayer } from "./reference-player";
import { NarrationImport } from "./narration-import";
import { CropControl, SourcePreview } from "./clip-controls";
import Image from "next/image";
import { ArrowDown, ArrowUp, Film, Play, Plus, Save, Video, Settings2 } from "lucide-react";
import { categories, compilePrompt, isClipAsset, roles, type Account, type Asset, type Dossier, type Format } from "@/lib/commerce/compiler";
import { MAX_SHOTS, beatSeconds, playbooks, referenceTiming, seedScript, seedStoryboard, shotLines, speakerNames, type Production, type Shot } from "@/lib/commerce/storyboard";
import { studioClip, unselectedStudioClips } from "@/lib/commerce/timeline";
import { defaultStudio, studioSteps, type StudioProgress, type StudioStep } from "@/lib/commerce/studio";
import type { TimelineState } from "@/lib/commerce/timeline";
import { buildShotImageEditPrompt } from "@/lib/vendor/atlas-marketing-studio/shot-image-prompts";
import { parseMarketingPlan } from "@/lib/vendor/atlas-marketing-studio/schema";
import { planTaskResume } from "@/lib/vendor/atlas-marketing-studio/resume";
import { ProjectCosts } from "./project-costs";
import { TimelinePanel } from "./timeline-panel";
import { recipes } from "./creation-home";
import { SkillHistory } from "./skill-history";
import { ShotAssistant } from "./shot-assistant";
import { syncDirectedSpeech } from "@/lib/commerce/director-plan";
import { DirectorPanel } from "./director-panel";
import { ScriptReviewPanel, type ReviewState } from "./script-review-panel";
import type { GenerationPreview } from "@/lib/commerce/generation-preview";
import { availableYuan, budgetLimits } from "@/lib/commerce/budget";
import { cny } from "@/lib/commerce/cost-estimate";
import { useConfirmMedia } from "./media-model-select";
import type { MediaChoice, ShopVideoTask, VideoGenerationSpec } from "@/lib/commerce/media-catalog";
import { StudioPanel, VideoTasks } from "./studio-panel";
import type { Job } from "@/lib/commerce/store";
import styles from "./workbench.module.css";
import { clearRecovery, editorRecoveryKey, newProjectRecoveryKey, readNewProject, hasFormContent, readRecovery, writeRecovery } from "./recovery";
import { SaveQueue } from "./save-queue";

type DraftResult = { draft: Production; pendingReview?: boolean; previews: string[]; studio: StudioProgress; timeline: TimelineState };
type Props = {
  accounts: (Account & { committed?: number })[]; dossiers: Dossier[]; assets: Asset[];
  request: <T>(body?: object | FormData, query?: string) => Promise<T>;
  uploadAsset: (body: FormData) => Promise<Asset>;
  onLibrary: (skuId: string) => void; onReview: (id: string) => Promise<void>;
  visible: boolean; switchProject: (id: string) => void; startNew: () => void;
  formId?: string; openId: string; apiRevision: number; workspaceKey: string;
  initialFormat?: Format;
  initialStage?: "script" | "shots" | "studio" | "timeline";
  initialShotId?: string; feedback?: string;
  onLocation: (id?: string, stage?: "script" | "shots" | "studio" | "timeline", shotId?: string) => void;
  imageSeed?: { skuId: string; refs: string[] };
  onDirty: (dirty: boolean) => void;
  changeAccount: (id: string) => void;
  onQuick: (draft: Production) => void;
  idea?: { skuId: string; accountId?: string; format: Format; hook: string };
};
const endpoint = "/api/shop";
type SaveState = "saved" | "dirty" | "saving" | "error";
export function ProductionEditor({ formId, changeAccount, visible, switchProject, startNew, accounts, dossiers, assets, request, uploadAsset, onLibrary, onReview, openId, apiRevision, workspaceKey, initialFormat, initialStage, initialShotId, feedback, onLocation, imageSeed, onDirty, onQuick, idea }: Props) {
  const confirmMedia = useConfirmMedia();
  const [drafts, setDrafts] = useState<Production[]>([]);
  const [draft, setDraft] = useState<Production>();
  const [sourceShot, setSourceShot] = useState("");
  const [previews, setPreviews] = useState<string[]>([]);
  const [timeline, setTimeline] = useState<TimelineState>({});
  const [mediaTasks, setMediaTasks] = useState<ShopVideoTask[]>([]);
  const [studio, setStudio] = useState<StudioProgress>({ shots: {} });
  const [dirty, setDirty] = useState(false);
  const [lengthChoice, setLengthChoice] = useState<{id:string; seconds:number}>();
  const [stage, setStage] = useState<"script" | "shots" | "studio" | "timeline">("script");
  const [accountId, setAccountId] = useState(idea?.accountId ?? accounts.find(account => account.category === dossiers.find(item => item.id === (imageSeed?.skuId ?? idea?.skuId))?.category)?.id ?? accounts[0]?.id ?? "");
  const [skuId, setSkuId] = useState(imageSeed?.skuId ?? idea?.skuId ?? "");
  const [format, setFormat] = useState<Format>(initialFormat ?? idea?.format ?? "ugc");
  const [refs, setRefs] = useState<string[]>(() => imageSeed?.refs ?? assets.filter(asset => idea && asset.skuId === idea.skuId && asset.role === "product").slice(0,1).map(asset => asset.id));
  const [cuts, setCuts] = useState<number[]>();
  const [uploadRole, setUploadRole] = useState<Asset["role"]>(initialFormat === "remake" ? "pacing" : "product");
  const [uploadFile, setUploadFile] = useState<File>();
  const [variantBatch, setVariantBatch] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [activity, setActivity] = useState("正在处理…");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [showSecondVoice, setShowSecondVoice] = useState(false);
  const [activeShot, setActiveShot] = useState("");
  const [studioStep,setStudioStep] = useState<StudioStep>("cast");
  const [reviewField, setReviewField] = useState<{ shotId:string; field:string }>();
  const [copyFailed, setCopyFailed] = useState(false);
  const [retryCopy, setRetryCopy] = useState(0);
  const [saveState, setSaveState] = useState<SaveState>("saved");
  const [title, setTitle] = useState("");
  const [creativeInputs, setCreativeInputs] = useState<Record<string, string>>({});
  const formKey = newProjectRecoveryKey(workspaceKey, formId);
  const [newRecoveryLoaded, setNewRecoveryLoaded] = useState(false);
  const locationRef = useRef("");
  const initialData = useRef({ accounts, assets, dossiers });
  const menu = useRef<HTMLDetailsElement>(null);
  const lastWrite = useRef<{ input: Production; result: DraftResult } | undefined>(undefined);
  useEffect(() => {
    if (visible && draft?.id) window.scrollTo(0, 0);
  }, [visible, stage, draft?.id]);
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
  const currentClaim = draftDossier?.evidence ? draftDossier.claims.slice(0,800).trim() : "";
  const changedFacts = draft?.creative && draftDossier && (
    draft.creative.skuFacts !== draftDossier.facts.slice(0,1400).trim() || draft.creative.sourcedClaim !== currentClaim);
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
  const needsProduct = !selected.some(asset => asset.role === "product");
  const needsPacing = format === "remake" && !pacing;
  const singleSpeaker = draft && draft.format !== "skit" && !draft.script.some(beat => beat.lineB);
  const speakers = draft && (draft.format === "skit" || draft.format === "drama")
    ? draft.studio?.cast.map(person => person.name) ?? speakerNames(draft.format, draft.inputs)
    : [];
  const canStart = !!dossier && !needsProduct && !needsPacing;
  const missingUpload = (needsProduct && !available.some(asset => asset.role === "product"))
    || (needsPacing && !available.some(asset => asset.role === "pacing"));
  const awaitingScriptReview = scriptReview?.id === draft?.id && scriptReview?.revision === draft?.revision && scriptReview?.pending;
  const targetSeconds = lengthChoice && lengthChoice.id === draft?.id ? lengthChoice.seconds : draft?.director?.seconds ?? draftAccount?.profile?.seconds;
  const total = draft?.shots.reduce((sum, shot) => sum + shot.seconds, 0) ?? 0;

  useEffect(() => { draftRef.current = draft; }, [draft]);
  // A locally saved form can be left and resumed. A browser File cannot be recovered.
  const atRisk = draft ? dirty : copyFailed || !!uploadFile;
  useEffect(() => { onDirty(atRisk); }, [atRisk, onDirty]);
  useEffect(() => {
    if (!atRisk) return;
    const protect = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", protect);
    return () => window.removeEventListener("beforeunload", protect);
  }, [atRisk]);

  useEffect(() => {
    if (openId) return;
    const { accounts, dossiers, assets } = initialData.current;
    const recovered = readNewProject(formKey);
    if (recovered) {
      setTitle(recovered.title);
      setAccountId(accounts.some(item => item.id === recovered.accountId) ? recovered.accountId : accounts[0]?.id ?? "");
      setSkuId(dossiers.some(item => item.id === recovered.skuId) ? recovered.skuId : "");
      if (Object.hasOwn(playbooks, recovered.format)) setFormat(recovered.format);
      setRefs(recovered.refs.filter(id => assets.some(asset => asset.id === id)));
      setCuts(recovered.cuts);
      setUploadRole(recovered.uploadRole);
      setCreativeInputs(recovered.inputs);
      setMessage("已恢复新建表单的本机内容，文件需要重新选择");
    }
    setNewRecoveryLoaded(true);
  }, [formKey, openId]);

  useEffect(() => {
    if (!newRecoveryLoaded || draft || openId) return;
    const value = { title, accountId, skuId, format, refs, cuts, uploadRole, inputs: creativeInputs };
    if (!hasFormContent(value)) {
      clearRecovery(formKey);
      setCopyFailed(false);
    } else {
      setCopyFailed(!writeRecovery(formKey, value));
    }
  }, [retryCopy, newRecoveryLoaded, draft, openId, formKey, title, accountId, skuId, format, refs, cuts, uploadRole, creativeInputs]);

  useEffect(() => {
    if (!draft || !dirty) return;
    setCopyFailed(!writeRecovery(editorRecoveryKey(workspaceKey, draft.id, draft.revision), draft));
  }, [retryCopy, draft, dirty, workspaceKey]);

  useEffect(() => {
    if (!draft || !dirty || saveQueue.current.pending > 0 || saveState === "error") return;
    const timer = window.setTimeout(() => {
      void persistRef.current(draft).catch(failure => setError(failure instanceof Error ? failure.message : "自动保存失败，请保留此页面"));
    }, 900);
    return () => window.clearTimeout(timer);
  }, [draft, dirty, saveState]);

  useEffect(() => {
    if (!visible) {
      locationRef.current = "";
      return;
    }
    if (!draft) {
      if (openId) return;
      if (locationRef.current !== "empty") {
        locationRef.current = "empty";
        onLocation();
      }
      return;
    }
    if (openId && draft.id !== openId) return;
    const shotId = stage === "script" ? undefined : shot?.id;
    const location = `${draft.id}:${stage}:${shotId ?? ""}`;
    if (locationRef.current === location) return;
    locationRef.current = location;
    onLocation(draft.id, stage, shotId);
  }, [draft, openId, stage, shot?.id, onLocation, visible]);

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
        // A saved studio can still be opened to check an existing task during review.
        const checkTask = initialStage === "studio" && result.draft.studio && initialShotId;
        if (result.pendingReview) setScriptReview({ id: result.draft.id, revision: result.draft.revision, pending: true });
        const resumeStage = Object.values(result.timeline).some(slot => slot.versions.length)
          ? "timeline" : result.draft.studio ? "studio" : result.draft.creative ? "script" : "shots";
        setStage(!result.draft.shots.length || (result.pendingReview && !checkTask) ? "script" : initialStage ?? resumeStage);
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
  }, [request, openId, initialStage, initialShotId, workspaceKey]);

  async function operate(work: () => Promise<void>, label = "正在处理…") {
    setBusy(true);
    setActivity(label);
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
        // A click while autosave is in flight may enqueue the same object, or a
        // newer edit from the same local base. Never advance past an external write.
        const prior = lastWrite.current;
        if (prior?.input === next) {
          setSaveState("saved");
          return prior.result;
        }
        const revision = prior?.input.id === next.id && prior.input.revision === next.revision
          ? prior.result.draft.revision : next.revision;
        const result = await request<DraftResult>({ action: "save-production", draft: { ...next, revision }, revision });
        lastWrite.current = { input: next, result };
        if (saveQueue.current.current === snapshotVersion && (!draftRef.current || draftRef.current.id === next.id)) {
          accept(result);
        } else {
          setDraft(current => current && current.id === next.id ? { ...current, revision: result.draft.revision } : current);
          setDrafts(items => [result.draft, ...items.filter(item => item.id !== result.draft.id)]);
          setSaveState("dirty");
        }
        clearRecovery(editorRecoveryKey(workspaceKey, next.id, next.revision));
        if (revision !== next.revision) clearRecovery(editorRecoveryKey(workspaceKey, next.id, revision));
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
    setDraft(draft && draft.id===next.id ? syncDirectedSpeech(draft,next) : next);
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
        title: (String(form.get("title") ?? "").trim() || `${dossier.name} · ${recipes[format].name}`).slice(0, 120), inputs, script, shots: [] });
      clearRecovery(formKey);
      changeAccount(accountId);
      setStage("script");
      setActiveShot("");
      setMessage("脚本草稿已建立");
    });
  }

  function openDraft(id: string) {
    if (menu.current) menu.current.open = false;
    switchProject(id);
  }

  function updateShot(update: Partial<Shot>) {
    if (!draft || !shot) return;
    const spec = draft.studio?.shots[shot.id];
    const studio = draft.studio && spec && update.direction !== undefined && spec.frame.notes === shot.direction
      ? { ...draft.studio, shots: { ...draft.studio.shots, [shot.id]: { ...spec, frame: { ...spec.frame, notes: update.direction } } } }
      : draft.studio;
    edit({ ...draft, studio, shots: draft.shots.map(item => item.id === shot.id ? { ...item, ...update } : item) });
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
      setSourceShot("");
      setMessage("镜头模拟预览已生成");
    });
  }

  // A visit (including a restored URL) must not create a revision or invalidate
  // previews. Commit the initial settings only on edit or explicit generation.
  function studioDefaults(project: Production) {
    if (project.studio) return project;
    const favorite = draftAccount?.profile?.presenterAssetId;
    const presenters = chosen.filter(asset => asset.role === "presenter").map(asset => asset.id);
    presenters.sort((a,b) => Number(b === favorite) - Number(a === favorite));
    return { ...project, studio: defaultStudio(project, presenters) };
  }

  function openStudio() {
    setStage("studio");
  }

  function prepareStudio(project: Production) {
    return dirty || !project.studio ? persist(studioDefaults(project)) : { draft: project, studio };
  }

  const showDetachedTasks = Boolean(draft && initialStage === "studio" && initialShotId &&
    !(stage === "studio" && shot) && (!draft.shots.length || !draft.studio || awaitingScriptReview));
  useEffect(() => {
    if (!visible || !draft?.id || (stage !== "studio" && !showDetachedTasks)) return;
    let active = true;
    request<ShopVideoTask[]>(undefined, `?mediaVideoTasks=${draft.id}`).then(tasks => {
      if (active) setMediaTasks(tasks);
    }, failure => {
      if (active) setError(failure.message);
    });
    return () => { active = false; };
  }, [draft?.id, stage, request, visible, showDetachedTasks]);

  function recordMediaTask(task: ShopVideoTask) {
    setMediaTasks(current => [task, ...current.filter(item => item.id !== task.id)]);
  }

  function attachTask(taskId: string, remoteId: string) {
    if (!draft || dirty) return;
    void operate(async () => {
      const task = await request<ShopVideoTask>({ action: "attach-media-video", id: draft.id, taskId, remoteId, confirmed: true });
      recordMediaTask(task);
      setMessage("已关联原任务，将继续查询");
    }, "正在核对原任务…");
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
    else void operate(work, "正在查询原视频任务…");
  }

  const pollRef = useRef(pollMediaTask);
  useEffect(() => { pollRef.current = pollMediaTask; });

  useEffect(() => {
    if (!visible || !draft || stage !== "studio" || dirty) return;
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
  }, [draft, stage, dirty, busy, mediaTasks, visible]);

  async function generateStudio(current: Production, step: StudioStep, shotId?: string, modelChoice?: MediaChoice, previewDigest?: string) {
    const progress = await request<StudioProgress>({ action: "render-studio",
      id: current.id, revision: current.revision, step, shotId, modelChoice, previewDigest, confirmed: true });
    setStudio(progress);
    return progress;
  }

  async function previewGeneration(current: Production, shotId: string, step: "frame" | "motion", choice: MediaChoice, videoSpec?: VideoGenerationSpec) {
    const preview = await request<GenerationPreview>({ action: "preview-generation", id: current.id,
      revision: current.revision, shotId, step, modelChoice: choice, videoSpec });
    return await confirmMedia({ choice, estimate: preview.estimate, preview }) ? preview : undefined;
  }

  async function runStudio(step: StudioStep, shotId?: string, modelChoice?: MediaChoice) {
    if (!draft) return;
    void operate(async () => {
      const current = (await prepareStudio(draft)).draft;
      const preview = modelChoice && shotId && await previewGeneration(current, shotId, "frame", modelChoice);
      if (modelChoice && !preview) return;
      await generateStudio(current, step, shotId, modelChoice, preview ? preview.digest : undefined);
      setMessage(`${modelChoice?.mode === "live" ? "" : "模拟"}${studioSteps[step].label}已更新`);
    }, `正在生成${studioSteps[step].label}…`);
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
    if (pending && (videoModel || frameModel)) {
      if (dirty) setError("请先保存修改，再核对下方原视频任务");
      else if (pending.remoteId) pollMediaTask(pending.id);
      else setError("本镜已有提交结果未知的视频任务，请先核对供应商控制台");
      return;
    }
    void operate(async () => {
      const saved = await prepareStudio(draft);
      let progress = saved.studio;
      const target = saved.draft.shots.find(item => item.id === shotId);
      if (!target) return;
      const requestFrame = !progress.shots[shotId]?.frame || Boolean(redo && frameModel);
      if (!progress.cast) progress = await generateStudio(saved.draft, "cast");
      if (frameModel || videoModel) {
        if (requestFrame) {
          const frame = frameModel && await previewGeneration(saved.draft, shotId, "frame", frameModel);
          if (frameModel && !frame) return;
          progress = await generateStudio(saved.draft, "frame", shotId, frameModel, frame?.digest);
        }
        if (videoModel) {
          const preview = await previewGeneration(saved.draft, shotId, "motion", videoModel, videoSpec);
          if (!preview) {
            if (requestFrame) setMessage("首帧已保存，视频尚未提交。");
            return;
          }
          const task = await request<ShopVideoTask>({ action: "queue-media-video", id: saved.draft.id, revision: saved.draft.revision,
            shotId, requestId: crypto.randomUUID(), modelChoice: videoModel, videoSpec, previewDigest: preview.digest, confirmed: true });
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
      const saved = await prepareStudio(draft);
      let progress = saved.studio;
      if (!progress.cast) progress = await generateStudio(saved.draft, "cast");
      for (const [index, shot] of saved.draft.shots.entries()) {
        setActivity(`正在补齐模拟预览 · 第 ${index + 1} / ${saved.draft.shots.length} 镜`);
        progress = await fillStudioShot(saved.draft, shot.id, progress);
      }
      setMessage("已补齐所有模拟制作预览");
    }, "正在准备模拟预览…");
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

  function fillTimelineVersions(useStudio=false) {
    if (!draft) return;
    void operate(async () => {
      const current = dirty ? (await persist(draft)).draft : draft;
      const fresh = await request<DraftResult>(undefined, `?draft=${current.id}`);
      let latest = fresh.timeline;
      if (fresh.draft.revision!==current.revision) throw new Error("项目已更新，请重新打开再选版");
      const ready = unselectedStudioClips(current.shots, timeline, studio);
      if (current.shots.some(item => timeline[item.id]?.selected !== latest[item.id]?.selected)
        || (useStudio && JSON.stringify(ready) !== JSON.stringify(unselectedStudioClips(current.shots, latest, fresh.studio)))) {
        setTimeline(latest);
        setStudio(fresh.studio);
        throw new Error("选版或制作结果已更新，请核对时间线后再操作");
      }
      setTimeline(latest);
      for (const shot of current.shots) {
        if (latest[shot.id]?.selected) continue;
        const clip = ready.find(item => item.shotId === shot.id);
        if (useStudio && !clip) continue;
        const asset = assets.find(item => item.id === shot.assetId);
        const source = useStudio ? {
          ...clip, sourceStart: 0, framing: "fit",
        } : {
          source:"asset", assetId:shot.assetId, sourceStart:shot.sourceStart ?? 0, framing:shot.framing,
          crop:shot.crop, voiceId:shot.voiceId, keepAudio:shot.keepAudio ?? Boolean(asset?.audio), title:"按分镜制作的版本",
        };
        const result = await request<{ timeline: TimelineState }>({
          action: "create-timeline-version", id: current.id, revision: current.revision, shotId: shot.id,
          versionId: crypto.randomUUID(), seconds: shot.seconds, select:true, ...source,
        });
        latest = result.timeline;
        setTimeline(latest);
      }
      const left = current.shots.filter(item => !latest[item.id]?.selected).length;
      setMessage(left ? `已选用制作结果。还有 ${left} 镜待选，可继续制作或用分镜原素材补齐。` : "每镜均已选版，请连播核对后送审。");
    });
  }

  function continueToTimeline() {
    if (!draft || awaitingScriptReview) return;
    if (!dirty) {
      setMessage("");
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
    const clip = studioClip(studio.shots[shotId]);
    if (!clip) return;
    const shot = draft.shots.find(item => item.id === shotId);
    if (!shot) return;
    void operate(async () => {
      const result = await request<{ timeline: TimelineState }>({
        action: "create-timeline-version", id: draft.id, revision: draft.revision, shotId,
        versionId: crypto.randomUUID(), ...clip, seconds: shot.seconds, sourceStart: 0, framing: "fit", select: true,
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
      const job = await request<Job>({ action: "assemble-production", id: current.id, revision: current.revision, timeline: true,
        expectedVersions: current.shots.map(item => timeline[item.id]?.selected) });
      await onReview(job.id);
    }, "正在合成时间线并准备送审…");
  }

  const switcher = drafts.length > 0 && <label className={styles.field}>切换项目
    <select aria-label="切换项目" disabled={busy} value={draft?.id ?? ""} onChange={event => { if (event.target.value) openDraft(event.target.value); }}>
      <option value="">选择已保存的项目</option>
      {drafts.map(item => <option value={item.id} key={item.id}>{item.title} · {accounts.find(a => a.id === item.accountId)?.name} · {dossiers.find(d => d.id === item.skuId)?.sku} · {recipes[item.format].name}</option>)}
    </select>
  </label>;
  return <div className={styles.production}>
    {!draft && openId && !error && <p role="status">正在打开项目…</p>}
    {copyFailed && (dirty || !draft) && <div className={styles.error} role="alert">
      浏览器未能保存恢复副本。请勿刷新或关闭页面，{draft ? "等草稿显示已保存。" : "先完成建稿或复制你的输入。"}
      <button type="button" onClick={() => setRetryCopy(value => value + 1)}>重试保存副本</button>
    </div>}
    {error && <p className={styles.error} role="alert">{error}</p>}
    {(busy || message) && <p className={styles.feedback} role="status" aria-live="polite">{busy ? activity : message}</p>}
    {!draft && idea && <p className={styles.callout}>创意方向 · {idea.hook}</p>}
    {!draft && !openId && <form className={styles.panel} onSubmit={start}>
      <fieldset disabled={busy} className={styles.stack}>
        <div className={styles.jobHeader}>
          <h2>准备创作资料</h2>
          <label className={styles.field}>创作玩法<select aria-label="创作玩法" value={format} onChange={event => {
            const item = event.target.value as Format;
            setFormat(item);
            if (item !== "remake") {
              setCuts(undefined);
              setRefs(refs.filter(id => assets.find(asset => asset.id === id)?.role !== "pacing"));
              if (uploadRole === "pacing") { setUploadRole("product"); setUploadFile(undefined); }
            } else if (!uploadFile) setUploadRole("pacing");
          }}>
            {(Object.keys(recipes) as Format[]).map(item => <option key={item} value={item}>{recipes[item].name}</option>)}
          </select></label>
          {switcher && <details className={styles.projectMenu}><summary>打开草稿</summary>{switcher}</details>}
        </div>
        <div className={styles.form}>
          <label className={styles.field}>账号<select aria-label="账号" value={accountId} onChange={event => {
            setAccountId(event.target.value);
            changeAccount(event.target.value);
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
            setAccountChangeNote(skuId ? "已切换商品，素材选择已重置，请重新核对创意和素材。" : "");
          }}>
            <option value="">选择 SKU</option>{dossiers.filter(item => item.category === account?.category).map(item =>
              <option key={item.id} value={item.id}>{item.name} · {item.sku}</option>)}
          </select></label>
          <label className={styles.field}>项目名称（可选）<input name="title" maxLength={120} value={title} onChange={event => setTitle(event.target.value)} /></label>
        </div>
        {accountChangeNote && <p className={styles.flowHint} role="status">{accountChangeNote}</p>}
        {dossier && <div className={styles.callout}><strong>{dossier.name}</strong><p>{dossier.facts}</p>{dossier.claims && <p>可用卖点 · {dossier.claims}</p>}</div>}
        {!dossier && <p className={styles.flowHint}>{dossiers.some(item => item.category === account?.category)
          ? "先选择商品，即可查看已核实的资料和可用素材。" : "这个账号还没有同品类商品。可切换账号，或去商品库添加。"}</p>}
        {dossier && <div className={styles.jobHeader}>
          <h3>参考素材 · 已选 {selected.length}/8</h3>
          <button type="button" className={styles.textLink} onClick={() => onLibrary(skuId)}>去商品库补资料</button>
        </div>}
        {!dossier && !dossiers.some(item => item.category === account?.category) && <div><button type="button" onClick={() => onLibrary("")}>去商品库添加商品</button></div>}
        {dossier && !canStart && <p className={styles.flowHint}>还需选择{[needsProduct && "商品原图", needsPacing && "一条 15 秒以内的参考视频"].filter(Boolean).join("和")}。{selected.length >= 8 ? "已选满，请先取消一项。" : "可勾选已有素材或直接上传。"}</p>}
        {dossier ? <details key={skuId} open={missingUpload || undefined}>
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
        <div className={styles.references}>{available.map(asset => <label key={asset.id}>
          <input type="checkbox" disabled={!refs.includes(asset.id) && (selected.length >= 8 || (asset.role === "pacing" && Boolean(pacing)))}
            checked={refs.includes(asset.id)} onChange={event => {
            setRefs(event.target.checked ? [...refs, asset.id] : refs.filter(id => id !== asset.id));
            if (asset.role === "pacing") setCuts(undefined);
          }} />
          {asset.mime.startsWith("image/") && <Image unoptimized width={42} height={42} style={{ height: 42, width: 42, objectFit: "contain" }} alt="" src={`${endpoint}?asset=${asset.id}`} />}
          <span>{roles[asset.role]} · {asset.name}</span>
        </label>)}</div>
        <div className={pacing ? styles.remakeBrief : undefined}>
          {pacing && <ReferencePlayer key={pacing.id} assetId={pacing.id} request={request} cuts={cuts} onCuts={setCuts} />}
          <div>
            <h3>{recipes[format].name}的创作要求</h3>
            <div key={`${format}-${account?.id}`} className={styles.form}>{playbooks[format].fields.map(([id, label]) => {
              const fallback = id === "presenter" ? account?.profile?.presenter : ["problem", "rewrite", "setup", "resolution"].includes(id) ? idea?.hook ?? account?.profile?.strategy : "";
              return <label key={id} className={styles.field}>{label}<textarea name={id} required maxLength={300} value={creativeInputs[id] ?? fallback}
                onChange={event => setCreativeInputs(current => ({ ...current, [id]: event.target.value }))} /></label>;
            })}</div>
          </div>
        </div>
        <div className={styles.actions}>
          <button className={styles.primary} disabled={!canStart}>建立脚本草稿</button>
          {newRecoveryLoaded && !copyFailed && <small>未完成的表单可从工作台继续填写。本地文件需上传后才能保留。</small>}
        </div>
      </fieldset>
    </form>}
    {draft && <section className={`${styles.panel} ${styles.editorPanel}`}>
      <fieldset disabled={busy || reviewRunning}>
        <div className={styles.projectBar}>
          <div className={styles.projectName}><h2>{draft.title}</h2>
            <p>{draftAccount?.name} · {draftAccount?.market}/{draftAccount?.language} · {draftDossier?.name}（{draftDossier?.sku}）· {recipes[draft.format].name}
              {draftAccount?.committed !== undefined && <> · {budgetLimits(draftAccount).capFen ? "付费预算可用约 " + cny(availableYuan(draftAccount, draftAccount.committed)) : "付费预算 ¥0 · 可免费模拟"}</>}</p>
          </div>
          <span role="status" className={saveState === "error" ? styles.error : styles.badge}>{saveState === "saving" ? "保存中" : saveState === "error" ? "保存失败，请检查修改" : dirty ? "未保存" : "已保存"}</span>
          <details ref={menu} className={styles.projectMenu}>
            <summary><Settings2 size={15} />项目菜单</summary>
            <div>{switcher}
              <button type="button" onClick={() => { if (menu.current) menu.current.open = false; startNew(); }}><Plus size={15}/>新建视频</button>
              <button type="button" onClick={() => void operate(async () => {
                if (menu.current) menu.current.open = false;
                const current = dirty ? (await persist(draft)).draft : draft;
                onQuick(current);
              })}>批量试做</button>
              <button type="button" onClick={() => void operate(async () => {
                if (menu.current) menu.current.open = false;
                const current = dirty ? (await persist(draft)).draft : draft;
                const ids = Array.from({ length: 3 }, () => crypto.randomUUID());
                const items = await request<Production[]>({ action: "create-variants", id: current.id, revision: current.revision, variantIds: ids });
                setDrafts(previous => [...items, ...previous]);
                setVariantBatch(ids);
                setMessage("已创建问题、特写、场景三个独立版本");
              })}>批量建立创意变体</button>
            </div>
          </details>
        </div>
        <ProjectCosts key={`costs:${draft.id}`} id={draft.id} request={request} />
        {changedFacts && draft.creative && draftDossier && <details className={styles.sample}>
          <summary>商品资料与创作时不同，请在送审前核对</summary>
          <p>创作时 · {draft.creative.skuFacts}　有依据的卖点 · {draft.creative.sourcedClaim || "无"}</p>
          <p>当前档案 · {draftDossier.facts}　有依据的卖点 · {currentClaim || "无"}</p>
          <p>请按最新档案核对脚本、字幕和画面。系统保留原稿，不会自动替换内容。</p>
        </details>}
        {feedback && <div className={styles.callout}><strong>退回意见</strong><p>{feedback}</p>
          {initialShotId && (draft.shots.some(item => item.id === initialShotId) ?
            <button type="button" disabled={!!awaitingScriptReview} onClick={() => { setActiveShot(initialShotId); setStage("shots"); }}>
              定位当前镜头 {draft.shots.findIndex(item => item.id === initialShotId) + 1}</button> :
            <p role="alert">原镜头已不在当前草稿，请核对送审版本，勿按旧序号直接修改。</p>)}
          <small>修改并核对选版后重新送审。原送审稿保持不变。</small></div>}
        <div className={styles.stepBar}>
          <nav className={styles.steps} aria-label="创作步骤">
            <button type="button" aria-pressed={stage === "script"} onClick={() => setStage("script")}>1. 脚本</button>
            <button type="button" aria-pressed={stage === "shots"} disabled={!draft.shots.length || Boolean(awaitingScriptReview)} onClick={() => setStage("shots")}>{stage === "studio" ? "返回分镜" : "2. 分镜与镜头"}</button>
            {stage === "studio" && <strong className={styles.badge}>2. 镜头制作</strong>}
            <button type="button" aria-pressed={stage === "timeline"} disabled={!draft.shots.length || Boolean(awaitingScriptReview)} onClick={continueToTimeline}>3. 剪辑与送审</button>
          </nav>
          {stage === "script" && <p>{awaitingScriptReview ? "请先确认本版评审" : draft.shots.length ? "已排分镜，可继续修改镜头" : "核对台词，可先评审或直接用模板排分镜"}</p>}
          {stage === "shots" && <p>已有素材可直接剪辑。需要新画面时，选择镜头再点「制作新镜头」。</p>}
          {stage === "studio" && <p>{!dirty && draft.shots.every(item => studioClip(studio.shots[item.id]))
            ? "镜头已就绪。点「3. 剪辑与送审」选用版本，再连播核对。"
            : "首次试做可点「补齐所有模拟预览」，也可逐镜制作。"}</p>}
        </div>
        {awaitingScriptReview && stage !== "script" && <p className={styles.flowHint}>本版脚本评审待确认。可查询原任务，继续剪辑前请回到「1. 脚本」处理建议。</p>}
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
        {draftDossier && <StoryAuditPanel key={`audit:${draft.id}`} draft={draft} product={draftDossier}
          dirty={dirty || saveState === "saving"} pending={Boolean(awaitingScriptReview)} request={request}
          locate={issue => {
            const field = issue.field;
            if (issue.place === "脚本") {
              setStage("script");
              if (field === "台词 B") setShowSecondVoice(true);
              requestAnimationFrame(() => {
                const row = document.getElementById("shop-beat-" + issue.index);
                row?.querySelectorAll("textarea")[field === "台词 A" ? 1 : field === "台词 B" ? 2 : 0]?.focus();
              });
            } else {
              const shotId = draft.shots[issue.index].id;
              setActiveShot(shotId);
              if (draft.studio && ["配音 A","配音 B","首帧","运镜"].includes(field)) {
                setStudioStep(field === "首帧" ? "frame" : field === "运镜" ? "motion" : "voice");
                setReviewField({shotId,field});
                setStage("studio");
              } else {
                setStage("shots");
                requestAnimationFrame(() => document.getElementById("shop-field-" + field)?.focus());
              }
            }
          }}
          confirm={(undo,preview) => void operate(async () => {
            const result = await request<DraftResult>({action:"story-repair", id:draft.id, revision:draft.revision,
              confirmed:true, undo, preview});
            if (draftRef.current?.id !== draft.id) return;
            accept(result);
            setMessage(undo ? "已撤回文字返工，原稿已恢复。" : "返工稿已保存并重新核对。请复查已选镜头是否仍适用。");
          })} />}
        {showDetachedTasks && <VideoTasks {...{ draft, mediaTasks, attachTask, dirty, busy }} pollTask={pollMediaTask} />}
        {stage === "script" && <>
          <details><summary>查看创意与商品依据</summary>
            {draft.creative && <>
              <p>{draft.creative.angle}</p><p>{draft.creative.skuFacts}</p>
              {draft.creative.sourcedClaim && <p>已填写来源的卖点 · {draft.creative.sourcedClaim}</p>}
              {draft.creative.commentTopic && <p>评论类别 · {draft.creative.commentTopic}</p>}
              <ul>{draft.creative.quotes.map(line => <li key={line}>{line}</li>)}</ul>
              {draft.creative.referenceName && <p>参考结构 · {draft.creative.referenceName} · {draft.creative.cuts?.join(" / ")}</p>}
            </>}
            <dl className={styles.briefList}>{playbooks[draft.format].fields.map(([key, label]) =>
              <div key={key}><dt>{label}</dt><dd>{draft.inputs[key]}</dd></div>)}</dl>
            {draftDossier?.facts !== draft.creative?.skuFacts && <p>{draftDossier?.facts}</p>}
            {draft.format === "remake" && chosen.filter(asset => asset.role === "pacing").map(asset =>
              <video key={asset.id} className={styles.referenceVideo} aria-label="节奏参考片" controls preload="metadata" src={`${endpoint}?asset=${asset.id}`} />)}
            <div className={styles.references}>{unboundImages.map(asset => <label key={asset.id}>
              <input type="checkbox" disabled={draft.refs.length >= 8} onChange={() => edit({ ...draft, refs: [...draft.refs, asset.id] })} />
              <span>加入本项目 · {roles[asset.role]} · {asset.name}</span>
            </label>)}</div>
          </details>
          <NarrationImport key={"import-" + draft.id} draft={draft} request={request} pending={Boolean(awaitingScriptReview)}
            apply={script => edit({ ...draft, script })} />
          {singleSpeaker && <label className={styles.inlineField}>
            <input type="checkbox" checked={showSecondVoice} onChange={event => setShowSecondVoice(event.target.checked)} />
            添加第二人台词
          </label>}
          <div className={styles.scriptGrid}>{draft.script.map((beat, index) =>
            <article id={"shop-beat-" + index} className={styles.job} key={index}>
              <h3>{playbooks[draft.format].stages[index]}</h3>
              <div className={styles.stack}>{([
                ["action", "画面动作"], ["lineA", draft.format === "skit" ? "角色 A 台词" : "主角／口播台词"],
                ["lineB", draft.format === "skit" ? "角色 B 台词" : "对手／第二人台词"],
              ] as const).map(([key, label]) => key === "lineB" && singleSpeaker && !showSecondVoice ? null : <label key={key} className={styles.field}>{label}
                {key !== "action" && speakers[key === "lineA" ? 0 : 1] && <strong>{speakers[key === "lineA" ? 0 : 1]}</strong>}
                <textarea aria-label={`${playbooks[draft.format].stages[index]} · ${label}`} value={beat[key]} maxLength={key === "lineA" ? 1400 : 600}
                  onChange={event => edit({ ...draft, script: draft.script.map((item, i) => i === index ? { ...item, [key]: event.target.value } : item) })} />
              </label>)}</div>
            </article>
          )}</div>
          {!draft.shots.length && <div className={styles.actions} role="group" aria-label="目标片长">
            <strong>目标片长</strong>
            <button type="button" aria-pressed={lengthChoice?.id !== draft.id} onClick={() => setLengthChoice(undefined)}>
              {draft.director ? `已选 · ${draft.director.seconds} 秒` : draftAccount?.profile?.seconds ? `账号默认 · ${draftAccount.profile.seconds} 秒` : "按脚本节奏"}</button>
            {[30, 60, 90].map(seconds => <button type="button" key={seconds}
              aria-pressed={lengthChoice?.id === draft.id && lengthChoice.seconds === seconds}
              onClick={() => setLengthChoice({id:draft.id,seconds})}>{seconds} 秒</button>)}
            {draft.format === "remake" && <small>{referenceTiming(draft.inputs)
              ? "模板按参考时间比例分配开场、中段和收尾，预计各 " + beatSeconds(draft, targetSeconds).join(" / ") + " 秒。"
              : "未识别到从 0 秒起连续的三个时段，模板将按默认节奏分配。"}参考视频不会混入成片。</small>}
            <small>生成分镜后可逐镜调整画面与对白。</small>
          </div>}
          {!draft.shots.length && <DirectorPanel key={draft.id+"-"+draft.revision+"-"+targetSeconds}
            draft={draft} request={request} operate={operate} seconds={targetSeconds ?? 15}
            sparse={(draftDossier?.facts.split(/[，。；、,;\n]/).filter(x=>x.trim()).length ?? 0)<4}
            pending={Boolean(awaitingScriptReview)} dirty={dirty || saveState==="saving"}
            reviewed={scriptReview?.id===draft.id && scriptReview.revision===draft.revision && !scriptReview.pending}
            confirm={async ticket=>{
              const result=await request<DraftResult>({action:"confirm-director",id:draft.id,revision:draft.revision,ticket,confirmed:true});
              accept(result);
              if(result.draft.shots.length){setStage("shots");setActiveShot("");}
              else setMessage("脚本已保存。请评审当前脚本，确认后再排分镜。");
            }} />}
          <ScriptReviewPanel key={"review-" + draft.id} draft={draft} dirty={dirty} request={request}
            save={async () => (await persist(draft)).draft} onReviewState={setScriptReview} onBusy={setReviewRunning}
            onApply={result => accept(result as DraftResult)} />
          <div className={styles.toolbar}>
            {dirty && <button onClick={() => void operate(async () => { await persist(draft); setMessage("脚本已保存"); })}><Save size={15} /> 保存脚本</button>}
            <button className={styles.primary} disabled={Boolean(awaitingScriptReview)} onClick={() => void operate(async () => {
              const shots = draft.shots.length ? draft.shots : seedStoryboard(draft, chosen, targetSeconds);
              if (dirty || !draft.shots.length) await persist({ ...draft, shots });
              setStage("shots");
              if (!draft.shots.length) setActiveShot("");
            })}>{draft.shots.length ? (dirty ? "保存并打开分镜" : "继续编辑分镜") : draft.director ? "使用模板分镜" : "从脚本生成分镜"}</button>
          </div>
        </>}
        {stage === "timeline" && shot && <TimelinePanel initialTarget={feedback ? initialShotId : undefined} operate={operate} update={setTimeline} request={request} draft={draft} shot={shot} assets={chosen} timeline={timeline} studio={studio}
          visible={visible} busy={busy} dirty={dirty} selectShot={setActiveShot}
          saveContinuity={shots => void operate(async () => {
            await persist({ ...draft, shots });
            setMessage("接镜记录已保存。已有选版与送审稿保持不变。");
          })}
          reorder={(shots, id) => { setActiveShot(id); edit({ ...draft, shots }); }} openStudio={openStudio}
          saveOrder={() => void operate(async () => { await persist(draft); setMessage("镜头顺序已保存"); })}
          add={addTimelineVersion} fill={fillTimelineVersions} select={changeTimelineSelection} confirm={confirmTimelineSelection} assemble={assemble} />}
        {stage === "studio" && shot && <StudioPanel step={studioStep} setStep={step => { setReviewField(undefined); setStudioStep(step); }} reviewField={reviewField} dossier={draftDossier} key={`studio:${draft.id}:${apiRevision}`} draft={studioDefaults(draft)} shot={shot} assets={chosen}
          timeline={timeline} mediaTasks={mediaTasks} pollTask={pollMediaTask} attachTask={attachTask} request={request} progress={studio} dirty={dirty} busy={busy} selectShot={setActiveShot}
          editSceneShot={update => edit({ ...draft, shots: draft.shots.map(item => item.id === update.id ? update : item) })}
          runShot={runStudioShot}
          edit={config => edit({ ...draft, studio: config })}
          save={() => void operate(async () => { await persist(draft); setMessage("制作设置已保存"); })}
          run={runStudio} runRemaining={completeStudio} selectVersion={useStudioShot} />}
        {stage === "shots" && shot && <>
          <div className={styles.shotDesk}>
            <aside className={styles.shotRail}>
              <h3>分镜 · {draft.shots.length} 镜 / {total} 秒</h3>
              <DirectionEditor key={draft.id} draft={draft} change={edit} busy={busy} />
              <div className={styles.shotList} role="group" aria-label="镜头顺序">{draft.shots.map((item, index) => {
                const media = images.find(asset => asset.id === item.assetId);
                return <button key={item.id} aria-pressed={shot.id === item.id} onClick={() => setActiveShot(item.id)}>
                  {media && !isClipAsset(media.role)
                    ? <Image unoptimized src={`${endpoint}?asset=${media.id}`} width={40} height={54} alt=""/>
                    : <Film size={24}/>}
                  <span>镜头 {index + 1} · {item.seconds} 秒 {previews.includes(item.id) && !dirty ? "✓" : ""}
                    <small>{playbooks[draft.format].stages[item.beat]}</small>
                  </span>
                </button>;
              })}</div>
              <div className={styles.actions}>
                <button aria-label="前移镜头" disabled={draft.shots[0].id === shot.id} onClick={() => moveShot(-1)}><ArrowUp size={15} /></button>
                <button aria-label="后移镜头" disabled={draft.shots.at(-1)?.id === shot.id} onClick={() => moveShot(1)}><ArrowDown size={15} /></button>
                <button disabled={draft.shots.length >= MAX_SHOTS} onClick={() => {
                  const id = crypto.randomUUID(); edit({ ...draft, shots: [...draft.shots, { ...shot, id, handoff: undefined, observations: undefined }] }); setActiveShot(id);
                }}><Plus size={15} /> 复制为新镜头</button>
                <button disabled={draft.shots.length <= 1} onClick={() => {
                  edit({ ...draft, shots: draft.shots.filter(item => item.id !== shot.id) }); setActiveShot("");
                }}>移除镜头</button>
              </div>
            </aside>
            <section className={styles.shotPreview}>
              <h3>镜头 {draft.shots.indexOf(shot) + 1} · {previews.includes(shot.id) && !dirty && sourceShot !== shot.id ? "模拟预览" : "素材预览"}</h3>
              {previews.includes(shot.id) && !dirty && sourceShot !== shot.id
                ? <div className={styles.monitor}><video aria-label="镜头模拟预览" controls preload="metadata" src={`${endpoint}?draft=${draft.id}&shot=${shot.id}&revision=${draft.revision}`} /></div>
                : shotMedia && <SourcePreview key={shot.id + shotMedia.id} asset={shotMedia} framing={shot.framing} crop={shot.crop}
                    seconds={shot.seconds} offset={shot.sourceStart ?? 0} setOffset={sourceStart => updateShot({ sourceStart })} />}
              <div className={styles.actions}>
                {previews.includes(shot.id) && !dirty && sourceShot !== shot.id &&
                  <button type="button" onClick={() => setSourceShot(shot.id)}>查看原素材</button>}
                <button type="button" onClick={() => showShot(shot.id)}><Play size={15} />模拟预览本镜</button>
                <button type="button" className={styles.primary} onClick={openStudio}><Video size={15} />制作新镜头</button>
              </div>
              <p>{shotLines(shot, draft.script).lineA}</p><p>{shotLines(shot, draft.script).lineB}</p>
              <small>模拟预览仅供检查构图和节奏，不会替换剪辑选版。</small>
            </section>
            <div className={styles.shotControls}>
              <div className={styles.jobHeader}><h3>画面与台词</h3>
                <button disabled={!dirty} onClick={() => void operate(async () => { await persist(draft); setMessage("分镜已保存"); })}><Save size={15} /> 保存分镜</button>
              </div>
              <div className={styles.form}>
                <label className={styles.field}>脚本段落<select value={shot.beat} onChange={event => updateShot({ beat: Number(event.target.value) })}>
                  {playbooks[draft.format].stages.map((label, index) => <option value={index} key={label}>{label}</option>)}
                </select></label>
                <label className={styles.field}>镜头时长（秒）<input type="number" min={1} max={15} value={shot.seconds || ""}
                  onChange={event => updateShot({ seconds: Number(event.target.value) })} /></label>
                <label className={styles.field}>构图<select value={shot.framing} onChange={event => updateShot({ framing: event.target.value as Shot["framing"], crop: undefined })}>
                  <option value="fit">完整保留</option><option value="crop">竖屏裁切</option><option value="blur">模糊背景</option>
                </select></label>
                <label className={styles.field}>画面素材<select value={shot.assetId} onChange={event => {
                  const media = images.find(asset => asset.id === event.target.value);
                  updateShot({ assetId: event.target.value, refs: [...new Set([event.target.value, ...shot.refs])],
                    sourceStart: 0, crop: undefined, keepAudio: false, ...(media && isClipAsset(media.role) && { seconds: Math.min(shot.seconds, Math.max(1, Math.floor(media.duration ?? 1))) }) });
                }}>{images.map(asset => <option value={asset.id} key={asset.id}>{asset.name}</option>)}</select></label>
              </div>
              {shot.framing === "crop" && <CropControl crop={shot.crop} change={crop => updateShot({ crop })} />}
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
              <label className={styles.field}>预期结尾（可选）<input id="shop-field-预期结尾" value={shot.plannedEnd ?? ""} placeholder="例如，瓶盖已放桌上，右手持瓶" maxLength={240}
                onChange={event => updateShot({ plannedEnd: event.target.value })} /></label>
              <label className={styles.field}>镜头画面指令<textarea id="shop-field-画面" maxLength={600} value={shot.direction} onChange={event => updateShot({ direction: event.target.value })} /></label>
              {draftDossier && shotIssues(draft, shot, draftDossier).map(issue =>
                <p role="alert" key={issue} className={styles.callout}>制作前需核对 · {issue}</p>)}
              <label className={styles.inlineField}><input type="checkbox" checked={Boolean(shot.dialogue)} onChange={event =>
                updateShot({ dialogue: event.target.checked ? shotLines(shot, draft.script) : undefined })} /> 单独修改本镜台词</label>
              {shot.dialogue && <div className={styles.form}>{(["lineA", "lineB"] as const).map((line, index) =>
                <label key={line} className={styles.field}>{index === 0 ? "本镜台词 A" : "本镜台词 B"}
                  <textarea id={"shop-field-台词 " + (index ? "B" : "A")} value={shot.dialogue![line]} maxLength={index === 0 ? 1400 : 600}
                    onChange={event => updateShot({ dialogue: { ...shot.dialogue!, [line]: event.target.value } })} />
                </label>)}</div>}
              <details><summary>本镜使用的素材 · {shot.refs.length}</summary>
              <div className={styles.references}>{images.map(asset => <label key={asset.id}>
                <input type="checkbox" disabled={asset.id === shot.assetId} checked={shot.refs.includes(asset.id)} onChange={event => updateShot({
                  refs: event.target.checked ? [...shot.refs, asset.id] : shot.refs.filter(id => id !== asset.id),
                })} /><span>{roles[asset.role]} · {asset.name}</span>
              </label>)}</div>
              </details>
              <details><summary>查看创作依据与首帧策划（提交前另行核对）</summary><pre>{draftAccount && draftDossier && shotPrompt(draft, shot, draftAccount, draftDossier, chosen)}</pre></details>
              <ShotAssistant key={`${draft.id}:${draft.revision}:${shot.id}`} draft={draft} shot={shot} busy={busy} dirty={dirty}
                request={request} open={assistantTarget === shot.id} onTarget={id => { setAssistantTarget(id); setActiveShot(id); }} onApply={result => {
                  accept(result as DraftResult);
                  setMessage("已修改当前分镜。可重新生成预览或更新剪辑版本。");
                }} />
            </div>
          </div>
          <div className={styles.toolbar}>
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
        <SkillHistory key={`skills:${draft.id}`} scope={draft.id} request={request} refresh={draft.revision} />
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
