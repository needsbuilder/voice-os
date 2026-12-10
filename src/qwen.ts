// Qwen 글자 모델 호출(OpenAI 호환). 요약과 글자 입력 예비 경로에 쓴다.
import { config } from "./config";
import { timed } from "./calllog";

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
  options: { purpose: string; tools?: unknown[]; maxTokens?: number } = { purpose: "chat" },
): Promise<ChatResult> {
  return timed(
    "qwen",
    config.textModel,
    options.purpose,
    async () => {
      const res = await fetch(`${config.textBaseUrl.replace(/\/$/, "")}/chat/completions`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${config.apiKey}`,
        },
        body: JSON.stringify({
          model: config.textModel,
          messages,
          tools: options.tools,
          max_tokens: options.maxTokens ?? 600,
          enable_thinking: false,
        }),
      });
      if (!res.ok) throw new Error(`Qwen ${res.status}: ${(await res.text()).slice(0, 200)}`);
      const json = (await res.json()) as { choices: { message: ChatMessage }[]; usage?: ChatResult["usage"] };
      return { message: json.choices[0]!.message, usage: json.usage };
    },
    (result) => {
      const tokens = result.usage?.total_tokens ? `${result.usage.total_tokens} tokens` : "";
      const text = (result.message.content ?? "").replace(/\s+/g, " ").slice(0, 80);
      return [tokens, text].filter(Boolean).join(" · ");
    },
  );
}
