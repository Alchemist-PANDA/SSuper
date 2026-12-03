/**
 * Lazy-loaded Client-Side Web Worker for Optional Zero-Shot Property Media Tagging.
 * Runs completely on the admin's device via @huggingface/transformers (no server AI cost).
 */

const CANDIDATE_LABELS: Array<{ prompt: string; tag: string }> = [
  { prompt: "house exterior facade", tag: "exterior" },
  { prompt: "living room interior", tag: "living_room" },
  { prompt: "bedroom", tag: "bedroom" },
  { prompt: "master bedroom suite", tag: "master_bedroom" },
  { prompt: "bathroom", tag: "bathroom" },
  { prompt: "kitchen", tag: "kitchen" },
  { prompt: "balcony or terrace", tag: "balcony" },
  { prompt: "swimming pool", tag: "swimming_pool" },
  { prompt: "garden or yard", tag: "garden" },
  { prompt: "garage or parking", tag: "parking" },
  { prompt: "luxury interior", tag: "interior" },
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
      const pipe = await pipeline(
        "zero-shot-image-classification",
        "Xenova/clip-vit-base-patch32",
        { dtype: "q8" },
      );
      return pipe as unknown as ClassifierFn;
    })();
  }
  return classifierPromise;
}

self.onmessage = async (event: MessageEvent<{ id: string; objectUrl: string }>) => {
  const { id, objectUrl } = event.data;
  try {
    const classify = await getClassifier();
    const prompts = CANDIDATE_LABELS.map((c) => c.prompt);
    const results = await classify(objectUrl, prompts);
    const tags = results
      .filter((r) => r.score >= 0.22)
      .slice(0, 3)
      .map((r) => CANDIDATE_LABELS.find((c) => c.prompt === r.label)?.tag)
      .filter((t): t is string => Boolean(t));

    self.postMessage({ id, tags: Array.from(new Set(tags)) });
  } catch (err) {
    self.postMessage({
      id,
      tags: [],
      error: err instanceof Error ? err.message : "On-device image tagging unavailable",
    });
  }
};
