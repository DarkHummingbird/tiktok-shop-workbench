// Legacy projects may carry both a platform id and a custom endpoint.
// Never silently send an old key to a different provider.
export function retiredProvider(name?: string, baseUrl?: string) {
  if (typeof name === "string" && /^(atlas([ ._-]?cloud)?|fal([ ._-]?ai)?|replicate)$/i.test(name.trim())) return true;
  if (!baseUrl) return false;
  try {
    const host = new URL(baseUrl).hostname.replace(/\.$/, "");
    return /(^|\.)(atlascloud\.ai|fal\.ai|fal\.run|replicate\.com)$/.test(host);
  } catch { return false; }
}

export function requireActiveProvider(name?: string, baseUrl?: string) {
  if (retiredProvider(name, baseUrl)) throw new Error("该平台已停用，请在 Shop 的「API 与模型」中选择可用平台");
}
