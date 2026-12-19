/** ComfyUI graphs in API format ("Save (API)" / "Export (API)" in ComfyUI). */

export type Workflow = Record<string, { class_type: string; inputs: Record<string, unknown>; _meta?: unknown }>;

export type TextToImageOptions = {
  checkpoint: string;
  prompt: string;
  negative: string;
  width: number;
  height: number;
  steps: number;
  cfg: number;
  batch: number;
  seed: number;
  /** Image already in ComfyUI's input folder: turns the graph into img2img. */
  image?: string;
  denoise: number;
};

export function randomSeed(): number {
  return Math.floor(Math.random() * 2 ** 48);
}

/** The default ComfyUI graph, with an optional image-to-image branch. Works
    with any SD 1.5 / SDXL style checkpoint. */
export function textToImageWorkflow(options: TextToImageOptions): Workflow {
  const graph: Workflow = {
    "4": { class_type: "CheckpointLoaderSimple", inputs: { ckpt_name: options.checkpoint } },
    "6": { class_type: "CLIPTextEncode", inputs: { text: options.prompt, clip: ["4", 1] } },
    "7": { class_type: "CLIPTextEncode", inputs: { text: options.negative, clip: ["4", 1] } },
    "5": {
      class_type: "EmptyLatentImage",
      inputs: { width: options.width, height: options.height, batch_size: options.batch },
    },
    "3": {
      class_type: "KSampler",
      inputs: {
        seed: options.seed,
        steps: options.steps,
        cfg: options.cfg,
        sampler_name: "euler",
        scheduler: "normal",
        denoise: 1,
        model: ["4", 0],
        positive: ["6", 0],
        negative: ["7", 0],
        latent_image: ["5", 0],
      },
    },
    "8": { class_type: "VAEDecode", inputs: { samples: ["3", 0], vae: ["4", 2] } },
    "9": { class_type: "SaveImage", inputs: { filename_prefix: "OpenHiggsfield", images: ["8", 0] } },
  };

  if (options.image) {
    delete graph["5"];
    graph["10"] = { class_type: "LoadImage", inputs: { image: options.image } };
    graph["11"] = { class_type: "VAEEncode", inputs: { pixels: ["10", 0], vae: ["4", 2] } };
    graph["12"] = {
      class_type: "RepeatLatentBatch",
      inputs: { samples: ["11", 0], amount: options.batch },
    };
    graph["3"]!.inputs.latent_image = ["12", 0];
    graph["3"]!.inputs.denoise = options.denoise;
  }
  return graph;
}

export type InjectValues = {
  prompt: string;
  negative: string;
  seed: number;
  width?: number;
  height?: number;
  image?: string;
  endImage?: string;
};

const PLACEHOLDER = /\{\{\s*(prompt|negative|seed|width|height|image|end_image)\s*\}\}/g;
const HAS_PLACEHOLDER = /\{\{\s*(prompt|negative|seed|width|height|image|end_image)\s*\}\}/;

/** Fill a visitor's own workflow. Placeholders win: a string input that reads
    {{prompt}}, {{negative}}, {{seed}}, {{width}}, {{height}}, {{image}} or
    {{end_image}} is replaced (a whole-value number placeholder becomes a
    number). A workflow without {{prompt}} gets the prompt in its positive text
    node, every sampler seed is re-rolled, and the first LoadImage takes the
    attached image — so a plain "Save (API)" export works as it is. */
