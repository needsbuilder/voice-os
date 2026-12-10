// Qwen 글자 모델 호출(OpenAI 호환). 요약과 글자 입력 예비 경로에 쓴다.
import { config } from "./config";
import { recordCall } from "./calllog";

export interface ChatMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string | null;
  tool_calls?: { id: string; type: "function"; function: { name: string; arguments: string } }[];
  tool_call_id?: string;
}

export interface ChatResult {
  message: ChatMessage;
  usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number };
}

export async function chat(
  messages: ChatMessage[],
  options: { purpose: string; tools?: unknown[]; maxTokens?: number; model?: string } = { purpose: "chat" },
): Promise<ChatResult> {
  const model = options.model ?? config.textModel;
  const started = performance.now();
  const done = (ok: boolean, result: string, tokens?: number) =>
    recordCall({
      kind: "qwen",
      label: model,
      detail: options.purpose,
      ms: Math.round(performance.now() - started),
      ok,
      result,
      tokens,
    });
  try {
    const res = await fetch(`${config.textBaseUrl.replace(/\/$/, "")}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${config.apiKey}`,
      },
      body: JSON.stringify({
        model,
        messages,
        tools: options.tools,
        max_tokens: options.maxTokens ?? 600,
        enable_thinking: false,
      }),
    });
    if (!res.ok) throw new Error(`Qwen ${res.status}: ${(await res.text()).slice(0, 200)}`);
    const json = (await res.json()) as { choices: { message: ChatMessage }[]; usage?: ChatResult["usage"] };
    const message = json.choices[0]!.message;
    done(true, (message.content ?? "").replace(/\s+/g, " ").slice(0, 80), json.usage?.total_tokens);
    return { message, usage: json.usage };
  } catch (error) {
    done(false, error instanceof Error ? error.message : String(error));
    throw error;
  }
}
