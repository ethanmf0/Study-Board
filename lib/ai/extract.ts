// Turn a Moodle file into Claude content blocks.
//   PDF  → sent as a document block: Claude reads both the text and the page images, so equations,
//          handwritten solutions, charts and diagrams are seen visually (no text-only extraction).
//   PPTX → slide text in order (with equations from OMML kept as [[ ... ]]) plus the embedded images.
//   DOCX → text (with equations) plus embedded images.
//   Images → image blocks.
import { unzipSync, strFromU8 } from "fflate";
import type Anthropic from "@anthropic-ai/sdk";
import { authedFileUrl } from "../slides";

type Block = Anthropic.ContentBlockParam;
const MAX_PDF_BYTES = 24 * 1024 * 1024;   // keep total request under 32 MB after base64
const MAX_IMAGE_BYTES = 3.5 * 1024 * 1024;
const MAX_IMAGES_PER_FILE = 24;

export async function downloadMoodleFile(fileurl: string): Promise<{ bytes: Uint8Array; type: string }> {
  const url = authedFileUrl(fileurl);
  if (!url) throw new Error("Not a Moodle file link");
  const res = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(60000) });
  if (!res.ok) throw new Error(`Moodle returned ${res.status} for a file`);
  const len = Number(res.headers.get("content-length") ?? 0);
  if (len > 90 * 1024 * 1024) throw new Error(`File is ${Math.round(len / 1048576)} MB: too large to send`);
  return { bytes: new Uint8Array(await res.arrayBuffer()), type: res.headers.get("content-type") ?? "" };
}

const b64 = (u: Uint8Array) => Buffer.from(u).toString("base64");

function ooxmlText(x: string): string {
  let s = x.replace(/<mc:Fallback>[\s\S]*?<\/mc:Fallback>/g, "");
  s = s.replace(/<m:oMath>/g, " [[").replace(/<\/m:oMath>/g, "]] ");
  s = s.replace(/<m:f>/g, "(").replace(/<\/m:num>/g, ")/(").replace(/<\/m:f>/g, ")");
  s = s.replace(/<m:sup>/g, "^").replace(/<m:sub>/g, "_");
  s = s.replace(/<\/a:p>|<\/w:p>/g, "\n");
  s = s.replace(/<(?!\/?(?:a|m|w):t[ >])[^>]+>/g, "").replace(/<\/?(?:a|m|w):t[^>]*>/g, "");
  return s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/[ \t]+/g, " ").replace(/\n\s*\n+/g, "\n").trim();
}

function mediaBlocks(files: Record<string, Uint8Array>): Block[] {
  const out: Block[] = [];
  for (const [name, data] of Object.entries(files)) {
    if (out.length >= MAX_IMAGES_PER_FILE) break;
    const ext = name.split(".").pop()!.toLowerCase();
    const mt = ext === "png" ? "image/png" : ext === "jpg" || ext === "jpeg" ? "image/jpeg" : ext === "gif" ? "image/gif" : null;
    if (!mt || data.length > MAX_IMAGE_BYTES || data.length < 4000) continue; // skip logos/icons
    out.push({ type: "image", source: { type: "base64", media_type: mt, data: b64(data) } });
  }
  return out;
}

export async function fileToBlocks(name: string, fileurl: string, label: string): Promise<{ blocks: Block[]; note?: string }> {
  const lower = name.toLowerCase();
  const { bytes } = await downloadMoodleFile(fileurl);
  const header: Block = { type: "text", text: `=== FILE: ${name} (${label}) ===` };
  if (lower.endsWith(".pdf")) {
    if (bytes.length <= MAX_PDF_BYTES) {
      return { blocks: [header, { type: "document", source: { type: "base64", media_type: "application/pdf", data: b64(bytes) }, title: name }] };
    }
    const { extractText, getDocumentProxy } = await import("unpdf");
    const { text } = await extractText(await getDocumentProxy(bytes), { mergePages: false });
    const pages = (text as string[]).map((t, i) => `--- page ${i + 1}\n${t}`).join("\n\n");
    return { blocks: [header, { type: "text", text: pages }], note: `${name}: ${Math.round(bytes.length / 1048576)} MB, sent as text only (figures not visible)` };
  }
  if (lower.endsWith(".pptx")) {
    const z = unzipSync(bytes, { filter: (f) => /^ppt\/slides\/slide\d+\.xml$|^ppt\/media\//.test(f.name) });
    const slides = Object.keys(z).filter((k) => /slide\d+\.xml$/.test(k)).sort((a, b) => Number(a.match(/\d+/)![0]) - Number(b.match(/\d+/)![0]));
    const text = slides.map((k, i) => `--- slide ${i + 1}\n${ooxmlText(strFromU8(z[k]))}`).join("\n\n");
    const media = mediaBlocks(Object.fromEntries(Object.entries(z).filter(([k]) => k.startsWith("ppt/media/"))));
    return { blocks: [header, { type: "text", text }, ...(media.length ? [{ type: "text" as const, text: `Images embedded in ${name} (in file order):` }, ...media] : [])] };
  }
  if (lower.endsWith(".docx")) {
    const z = unzipSync(bytes, { filter: (f) => f.name === "word/document.xml" || f.name.startsWith("word/media/") });
    const text = z["word/document.xml"] ? ooxmlText(strFromU8(z["word/document.xml"])) : "";
    const media = mediaBlocks(Object.fromEntries(Object.entries(z).filter(([k]) => k.startsWith("word/media/"))));
    return { blocks: [header, { type: "text", text }, ...media] };
  }
  if (/\.(png|jpe?g|gif|webp)$/.test(lower) && bytes.length <= MAX_IMAGE_BYTES) {
    const mt = lower.endsWith(".png") ? "image/png" : lower.endsWith(".gif") ? "image/gif" : lower.endsWith(".webp") ? "image/webp" : "image/jpeg";
    return { blocks: [header, { type: "image", source: { type: "base64", media_type: mt, data: b64(bytes) } }] };
  }
  if (/\.(txt|md|csv|py|r|m)$/.test(lower)) return { blocks: [header, { type: "text", text: strFromU8(bytes).slice(0, 400000) }] };
  return { blocks: [], note: `${name}: format not supported for AI reading` };
}

export { ooxmlText };
