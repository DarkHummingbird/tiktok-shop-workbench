"use client";

import Image from "next/image";
import { ImagePlus, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { productPhotoBytes, productPhotoCount, type Asset } from "@/lib/commerce/compiler";
import styles from "./workbench.module.css";

const keyOf = (file: File) => [file.name, file.size, file.lastModified].join(":");

export function PendingPhoto({ file }: { file: File }) {
  const ref = useRef<HTMLImageElement>(null);
  useEffect(() => {
    const url = URL.createObjectURL(file);
    if (ref.current) ref.current.src = url;
    return () => URL.revokeObjectURL(url);
  }, [file]);
  // Local files are previewed before they have a server URL.
  // eslint-disable-next-line @next/next/no-img-element
  return <img ref={ref} alt={file.name} width={84} height={84} />;
}

export function ProductPhotos({ assets, files, change, busy }: {
  assets: Asset[]; files: File[]; change: (files: File[]) => void; busy: boolean;
}) {
  const picker = useRef<HTMLInputElement>(null);
  const [error, setError] = useState("");
  const [drag, setDrag] = useState(false);
  function add(list: FileList | null) {
    if (!list?.length || busy) return;
    const next = [...files];
    for (const file of Array.from(list)) {
      if (!file.size || (!/\.(png|jpe?g)$/i.test(file.name) && !["image/png","image/jpeg"].includes(file.type))) {
        setError(file.name + " 无法添加。请选择非空的 PNG 或 JPEG 图片。");
        return;
      }
      if (!next.some(item => keyOf(item) === keyOf(file))) next.push(file);
    }
    if (next.length > productPhotoCount || next.reduce((n, f) => n + f.size, 0) > productPhotoBytes) {
      setError("本次选择未添加，请分批保存。每批最多 " + productPhotoCount + " 张、合计 32 MB。");
      return;
    }
    setError(next.length === files.length ? "图片已在待保存列表中。" : "");
    change(next);
  }
  return <div className={styles.productPhotos}>
    <div className={styles.photoDrop} data-drag={drag}
      onDragOver={e => { e.preventDefault(); setDrag(true); }}
      onDragLeave={() => setDrag(false)}
      onDrop={e => { e.preventDefault(); setDrag(false); add(e.dataTransfer.files); }}>
      <input hidden ref={picker} type="file" aria-label="本地商品原图" multiple accept="image/png,image/jpeg"
        disabled={busy} onChange={e => { add(e.target.files); e.target.value = ""; }} />
      <button type="button" disabled={busy} onClick={() => picker.current?.click()}><ImagePlus size={18} />上传商品原图</button>
      <div><strong>也可把照片拖到这里</strong>
        <p>支持白底图或实拍图，无需商品链接。PNG / JPEG，每批最多 {productPhotoCount} 张，共 32 MB。</p></div>
    </div>
    {error && <p role="alert" className={styles.error}>{error}</p>}
    {!!files.length && <p role="status">待保存 {files.length} 张 · 点击「保存商品」后自动关联商品并存入素材库。</p>}
    {!!(assets.length || files.length) && <div className={styles.photoStrip}>
      {files.map(f => <div key={keyOf(f)} title={f.name}>
        <PendingPhoto file={f} /><span>待保存</span>
        <button type="button" aria-label={"移除待保存图片 " + f.name} disabled={busy}
          onClick={() => { setError(""); change(files.filter(item => item !== f)); }}><X size={14} /></button>
      </div>)}
      {assets.map(a => <a key={a.id} href={"/api/shop?asset=" + a.id} target="_blank" rel="noreferrer" title={a.name}>
        <Image unoptimized src={"/api/shop?asset=" + a.id} alt={a.name} width={84} height={84} /><span>已入库</span>
      </a>)}
    </div>}
  </div>;
}
