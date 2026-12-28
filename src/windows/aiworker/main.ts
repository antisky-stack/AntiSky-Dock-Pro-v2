/**
 * Disposable On-Demand AI Depth Worker (0 MB idle RAM!).
 * Spawned hidden ONLY when an uncached image needs AI segmentation, saves PNG mask to disk cache,
 * emits completion, and is automatically destroyed by Rust 35 seconds after idle.
 */
import {
  aiWorkerJobDone,
  aiWorkerReady,
  safeListen,
  saveDepthMaskCache,
  type AiDepthJob,
} from "../../core/tauri-bridge";

let mpScriptPromise: Promise<boolean> | null = null;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let mpSeg: any = null;

function loadMediaPipeOnce(): Promise<boolean> {
  if (mpScriptPromise) return mpScriptPromise;
  mpScriptPromise = new Promise((resolve) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    if ((window as any).SelfieSegmentation) {
      resolve(true);
      return;
    }
    const s = document.createElement("script");
    s.src = "https://cdn.jsdelivr.net/npm/@mediapipe/selfie_segmentation@0.1.1675465747/selfie_segmentation.js";
    s.crossOrigin = "anonymous";
    s.onload = () => resolve(true);
    s.onerror = () => resolve(false);
    document.head.appendChild(s);
  });
  return mpScriptPromise;
}

function loadImg(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const im = new Image();
    im.onload = () => resolve(im.naturalWidth > 16 ? im : null);
    im.onerror = () => resolve(null);
    im.src = src;
  });
}

async function runMediaPipe(img: HTMLImageElement, refined: boolean): Promise<HTMLCanvasElement | null> {
  const ok = await loadMediaPipeOnce();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const Ctor = (window as any).SelfieSegmentation;
  if (!ok || !Ctor) return null;

  const bw = img.naturalWidth;
  const bh = img.naturalHeight;
  let resolveMask: ((m: CanvasImageSource) => void) | null = null;
  if (!mpSeg) {
    mpSeg = new Ctor({
      locateFile: (f: string) =>
        `https://cdn.jsdelivr.net/npm/@mediapipe/selfie_segmentation@0.1.1675465747/${f}`,
    });
    mpSeg.setOptions({ modelSelection: 0 });
  }
  mpSeg.onResults((r: { segmentationMask: CanvasImageSource }) => {
    if (resolveMask) {
      const fn = resolveMask;
      resolveMask = null;
      fn(r.segmentationMask);
    }
  });

  const small = document.createElement("canvas");
  small.width = 512;
  small.height = Math.max(1, Math.round((512 * bh) / bw));
  small.getContext("2d")!.drawImage(img, 0, 0, small.width, small.height);

  const mask = await new Promise<CanvasImageSource>((res, rej) => {
    resolveMask = res;
    mpSeg.send({ image: small }).catch(rej);
  });
  small.width = 0;

  const out = document.createElement("canvas");
  out.width = Math.min(1920, bw);
  out.height = Math.max(1, Math.round((out.width * bh) / bw));
  const o = out.getContext("2d")!;
  o.drawImage(img, 0, 0, out.width, out.height);
  o.globalCompositeOperation = "destination-in";
  if (refined) o.filter = "contrast(1.35)";
  o.drawImage(mask, 0, 0, out.width, out.height);
  return out;
}

async function runIsnetPro(img: HTMLImageElement, job: AiDepthJob): Promise<HTMLCanvasElement | null> {
  const mod = await import("@imgly/background-removal");
  const bw = img.naturalWidth;
  const bh = img.naturalHeight;
  const hasWebGpu = "gpu" in navigator;
  const strong = !job.lowEnd && hasWebGpu && (navigator.hardwareConcurrency || 4) >= 8;
  const useHigh = !job.forLiveWidget || strong;
  const maxSide = useHigh ? 1280 : 768;
  const sc = Math.min(1, maxSide / Math.max(bw, bh));
  const prep = document.createElement("canvas");
  prep.width = Math.max(16, Math.round(bw * sc));
  prep.height = Math.max(16, Math.round(bh * sc));
  prep.getContext("2d")!.drawImage(img, 0, 0, prep.width, prep.height);

  const blob = await new Promise<Blob | null>((r) => prep.toBlob((b) => r(b), "image/png"));
  prep.width = 0;
  if (!blob) return null;

  const cfg = (device: "gpu" | "cpu", model: "isnet_fp16" | "isnet_quint8") => ({
    model,
    device,
    proxyToWorker: true,
    output: { format: "image/png" as const, quality: 0.92 },
  });

  let outBlob: Blob;
  try {
    outBlob = await mod.removeBackground(blob, cfg(hasWebGpu ? "gpu" : "cpu", useHigh ? "isnet_fp16" : "isnet_quint8"));
  } catch {
    outBlob = await mod.removeBackground(blob, cfg("cpu", "isnet_quint8"));
  }

  const url = URL.createObjectURL(outBlob);
  try {
    const resImg = await loadImg(url);
    if (!resImg) return null;
    const out = document.createElement("canvas");
    out.width = Math.min(useHigh ? 1920 : 1280, bw);
    out.height = Math.max(1, Math.round((out.width * bh) / bw));
    out.getContext("2d")!.drawImage(resImg, 0, 0, out.width, out.height);
    return out;
  } finally {
    URL.revokeObjectURL(url);
  }
}

void safeListen<AiDepthJob>("ai-worker:job", async (job) => {
  try {
    const img = await loadImg(job.dataUrl);
    if (!img) {
      await aiWorkerJobDone(job.key, false, "load-failed");
      return;
    }
    const canvas =
      job.mode === "pro"
        ? await runIsnetPro(img, job)
        : await runMediaPipe(img, job.mode === "refined");
    if (!canvas) {
      await aiWorkerJobDone(job.key, false, "empty");
      return;
    }
    const pngUrl = canvas.toDataURL("image/png");
    canvas.width = 0;
    await saveDepthMaskCache(job.key, pngUrl);
    await aiWorkerJobDone(job.key, true, job.mode);
  } catch {
    await aiWorkerJobDone(job.key, false, "error");
  }
});

void aiWorkerReady();
