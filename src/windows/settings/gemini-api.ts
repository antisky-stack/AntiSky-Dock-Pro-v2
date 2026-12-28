/**
 * Pure Gemini REST API helpers extracted from `settings/main.ts` for cleaner modularity.
 */

export async function listUsableGeminiModels(apiKey: string): Promise<string[]> {
  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(apiKey)}`
  );
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error?.message || `HTTP ${res.status}`);
  }
  const rawList: Array<{ name?: string; supportedGenerationMethods?: string[] }> = Array.isArray(data?.models)
    ? data.models
    : [];
  return rawList
    .filter(
      (m) =>
        typeof m.name === "string" &&
        Array.isArray(m.supportedGenerationMethods) &&
        m.supportedGenerationMethods.includes("generateContent") &&
        m.name.toLowerCase().includes("gemini")
    )
    .map((m) => m.name!.replace(/^models\//, ""))
    .filter((id) => !id.includes("embedding") && !id.includes("aqa") && !id.includes("imagen"))
    .sort((a, b) => b.localeCompare(a));
}

export function pickPreferredGeminiModel(usable: string[], current?: string): string {
  if (current && usable.includes(current)) return current;
  return (
    usable.find((id) => id.includes("flash-lite")) ||
    usable.find((id) => id.includes("flash")) ||
    usable[0] ||
    ""
  );
}

export async function testGeminiModelConnection(
  apiKey: string,
  model: string,
  sysPrompt: string
): Promise<{ reply: string; ms: number }> {
  const t0 = performance.now();
  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        system_instruction: { parts: [{ text: sysPrompt }] },
        contents: [
          {
            role: "user",
            parts: [{ text: "Chào bạn, hãy xác nhận kết nối thành công trong 1 câu ngắn." }],
          },
        ],
        generationConfig: { maxOutputTokens: 80, temperature: 0.3 },
      }),
    }
  );
  const data = await res.json().catch(() => ({}));
  const ms = Math.round(performance.now() - t0);
  if (!res.ok) throw new Error(data?.error?.message || `HTTP ${res.status}`);
  const reply =
    data?.candidates?.[0]?.content?.parts?.map((p: { text?: string }) => p.text || "").join("")?.trim() ||
    "Kết nối thành công!";
  return { reply, ms };
}
