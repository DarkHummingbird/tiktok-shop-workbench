"use client";

import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useT } from "@/lib/i18n";
import { useSettingsStore } from "@/lib/stores/settings-store";
import {
  ASPECT_RATIO_OPTIONS,
  RESOLUTION_OPTIONS,
} from "@/lib/gen-params";

const labelOf = (opts: { value: string; label: string }[], v: string) =>
  opts.find((o) => o.value === v)?.label ?? v;

/** numeric input: empty = undefined (use platform default), otherwise parse as number */
function NumberField({
  label,
  value,
  onChange,
  placeholder,
  step,
}: {
  label: string;
  value: number | undefined;
  onChange: (v: number | undefined) => void;
  placeholder?: string;
  step?: string;
}) {
  return (
    <div className="space-y-1.5">
      <Label className="text-xs text-muted-foreground">{label}</Label>
      <Input
        type="number"
        step={step}
        value={value ?? ""}
        onChange={(e) => onChange(e.target.value === "" ? undefined : Number(e.target.value))}
        placeholder={placeholder}
        className="font-mono text-xs"
      />
    </div>
  );
}

export function GenerationSettings() {
  const t = useT("generationSettings");
  const {
    imageParams,
    videoParams,
    setImageParams,
    setVideoParams,
  } = useSettingsStore();

  // aspect ratio options: reuse values from gen-params, labels via i18n (consistent with "default settings" on the settings page)
  const ASPECT_KEY: Record<string, string> = { "9:16": "aspect916", "16:9": "aspect169", "1:1": "aspect11" };
  const ASPECT_OPTIONS = ASPECT_RATIO_OPTIONS.map((o) => ({ value: o.value, label: t(ASPECT_KEY[o.value] ?? o.value) }));

  return (
    <>
      {/* generation params */}
      <Card className="glass-card">
        <CardContent className="p-5 space-y-5">
          <div>
            <h3 className="font-semibold text-sm">{t("genParamsTitle")}</h3>
            <p className="text-xs text-muted-foreground mt-0.5">{t("genParamsDesc")}</p>
          </div>

          {/* image params */}
          <div className="space-y-3">
            <p className="text-xs font-medium">{t("imageSection")}</p>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              <div className="space-y-1.5">
                <Label className="text-xs text-muted-foreground">{t("aspectRatio")}</Label>
                <Select value={imageParams.aspectRatio} onValueChange={(v) => setImageParams({ ...imageParams, aspectRatio: (v ?? "9:16") as typeof imageParams.aspectRatio })}>
                  <SelectTrigger className="w-full">
                    <SelectValue>{(value: string) => labelOf(ASPECT_OPTIONS, value)}</SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {ASPECT_OPTIONS.map((o) => (<SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>))}
                  </SelectContent>
                </Select>
              </div>
              <NumberField label={t("count")} value={imageParams.count} onChange={(v) => setImageParams({ ...imageParams, count: v ?? 1 })} placeholder="1" />
              <NumberField label={t("steps")} value={imageParams.steps} onChange={(v) => setImageParams({ ...imageParams, steps: v })} placeholder={t("platformDefault")} />
              <NumberField label={t("guidanceScale")} value={imageParams.guidanceScale} onChange={(v) => setImageParams({ ...imageParams, guidanceScale: v })} step="0.1" placeholder={t("platformDefault")} />
              <NumberField label={t("seed")} value={imageParams.seed} onChange={(v) => setImageParams({ ...imageParams, seed: v })} placeholder={t("seedPlaceholder")} />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs text-muted-foreground">{t("negativePrompt")}</Label>
              <Textarea value={imageParams.negativePrompt ?? ""} onChange={(e) => setImageParams({ ...imageParams, negativePrompt: e.target.value || undefined })} rows={2} placeholder={t("imageNegativePlaceholder")} className="text-xs resize-none" />
            </div>
          </div>

          {/* video params */}
          <div className="space-y-3 pt-2 border-t border-border/50">
            <p className="text-xs font-medium">{t("videoSection")}</p>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              <div className="space-y-1.5">
                <Label className="text-xs text-muted-foreground">{t("aspectRatio")}</Label>
                <Select value={videoParams.aspectRatio} onValueChange={(v) => setVideoParams({ ...videoParams, aspectRatio: (v ?? "9:16") as typeof videoParams.aspectRatio })}>
                  <SelectTrigger className="w-full">
                    <SelectValue>{(value: string) => labelOf(ASPECT_OPTIONS, value)}</SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {ASPECT_OPTIONS.map((o) => (<SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs text-muted-foreground">{t("resolution")}</Label>
                <Select value={videoParams.resolution} onValueChange={(v) => setVideoParams({ ...videoParams, resolution: (v ?? "1080p") as typeof videoParams.resolution })}>
                  <SelectTrigger className="w-full">
                    <SelectValue>{(value: string) => labelOf(RESOLUTION_OPTIONS, value)}</SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {RESOLUTION_OPTIONS.map((o) => (<SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs text-muted-foreground">{t("openaiVideoSize")}</Label>
                <Input value={videoParams.openaiSize ?? ""} onChange={(e) => setVideoParams({ ...videoParams, openaiSize: e.target.value })} placeholder={t("openaiVideoSizePlaceholder")} className="font-mono text-xs" />
              </div>
              <NumberField label={t("duration")} value={videoParams.duration} onChange={(v) => setVideoParams({ ...videoParams, duration: v })} placeholder="5" />
              <NumberField label={t("fps")} value={videoParams.fps} onChange={(v) => setVideoParams({ ...videoParams, fps: v })} placeholder={t("platformDefault")} />
              <NumberField label={t("motionStrength")} value={videoParams.motionStrength} onChange={(v) => setVideoParams({ ...videoParams, motionStrength: v })} step="0.1" placeholder={t("platformDefault")} />
              <NumberField label={t("seed")} value={videoParams.seed} onChange={(v) => setVideoParams({ ...videoParams, seed: v })} placeholder={t("seedPlaceholder")} />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs text-muted-foreground">{t("negativePrompt")}</Label>
              <Textarea value={videoParams.negativePrompt ?? ""} onChange={(e) => setVideoParams({ ...videoParams, negativePrompt: e.target.value || undefined })} rows={2} placeholder={t("videoNegativePlaceholder")} className="text-xs resize-none" />
            </div>
          </div>
        </CardContent>
      </Card>
    </>
  );
}
