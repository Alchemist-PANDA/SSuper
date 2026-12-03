/**
 * Lazy-loaded Client-Side Web Worker for Optional Zero-Shot Property Media Tagging.
 * Runs completely on the admin's device via @huggingface/transformers (no server AI cost).
 * Pinned library: @huggingface/transformers@4.3.2 (Apache-2.0)
 * Pinned model: Xenova/clip-vit-base-patch32 (MIT/CLIP, quantized q8)
 */

const CANDIDATE_LABELS: Array<{ prompt: string; tag: string }> = [
  { prompt: "house exterior facade", tag: "exterior" },
  { prompt: "luxury interior", tag: "interior" },
  { prompt: "living room interior", tag: "living_room" },
  { prompt: "bedroom", tag: "bedroom" },
  { prompt: "master bedroom suite", tag: "master_bedroom" },
  { prompt: "bathroom", tag: "bathroom" },
  { prompt: "kitchen", tag: "kitchen" },
  { prompt: "balcony or terrace", tag: "balcony" },
  { prompt: "swimming pool", tag: "swimming_pool" },
  { prompt: "garden or yard", tag: "garden" },
  { prompt: "garage or parking", tag: "parking" },
  { prompt: "floor plan blueprint", tag: "amenities" },
];

type ClassifierFn = (
  imageUrl: string,
  labels: string[],
) => Promise<Array<{ label: string; score: number }>>;

let classifierPromise: Promise<ClassifierFn> | null = null;

async function getClassifier(): Promise<ClassifierFn> {
  if (!classifierPromise) {
    classifierPromise = (async () => {
      const modUrl = "https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2/+esm";
      const { pipeline, env } = (await import(/* @vite-ignore */ modUrl)) as typeof import("@huggingface/transformers");
      env.allowLocalModels = false;
      env.useBrowserCache = true;
      const pipe = await pipeline(
        "zero-shot-image-classification",
        "Xenova/clip-vit-base-patch32",
        {
          dtype: "q8",
          progress_callback: (info: { status?: string; progress?: number; file?: string }) => {
            self.postMessage({
              type: "model-progress",
              status: info.status || "loading",
              progress: typeof info.progress === "number" ? Math.round(info.progress) : undefined,
              file: info.file,
            });
          },
        } as Record<string, unknown>,
      );
      return pipe as unknown as ClassifierFn;
    })();
  }
  return classifierPromise;
}

self.onmessage = async (event: MessageEvent<{ id: string; objectUrl: string }>) => {
  const { id, objectUrl } = event.data;
  const started = performance.now();
  try {
    const classify = await getClassifier();
    const prompts = CANDIDATE_LABELS.map((c) => c.prompt);
    const results = await classify(objectUrl, prompts);
    const sorted = [...results].sort((a, b) => b.score - a.score);
    const topScore = sorted[0]?.score ?? 0;
    const tags = sorted
      .filter((r) => r.score >= 0.22)
      .slice(0, 3)
      .map((r) => CANDIDATE_LABELS.find((c) => c.prompt === r.label)?.tag)
      .filter((t): t is string => Boolean(t));

    self.postMessage({
      type: "result",
      id,
      tags: Array.from(new Set(tags)),
      topScore: Number(topScore.toFixed(3)),
      uncertain: tags.length === 0,
      latencyMs: Math.round(performance.now() - started),
    });
  } catch (err) {
    self.postMessage({
      type: "result",
      id,
      tags: [],
      uncertain: true,
      latencyMs: Math.round(performance.now() - started),
      error: err instanceof Error ? err.message : "On-device image tagging unavailable",
    });
  }
};
