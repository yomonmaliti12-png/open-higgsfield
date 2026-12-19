import type { ModelEntry } from "./types";

/* ComfyUI runs on the visitor's own machine, so these models need no platform
   key and cost nothing per run. */

const RATIOS = ["1:1", "4:3", "3:4", "16:9", "9:16", "3:2", "2:3"] as const;

/** The built-in graph: any SD 1.5 / SDXL checkpoint on the server. Attach a
    reference image and it becomes image-to-image at the chosen strength. */
export const comfyTextToImage: ModelEntry = {
  id: "comfyui-image",
  surface: "image",
  label: "ComfyUI · Local image",
  roles: { reference: 1 },
  settings: {
    aspectRatio: { type: "enum", values: RATIOS, default: "1:1" },
    size: { type: "enum", values: ["512", "768", "1024"], default: "1024" },
    steps: { type: "range", min: 1, max: 60, default: 20 },
    cfg: { type: "range", min: 1, max: 15, default: 7, step: 0.5 },
    denoise: { type: "range", min: 0.05, max: 1, default: 0.6, step: 0.05 },
    batchSize: { type: "range", min: 1, max: 4, default: 1 },
  },
};

/** The visitor's own image workflow, pasted in the ComfyUI panel. */
export const comfyWorkflowImage: ModelEntry = {
  id: "comfyui-workflow-image",
  surface: "image",
  label: "ComfyUI · My image workflow",
  roles: { reference: 2 },
  settings: {
    aspectRatio: { type: "enum", values: RATIOS, default: "1:1" },
    size: { type: "enum", values: ["512", "768", "1024"], default: "1024" },
  },
};

/** The visitor's own video workflow (Wan, LTX, HunyuanVideo, AnimateDiff …). */
export const comfyWorkflowVideo: ModelEntry = {
  id: "comfyui-workflow-video",
  surface: "video",
  label: "ComfyUI · My video workflow",
  roles: { start: 1, end: 1 },
  settings: {
    aspectRatio: { type: "enum", values: ["16:9", "9:16", "1:1"], default: "16:9" },
    size: { type: "enum", values: ["512", "768", "1024"], default: "768" },
  },
};

/** Wan 2.1 1.3B text-to-video, built in: no workflow to paste. The Colab
    notebook downloads its files; elsewhere put them in ComfyUI's models
    folders (see README). Slow on a free T4: minutes per clip. */
export const comfyWanVideo: ModelEntry = {
  id: "comfyui-wan",
  surface: "video",
  label: "ComfyUI · Wan 2.1 video",
  roles: {},
  settings: {
    aspectRatio: { type: "enum", values: ["16:9", "9:16", "1:1"], default: "16:9" },
    resolution: { type: "enum", values: ["320p", "480p"], default: "480p" },
    duration: { type: "range", min: 2, max: 5, default: 3 },
    steps: { type: "range", min: 10, max: 40, default: 20 },
  },
};
