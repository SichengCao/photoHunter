// The platform technical standard. It is shown to the buyer on the task page (and will be part
// of the publishing terms in M1). An acceptance criterion may be "technical_required" only if
// it restates one of these items; every other AI suggestion is optional.
export const TECHNICAL_STANDARD_VERSION = "2026-11-16";

export const TECHNICAL_STANDARD = [
  {
    id: "playable",
    en: "The delivered file plays from start to end without corruption or dropped segments.",
    zh: "交付文件能从头到尾正常播放，没有损坏或缺失片段。",
  },
  {
    id: "format",
    en: "Orientation, resolution and frame rate match the Task Spec wherever the spec sets them.",
    zh: "画幅、分辨率和帧率在任务规格有明确要求时与之一致。",
  },
  {
    id: "length",
    en: "The total length is within ±0.5 s of the requested length.",
    zh: "总时长与要求的片长相差不超过 ±0.5 秒。",
  },
  {
    id: "clean",
    en: "No added watermarks, logos, captions, music or filters unless the spec asks for them.",
    zh: "除非规格要求，不添加水印、标志、字幕、音乐或滤镜。",
  },
] as const;

export function technicalStandardForPrompt(): string {
  return TECHNICAL_STANDARD.map((s) => `- ${s.id}: ${s.en}`).join("\n");
}
