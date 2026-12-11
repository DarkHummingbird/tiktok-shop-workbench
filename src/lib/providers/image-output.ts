import type { AIProvider, ImageOptions } from "./types";

export async function generateFirstImage(provider: Pick<AIProvider, "generateImage">, options: ImageOptions) {
  const result = await provider.generateImage(options);
  const image = result.imageUrls?.[0];
  if (!image) throw new Error("生图未返回图片");
  return image;
}
