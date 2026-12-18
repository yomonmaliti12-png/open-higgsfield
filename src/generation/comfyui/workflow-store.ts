import type { Surface } from "../catalog/types";

/* The visitor's own ComfyUI workflows live in this browser: one for images,
   one for video. They can run to tens of kilobytes, too much for a cookie, so
   each submit carries the one its model needs. */

const KEY: Record<Surface, string> = {
  image: "openhiggsfield.comfyui.workflow.image",
  video: "openhiggsfield.comfyui.workflow.video",
};

export function readWorkflow(surface: Surface): string {
  try {
    return typeof localStorage === "undefined" ? "" : (localStorage.getItem(KEY[surface]) ?? "");
  } catch {
    return "";
  }
}

export function writeWorkflow(surface: Surface, text: string): void {
  try {
    if (text.trim()) localStorage.setItem(KEY[surface], text);
    else localStorage.removeItem(KEY[surface]);
  } catch {
    /* quota or a denied store */
  }
}
