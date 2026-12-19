import type { GenerationPlane, MediaRole } from "../catalog/types";
import type { createComfyClient } from "./client";
import { parseComfyViewPath, type ComfyConfig } from "./config";
import {
  injectWorkflow,
  randomSeed,
  sizeFor,
  textToImageWorkflow,
  wanFrames,
  wanSize,
  wanTextToVideoWorkflow,
  type Workflow,
} from "./workflows";

type Client = ReturnType<typeof createComfyClient>;

const NEGATIVE = "blurry, low quality, deformed, watermark, text";
const VIDEO_NEGATIVE =
  "blurry, low quality, static, frozen frame, deformed, extra limbs, bad hands, watermark, subtitles, text, jpeg artifacts";
const MAX_INPUT_BYTES = 50 * 1024 * 1024;

/** Turn a studio plane into a ComfyUI graph, moving any attached image into
    ComfyUI's input folder first. */
export async function toComfy(
  plane: GenerationPlane,
  config: ComfyConfig,
  client: Client,
  customWorkflow: unknown,
): Promise<Workflow> {
  const ratio = typeof plane.settings.aspectRatio === "string" ? plane.settings.aspectRatio : "1:1";
  const base = Number(plane.settings.size) || 1024;
  const { width, height } = sizeFor(ratio, base);
  const seed = randomSeed();

  if (plane.model === "comfyui-image") {
    if (!config.checkpoint) {
      throw new Error("Pick a checkpoint in the ComfyUI panel (the key button, top right)");
    }
    const reference = firstUrl(plane, "reference");
    const image = reference ? await stageInput(client, reference) : undefined;
    return textToImageWorkflow({
      checkpoint: config.checkpoint,
      prompt: plane.prompt.text,
      negative: NEGATIVE,
      width,
      height,
      steps: Number(plane.settings.steps) || 20,
      cfg: Number(plane.settings.cfg) || 7,
      batch: Number(plane.settings.batchSize) || 1,
      seed,
      image,
      denoise: Number(plane.settings.denoise) || 0.6,
    });
  }

  if (plane.model === "comfyui-wan") {
    const size = wanSize(String(plane.settings.resolution ?? "480p"), ratio);
    return wanTextToVideoWorkflow({
      prompt: plane.prompt.text,
      negative: VIDEO_NEGATIVE,
      ...size,
      frames: wanFrames(Number(plane.settings.duration) || 3),
      steps: Number(plane.settings.steps) || 20,
      seed,
    });
  }

  if (plane.model === "comfyui-workflow-image" || plane.model === "comfyui-workflow-video") {
    const [first, second] =
      plane.model === "comfyui-workflow-video"
        ? [firstUrl(plane, "start"), firstUrl(plane, "end")]
        : (plane.media.reference ?? []).map((item) => item.url);
    const image = first ? await stageInput(client, first) : undefined;
    const endImage = second ? await stageInput(client, second) : undefined;
    return injectWorkflow(customWorkflow, {
      prompt: plane.prompt.text,
      negative: NEGATIVE,
      seed,
      width,
      height,
      image,
      endImage,
    });
  }

  throw new Error(`No ComfyUI map for ${plane.model}`);
}

function firstUrl(plane: GenerationPlane, role: MediaRole): string | undefined {
  return plane.media[role]?.[0]?.url;
}

/** Name LoadImage can read. A file that already lives in ComfyUI's input
    folder is used where it is; anything else is fetched and uploaded. */
async function stageInput(client: Client, url: string): Promise<string> {
  const local = parseComfyViewPath(url);
  if (local?.type === "input") {
    return local.subfolder ? `${local.subfolder}/${local.filename}` : local.filename;
  }

  const response = local ? await client.view(local) : await fetchRemote(url);
  if (!response.ok) throw new Error(`Could not read the attached image (${response.status})`);
  const blob = await response.blob();
  if (blob.size > MAX_INPUT_BYTES) throw new Error("The attached image is too large");
  const name = local?.filename ?? (new URL(url).pathname.split("/").pop() || "input.png");
  const stored = await client.uploadImage(blob, name.replace(/[^A-Za-z0-9._-]+/g, "_"));
  return stored.subfolder ? `${stored.subfolder}/${stored.filename}` : stored.filename;
}

async function fetchRemote(url: string): Promise<Response> {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error("The attached image has an address the server cannot read");
  }
  /* Only public https files (uploads, earlier results); the server should not
     be steered at addresses on its own network through an attachment. */
  if (parsed.protocol !== "https:") {
    throw new Error("The attached image has an address the server cannot read");
  }
  return fetch(parsed, { cache: "no-store" });
}
