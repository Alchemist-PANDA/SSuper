import { createWorkersAI } from "workers-ai-provider";
import { generateText, type ModelMessage } from "ai";
import type { RuntimeConfig, RuntimeEnv } from "./runtimeConfig";

export type AIProviderCapabilities = {
  streaming: boolean;
  toolCalls: boolean;
  structuredOutputs: boolean;
  cancellation: boolean;
};
export type AIResult = {
  text: string;
  provider: string;
  model: string;
  inputTokens: number;
  outputTokens: number;
};
export type AIRequest = {
  system: string;
  messages: ModelMessage[];
  abortSignal?: AbortSignal;
  sessionAffinity?: string;
};

export interface AIProviderAdapter {
  readonly id: string;
  readonly capabilities: AIProviderCapabilities;
  generate(request: AIRequest): Promise<AIResult>;
}

export class CloudflareAIAdapter implements AIProviderAdapter {
  readonly id = "cloudflare";
  readonly capabilities = {
    streaming: false,
    toolCalls: false,
    structuredOutputs: false,
    cancellation: true,
  };
  constructor(
    private binding: Ai,
    private model: string,
  ) {}
  async generate(request: AIRequest): Promise<AIResult> {
    const provider = createWorkersAI({ binding: this.binding });
    const timeout = AbortSignal.timeout(12000);
    const signal = request.abortSignal ? AbortSignal.any([request.abortSignal, timeout]) : timeout;
    const result = await generateText({
      model: provider(this.model, {
        sessionAffinity: request.sessionAffinity,
        reasoning_effort: null,
        chat_template_kwargs: { enable_thinking: false },
      }),
      system: request.system,
      messages: request.messages,
      maxOutputTokens: 220,
      abortSignal: signal,
    });
    if (!result.text.trim()) throw new Error("ai_empty_response");
    return {
      text: result.text,
      provider: this.id,
      model: this.model,
      inputTokens: result.usage.inputTokens || 0,
      outputTokens: result.usage.outputTokens || 0,
    };
  }
}

export class OpenAICompatibleAdapter implements AIProviderAdapter {
  readonly id = "openai-compatible";
  readonly capabilities = {
    streaming: false,
    toolCalls: false,
    structuredOutputs: false,
    cancellation: true,
  };
  constructor(
    private baseUrl: string,
    private apiKey: string,
    private model: string,
    private transport: typeof fetch = (input, init) => fetch(input, init),
  ) {}
  async generate(request: AIRequest): Promise<AIResult> {
    const response = await this.transport(`${this.baseUrl.replace(/\/$/, "")}/chat/completions`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${this.apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: this.model,
        messages: [{ role: "system", content: request.system }, ...request.messages],
        max_tokens: 500,
        stream: false,
      }),
      signal: request.abortSignal || AbortSignal.timeout(30000),
    });
    if (!response.ok) throw new Error(`ai_http_${response.status}`);
    const body = (await response.json()) as {
      choices?: { message?: { content?: string } }[];
      usage?: { prompt_tokens?: number; completion_tokens?: number };
      model?: string;
    };
    const text = body.choices?.[0]?.message?.content;
    if (!text) throw new Error("ai_invalid_response");
    return {
      text,
      provider: this.id,
      model: body.model || this.model,
      inputTokens: body.usage?.prompt_tokens || 0,
      outputTokens: body.usage?.completion_tokens || 0,
    };
  }
}

export function createAIProvider(
  env: RuntimeEnv & { AI: Ai },
  config: RuntimeConfig,
): AIProviderAdapter {
  if (config.ai.provider === "cloudflare") return new CloudflareAIAdapter(env.AI, config.ai.model);
  if (!config.ai.baseUrl || !env.AI_API_KEY) throw new Error("ai_credentials_missing");
  return new OpenAICompatibleAdapter(config.ai.baseUrl, env.AI_API_KEY, config.ai.model);
}