export function injectWorkflow(raw: unknown, values: InjectValues): Workflow {
  const graph = parseWorkflow(raw);
  const text = JSON.stringify(graph);
  const hasPrompt = /\{\{\s*prompt\s*\}\}/.test(text);
  const hasSeed = /\{\{\s*seed\s*\}\}/.test(text);
  const hasImage = /\{\{\s*image\s*\}\}/.test(text);

  for (const node of Object.values(graph)) {
    for (const [key, value] of Object.entries(node.inputs ?? {})) {
      if (typeof value === "string" && HAS_PLACEHOLDER.test(value)) {
        node.inputs[key] = fill(value, values);
      }
    }
  }

  if (!hasPrompt) {
    const encoder = pickPositiveEncoder(graph);
    if (!encoder) {
      throw new Error("The workflow has no {{prompt}} placeholder and no text-encode node to put the prompt in");
    }
    const key = typeof encoder.inputs.text === "string" ? "text" : stringInputKey(encoder) ?? "text";
    encoder.inputs[key] = values.prompt;
  }

  if (!hasSeed) {
    for (const node of Object.values(graph)) {
      for (const key of ["seed", "noise_seed"]) {
        if (typeof node.inputs?.[key] === "number") node.inputs[key] = values.seed;
      }
    }
  }

  if (!hasImage && values.image) {
    const loaders = Object.values(graph).filter((node) => node.class_type === "LoadImage");
    if (loaders[0]) loaders[0].inputs.image = values.image;
    if (loaders[1] && values.endImage) loaders[1].inputs.image = values.endImage;
  }
  return graph;
}

export function parseWorkflow(raw: unknown): Workflow {
  let data = raw;
  if (typeof raw === "string") {
    if (!raw.trim()) throw new Error("Paste a ComfyUI workflow first (Workflow → Export (API))");
    try {
      data = JSON.parse(raw) as unknown;
    } catch {
      throw new Error("The workflow is not valid JSON");
    }
  }
  if (data === null || typeof data !== "object" || Array.isArray(data)) {
    throw new Error("The workflow is not a JSON object");
  }
  const record = data as Record<string, unknown>;
  if (Array.isArray(record.nodes) && Array.isArray(record.links)) {
    throw new Error(
      "This is the UI workflow format. In ComfyUI use Workflow → Export (API) and paste that file instead",
    );
  }
  const graph: Workflow = {};
  for (const [id, node] of Object.entries(record)) {
    if (node === null || typeof node !== "object") continue;
    const entry = node as { class_type?: unknown; inputs?: unknown };
    if (typeof entry.class_type !== "string") continue;
    graph[id] = {
      ...(node as object),
      class_type: entry.class_type,
      inputs:
        entry.inputs && typeof entry.inputs === "object" && !Array.isArray(entry.inputs)
          ? { ...(entry.inputs as Record<string, unknown>) }
          : {},
    };
  }
  if (Object.keys(graph).length === 0) throw new Error("The workflow has no nodes");
  return graph;
}

function fill(value: string, values: InjectValues): unknown {
  const whole = value.trim().match(/^\{\{\s*(\w+)\s*\}\}$/);
  if (whole) {
    const name = whole[1]!;
    if (name === "seed") return values.seed;
    if (name === "width" && values.width) return values.width;
    if (name === "height" && values.height) return values.height;
  }
  return value.replace(PLACEHOLDER, (_, name: string) => {
    switch (name) {
      case "prompt":
        return values.prompt;
      case "negative":
        return values.negative;
      case "seed":
        return String(values.seed);
      case "width":
        return String(values.width ?? "");
      case "height":
        return String(values.height ?? "");
      case "image":
        return values.image ?? "";
      case "end_image":
        return values.endImage ?? values.image ?? "";
      default:
        return "";
    }
  });
}

/** The positive text node: one wired to a sampler's "positive", else one
    titled positive, else the first text encoder in the graph. */
function pickPositiveEncoder(graph: Workflow) {
  const encoders = Object.entries(graph).filter(([, node]) => /TextEncode|Prompt/i.test(node.class_type));
  if (encoders.length === 0) return null;
  for (const node of Object.values(graph)) {
    const positive = node.inputs?.positive;
    if (Array.isArray(positive) && typeof positive[0] === "string") {
      const hit = encoders.find(([id]) => id === positive[0]);
      if (hit) return hit[1];
    }
  }
  const titled = encoders.find(([, node]) => {
    const title = (node._meta as { title?: unknown } | undefined)?.title;
    return typeof title === "string" && /positive/i.test(title);
  });
  return (titled ?? encoders[0]!)[1];
}

