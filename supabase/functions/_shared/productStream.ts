// Both OpenRouter and product-vision emit one JSON object per SSE data line.
export async function* productEvents(response: Response) {
  const reader = response.body?.getReader();
  if (!reader) throw new Error("Missing product stream");
  const decoder = new TextDecoder();
  let pending = "";
  try {
    while (true) {
      const { value, done } = await reader.read();
      pending += decoder.decode(value, { stream: !done });
      const lines = pending.split("\n");
      pending = done ? "" : lines.pop()!;
      for (const line of lines) {
        if (!line.startsWith("data:")) continue;
        const data = line.slice(5).trim();
        if (data === "[DONE]") return;
        if (data) yield JSON.parse(data);
      }
      if (done) return;
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
}

export async function readVisionStream(
  response: Response,
  preview: (fields: Record<string, string>) => void,
) {
  let content = "";
  let model;
  const fields: Record<string, string> = {};
  for await (const event of productEvents(response)) {
    if (event.error) throw new Error("Vision stream failed");
    model = event.model || model;
    const chunk = event.choices?.[0]?.delta?.content;
    if (typeof chunk !== "string") continue;
    content += chunk;
    // Partial content is display-only. Validate the complete JSON separately.
    if (!chunk.includes('"') || Object.keys(fields).length === 3) continue;
    for (
      const match of content.matchAll(
        /"(title|category|description)"\s*:\s*("(?:[^"\\]|\\.)*")/g,
      )
    ) {
      if (match[1] in fields) continue;
      fields[match[1]] = JSON.parse(match[2]);
      preview({ ...fields });
    }
  }
  return { model, choices: [{ message: { content } }] };
}
