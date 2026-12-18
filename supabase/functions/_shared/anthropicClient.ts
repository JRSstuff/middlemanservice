// Minimal client for the Anthropic Messages API (Makkin, tracker task #41).
// The API key is passed in from an environment variable at runtime. NEVER write it in a file.
import type { AiClient } from './aiDispute.ts';

export interface AnthropicConfig {
  apiKey: string;
  model: string;                 // set by the team (env AI_MODEL); no default on purpose
  maxTokens?: number;
  fetchFn?: typeof fetch;        // injected in tests
}

export function createAnthropicClient(cfg: AnthropicConfig): AiClient {
  const doFetch = cfg.fetchFn ?? fetch;
  return {
    async complete({ system, user }) {
      const res = await doFetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-api-key': cfg.apiKey, 'anthropic-version': '2023-06-01' },
        body: JSON.stringify({ model: cfg.model, max_tokens: cfg.maxTokens ?? 400, temperature: 0, system, messages: [{ role: 'user', content: user }] }),
      });
      if (!res.ok) throw new Error(`AI request failed with status ${res.status}`);   // never include headers or the key
      const data = (await res.json()) as { content?: Array<{ type: string; text?: string }> };
      const text = (data.content ?? []).filter((b) => b.type === 'text').map((b) => b.text ?? '').join('');
      if (!text) throw new Error('AI returned no text');
      return text;
    },
  };
}