function stringInputKey(node: Workflow[string]): string | null {
  for (const [key, value] of Object.entries(node.inputs)) {
    if (typeof value === "string") return key;
  }
  return null;
}

/** Pixel size for a ratio around a base edge, on the 64px grid models like. */
export function sizeFor(ratio: string, base: number): { width: number; height: number } {
  const [w, h] = ratio.split(":").map(Number);
  if (!w || !h) return { width: base, height: base };
  const area = base * base;
  const width = Math.sqrt((area * w) / h);
  const height = area / width;
  const snap = (n: number) => Math.max(64, Math.round(n / 64) * 64);
  return { width: snap(width), height: snap(height) };
}

/* Wan 2.1 text-to-video 1.3B: the files the Colab notebook downloads, in the
   ComfyUI folders they go to. Small enough for a free 16 GB T4. */
export const WAN_FILES = {
  unet: "wan2.1_t2v_1.3B_fp16.safetensors",
  textEncoder: "umt5_xxl_fp8_e4m3fn_scaled.safetensors",
  vae: "wan_2.1_vae.safetensors",
};

export const WAN_FPS = 16;

const WAN_SIZES: Record<string, Record<string, [number, number]>> = {
  "480p": { "16:9": [832, 480], "9:16": [480, 832], "1:1": [624, 624] },
  "320p": { "16:9": [576, 320], "9:16": [320, 576], "1:1": [416, 416] },
};

export function wanSize(resolution: string, ratio: string): { width: number; height: number } {
  const [width, height] = WAN_SIZES[resolution]?.[ratio] ?? WAN_SIZES["480p"]!["16:9"]!;
  return { width, height };
}

/** Wan counts frames as 4n + 1; at 16 fps a second is 16 of them. */
export function wanFrames(seconds: number): number {
  return Math.max(1, Math.round((seconds * WAN_FPS) / 4)) * 4 + 1;
}

export function wanTextToVideoWorkflow(options: {
  prompt: string;
  negative: string;
  width: number;
  height: number;
  frames: number;
  steps: number;
  seed: number;
}): Workflow {
  return {
    "1": {
      class_type: "UNETLoader",
      inputs: { unet_name: WAN_FILES.unet, weight_dtype: "default" },
    },
    "2": {
      class_type: "CLIPLoader",
      inputs: { clip_name: WAN_FILES.textEncoder, type: "wan", device: "default" },
    },
    "3": { class_type: "VAELoader", inputs: { vae_name: WAN_FILES.vae } },
    "4": { class_type: "CLIPTextEncode", inputs: { text: options.prompt, clip: ["2", 0] } },
    "5": { class_type: "CLIPTextEncode", inputs: { text: options.negative, clip: ["2", 0] } },
    "6": {
      class_type: "EmptyHunyuanLatentVideo",
      inputs: { width: options.width, height: options.height, length: options.frames, batch_size: 1 },
    },
    "7": { class_type: "ModelSamplingSD3", inputs: { shift: 8, model: ["1", 0] } },
    "8": {
      class_type: "KSampler",
      inputs: {
        seed: options.seed,
        steps: options.steps,
        cfg: 6,
        sampler_name: "uni_pc",
        scheduler: "simple",
        denoise: 1,
        model: ["7", 0],
        positive: ["4", 0],
        negative: ["5", 0],
        latent_image: ["6", 0],
      },
    },
    "9": { class_type: "VAEDecode", inputs: { samples: ["8", 0], vae: ["3", 0] } },
    "10": {
      class_type: "SaveWEBM",
      inputs: {
        images: ["9", 0],
        filename_prefix: "OpenHiggsfield_wan",
        codec: "vp9",
        fps: WAN_FPS,
        crf: 28,
      },
    },
  };
}
