/* eslint-disable @typescript-eslint/no-explicit-any */
import { getAi, keyFor } from "./aikeys";
import { readAssetRaw, mimeOf } from "./assets";
import { IMAGE_COST } from "./usage";

const OPENAI = () => process.env.OPENAI_BASE_URL || "https://api.openai.com/v1";
const GEMINI = () => process.env.GEMINI_BASE_URL || "https://generativelanguage.googleapis.com/v1beta";

export type ImgSize = "square" | "portrait" | "landscape";
const OPENAI_SIZE: Record<ImgSize, string> = { square: "1024x1024", portrait: "1024x1536", landscape: "1536x1024" };
const RATIO: Record<ImgSize, string> = { square: "square 1:1", portrait: "portrait 2:3", landscape: "landscape 3:2" };

/** Real AI image generation (OpenAI gpt-image-1 = the ChatGPT image model, or Gemini image). Optional reference images are edited/used as inspiration. */
export async function generateImage(projectId: string, prompt: string, size: ImgSize, refs: string[]) {
  const ai = await getAi(projectId);
  const cfg = ai.image;
  if (!cfg) throw new Error("No image provider is set. Choose one in AI models (project sidebar → Setup).");
  const key = keyFor(ai, cfg.provider);
  if (!key) throw new Error(`The ${cfg.provider === "openai" ? "OpenAI" : "Gemini"} key is missing (AI models).`);
  const files: { buf: Buffer; mime: string; name: string }[] = [];
  for (const r of refs.slice(0, 4)) {
    const buf = await readAssetRaw(projectId, r);
    if (buf.length > 8 * 1024 * 1024) continue;
    files.push({ buf, mime: mimeOf(r), name: r.split("/").pop() ?? "ref.png" });
  }

  if (cfg.provider === "openai") {
    const model = cfg.model || "gpt-image-1";
    let res: Response;
    if (files.length) {
      const fd = new FormData();
      fd.append("model", model);
      fd.append("prompt", prompt.slice(0, 3800));
      fd.append("size", OPENAI_SIZE[size]);
      for (const f of files) fd.append("image[]", new Blob([new Uint8Array(f.buf)], { type: f.mime }), f.name);
      res = await fetch(`${OPENAI()}/images/edits`, { method: "POST", headers: { authorization: `Bearer ${key}` }, body: fd, signal: AbortSignal.timeout(240_000) });
    } else {
      res = await fetch(`${OPENAI()}/images/generations`, { method: "POST", headers: { authorization: `Bearer ${key}`, "content-type": "application/json" }, body: JSON.stringify({ model, prompt: prompt.slice(0, 3800), size: OPENAI_SIZE[size], n: 1 }), signal: AbortSignal.timeout(240_000) });
    }
    const j: any = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(`OpenAI image: ${j.error?.message ?? res.status}`);
    const b64 = j.data?.[0]?.b64_json;
    if (!b64) throw new Error("OpenAI returned no image");
    return { buf: Buffer.from(b64, "base64"), provider: "openai", model, cost: IMAGE_COST.openai };
  }

  const model = cfg.model || "gemini-3.1-flash-image";
  const parts: any[] = [{ text: `${prompt.slice(0, 3800)}\n\nCanvas: ${RATIO[size]}.` }, ...files.map((f) => ({ inlineData: { mimeType: f.mime, data: f.buf.toString("base64") } }))];
  const res = await fetch(`${GEMINI()}/models/${encodeURIComponent(model)}:generateContent`, {
    method: "POST",
    headers: { "x-goog-api-key": key, "content-type": "application/json" },
    body: JSON.stringify({ contents: [{ role: "user", parts }], generationConfig: { responseModalities: ["IMAGE", "TEXT"] } }),
    signal: AbortSignal.timeout(240_000),
  });
  const j: any = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Gemini image: ${j.error?.message ?? res.status}`);
  const img = (j.candidates?.[0]?.content?.parts ?? []).find((p: any) => p.inlineData?.data);
  if (!img) throw new Error(`Gemini returned no image${j.candidates?.[0]?.finishReason ? ` (${j.candidates[0].finishReason})` : ""}`);
  return { buf: Buffer.from(img.inlineData.data, "base64"), provider: "gemini", model, cost: IMAGE_COST.gemini };
}
