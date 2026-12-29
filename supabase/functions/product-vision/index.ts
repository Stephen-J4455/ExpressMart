/// <reference lib="deno.ns" />
import { readVisionStream } from "../_shared/productStream.ts";
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
};
const OPENROUTER_URL = "https://openrouter.ai/api/v1/chat/completions";
const OPENROUTER_MODELS_URL = "https://openrouter.ai/api/v1/models";
const DEFAULT_MODEL = "openrouter/free";
const MAX_RETRIES = 3;
const RETRY_DELAYS_MS = [500, 1200];

const responseJson = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });

const extractJson = (value: string) => {
  const fenced = value.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  const candidate = fenced?.[1] || value;
  const start = candidate.indexOf("{");
  const end = candidate.lastIndexOf("}");
  if (start < 0 || end <= start)
    throw new Error("AI returned invalid product data");
  try {
    return JSON.parse(candidate.slice(start, end + 1));
  } catch {
    throw new Error("AI returned invalid product data");
  }
};

const contentToText = (content: unknown): string => {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => {
        if (typeof part === "string") return part;
        if (!part || typeof part !== "object") return "";
        const value = part as { text?: unknown; content?: unknown };
        if (typeof value.text === "string") return value.text;
        return typeof value.content === "string" ? value.content : "";
      })
      .filter(Boolean)
      .join("\n");
  }
  if (content && typeof content === "object") {
    const value = content as { text?: unknown; content?: unknown };
    if (typeof value.text === "string") return value.text;
    if (typeof value.content === "string") return value.content;
  }
  return "";
};

const supportsImageInput = (model: any) =>
  Array.isArray(model?.architecture?.input_modalities) &&
  model.architecture.input_modalities.some(
    (modality: unknown) => String(modality).toLowerCase() === "image",
  );

const isFreeModel = (model: any) =>
  String(model?.id || "").endsWith(":free") ||
  (String(model?.pricing?.prompt || "") === "0" &&
    String(model?.pricing?.completion || "") === "0");

const waitBeforeRetry = (attempt: number) =>
  new Promise((resolve) =>
    setTimeout(resolve, RETRY_DELAYS_MS[attempt] || RETRY_DELAYS_MS.at(-1)),
  );

const resolveModel = async () => {
  const dedicated = Deno.env.get("PRODUCT_VISION_MODEL")?.trim();
  if (dedicated) return { model: dedicated, source: "PRODUCT_VISION_MODEL" };
  try {
    const url = Deno.env.get("SUPABASE_URL");
    const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!url || !key) throw new Error("Supabase env not configured");
    const { data, error } = await createClient(url, key)
      .from("express_settings")
      .select("value")
      .eq("key", "ai_model")
      .abortSignal(AbortSignal.timeout(5000))
      .maybeSingle();
    if (error) throw error;
    const model = typeof data?.value === "string" ? data.value.trim() : "";
    return model
      ? { model, source: "Database: express_settings.ai_model" }
      : {
          model: DEFAULT_MODEL,
          source:
            "product-vision DEFAULT_MODEL (express_settings.ai_model missing or empty)",
        };
  } catch {
    return {
      model: DEFAULT_MODEL,
      source: "product-vision DEFAULT_MODEL (database setting unavailable)",
    };
  }
};

const loadCatalog = async (apiKey: string) => {
  let lastError;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const response = await fetch(OPENROUTER_MODELS_URL, {
        headers: { Authorization: `Bearer ${apiKey}` },
        signal: AbortSignal.timeout(5000),
      });
      if (!response.ok) {
        const errorText = await response.text();
        throw new Error(
          `Could not check model capabilities (${response.status}): ${errorText.slice(0, 200)}`,
        );
      }

      const payload = await response.json();
      const models = Array.isArray(payload?.data) ? payload.data : [];
      if (!models.length) throw new Error("Empty model catalog");
      return models;
    } catch (error) {
      lastError = error;
    }
    if (!attempt) await waitBeforeRetry(attempt);
  }
  throw lastError;
};

// Only public model metadata is shared within a warm worker.
let catalog: { models: any[]; expires: number } | undefined;
let pending: Promise<any[]> | undefined;
const getCatalog = (apiKey: string) => {
  if (catalog && Date.now() < catalog.expires) return catalog.models;
  return pending ??= loadCatalog(apiKey).then((models) => {
    catalog = { models, expires: Date.now() + 60000 };
    return models;
  }).finally(() => { pending = undefined; });
};

const checkImageSupport = (models: any[], requestedModel: string) => {
  if (requestedModel === "openrouter/free") {
    const freeVisionModel = models.find(
      (model: any) => isFreeModel(model) && supportsImageInput(model),
    );
    if (freeVisionModel)
      return { supported: true, checkedModel: freeVisionModel.id };
    throw new Error(
      "OpenRouter has no available free model that accepts image input",
    );
  } else {
    const selected = models.find(
      (model: any) => model?.id === requestedModel,
    );
    if (!selected) {
      return {
        supported: false,
        checkedModel: requestedModel,
        reason: `Model '${requestedModel}' was not found in OpenRouter`,
      };
    } else if (supportsImageInput(selected)) {
      return { supported: true, checkedModel: requestedModel };
    } else {
      return {
        supported: false,
        checkedModel: requestedModel,
        reason: `Model '${requestedModel}' does not support image input`,
      };
    }
  }
};

serve(async (req) => {
  if (req.method === "OPTIONS")
    return new Response("ok", { headers: corsHeaders });

  let body;
  try {
    body = await req.json();
  } catch {
    return responseJson({ success: false, error: "Invalid request" }, 400);
  }
  if (body?.stream !== true) return generate(body, req.signal);

  const encoder = new TextEncoder();
  const stop = new AbortController();
  const stream = new ReadableStream({
    async start(controller) {
      const send = (data: unknown) => {
        if (!stop.signal.aborted)
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(data)}\n\n`));
      };
      try {
        const result = await generate(body, AbortSignal.any([req.signal, stop.signal]),
          (preview) => send({ preview }));
        send({ result: await result.json() });
      } finally {
        if (!stop.signal.aborted) controller.close();
      }
    },
    cancel() { stop.abort(); },
  });
  return new Response(stream, { headers: {
    ...corsHeaders, "Content-Type": "text/event-stream", "Cache-Control": "no-store",
  } });
});

async function generate(body: any, signal: AbortSignal,
  preview?: (fields: Record<string, string>) => void) {
  const started = Date.now();
  const debug = {
    requestedModel: DEFAULT_MODEL,
    modelSource: "Database setting not yet resolved",
    selectedModel: DEFAULT_MODEL,
    selectionSource: "OpenRouter free router",
    actualModel: null as string | null,
    modelsUsed: [] as string[],
    modelNames: [] as string[],
    events: [] as { message: string; status: string }[],
  };
  const trace = (message: string, status = "info") =>
    debug.events.push({ message, status });
  try {
    const apiKey = Deno.env.get("OPENROUTER_API_KEY");
    if (!apiKey) throw new Error("OPENROUTER_API_KEY is not configured");


    const image = String(body?.image || "");
    const availableCategories = Array.isArray(body?.categories)
      ? body.categories
          .map((value: unknown) => String(value).trim())
          .filter(Boolean)
          .slice(0, 50)
      : [];
    const isDataImage = /^data:image\/(jpeg|jpg|png|webp);base64,/i.test(image);
    const isRemoteImage = /^https:\/\//i.test(image);
    if (!isDataImage && !isRemoteImage) {
      return responseJson(
        {
          success: false,
          error: "A compressed image data URL or HTTPS image URL is required",
        },
        400,
      );
    }
    if (isDataImage && image.length > 8_000_000) {
      return responseJson(
        { success: false, error: "Compressed image is too large" },
        413,
      );
    }
    if (
      isRemoteImage &&
      !/^[a-z0-9-]+\.r2\.cloudflarestorage\.com$|cdn\.expressmart\./i.test(
        new URL(image).hostname,
      )
    ) {
      return responseJson(
        {
          success: false,
          error:
            "This image host is not allowed; upload product media through the app",
        },
        400,
      );
    }

    trace("Reading model from express_settings.ai_model");
    const [configured, models] = await Promise.all([resolveModel(), getCatalog(apiKey)]);
    trace(`Model setup complete in ${Date.now() - started} ms`);
    const preferredModel = configured.model;
    const fallbackModel = DEFAULT_MODEL;
    debug.requestedModel = preferredModel;
    debug.modelSource = configured.source;
    debug.selectedModel = preferredModel;
    debug.selectionSource = configured.source;
    debug.modelsUsed = [preferredModel];
    debug.modelNames = [preferredModel];
    trace(`Requested model: ${preferredModel} — ${configured.source}`);

    // Keep the database model as the primary candidate. Only move to the free
    // fallback when the configured model is known to be invalid or unusable.
    trace(`Checking image support in ${OPENROUTER_MODELS_URL}`);
    const primaryCapability = checkImageSupport(models, preferredModel);
    let requestModels = [preferredModel];
    let selectionSource =
      preferredModel === DEFAULT_MODEL
        ? "OpenRouter free router"
        : configured.source;

    if (!primaryCapability.supported) {
      selectionSource = `Fallback: ${primaryCapability.reason}; using ${fallbackModel}`;
      trace(selectionSource);
      const fallbackCapability = checkImageSupport(models, fallbackModel);
      requestModels = [
        fallbackModel,
        fallbackCapability.checkedModel,
      ].filter(Boolean);
      debug.selectedModel = fallbackModel;
      debug.selectionSource = selectionSource;
      debug.modelsUsed = [
        ...new Set([...(debug.modelsUsed || []), ...requestModels]),
      ];
      debug.modelNames = [
        ...new Set([...(debug.modelNames || []), ...requestModels]),
      ];
      trace(`Catalog check passed: ${fallbackCapability.checkedModel}`, "done");
    } else {
      requestModels = [preferredModel, primaryCapability.checkedModel].filter(
        Boolean,
      );
      debug.selectedModel = preferredModel;
      debug.selectionSource = configured.source;
      debug.modelsUsed = [
        ...new Set([...(debug.modelsUsed || []), ...requestModels]),
      ];
      debug.modelNames = [
        ...new Set([...(debug.modelNames || []), ...requestModels]),
      ];
      trace(`Catalog check passed: ${primaryCapability.checkedModel}`, "done");
    }

    const requestModelsUnique = [...new Set(requestModels.filter(Boolean))];
    debug.modelsUsed = [
      ...new Set([...(debug.modelsUsed || []), ...requestModelsUnique]),
    ];
    debug.modelNames = [
      ...new Set([...(debug.modelNames || []), ...requestModelsUnique]),
    ];
    let openRouterResponse;
    const generationStart = Date.now();
    let lastGenerationError;
    let product;
    for (let attempt = 0; attempt < MAX_RETRIES; attempt += 1) {
      signal.throwIfAborted();
      if (attempt) preview?.({});
      const requestModel =
        requestModelsUnique[Math.min(attempt, requestModelsUnique.length - 1)];
      debug.selectedModel = requestModel;
      debug.selectionSource =
        attempt === 0
          ? selectionSource
          : "Fallback: first free image-capable entry from OpenRouter /api/v1/models";
      debug.modelsUsed = [
        ...new Set([...(debug.modelsUsed || []), requestModel]),
      ];
      debug.modelNames = [
        ...new Set([...(debug.modelNames || []), requestModel]),
      ];
      trace(
        `Provider attempt ${attempt + 1}: ${requestModel} — ${debug.selectionSource}`,
      );
      try {
        openRouterResponse = await fetch(OPENROUTER_URL, {
          method: "POST",
          signal: AbortSignal.any([signal, AbortSignal.timeout(25000)]),
          headers: {
            Authorization: `Bearer ${apiKey}`,
            "Content-Type": "application/json",
            "HTTP-Referer": "https://expressmart.app",
            "X-Title": "ExpressMart Product Creator",
          },
          body: JSON.stringify({
            model: requestModel,
            stream: Boolean(preview),
            provider: { sort: "latency" },
            temperature: 0.2,
            max_tokens: 1200,
            messages: [
              {
                role: "system",
                content:
                  "You create accurate ecommerce drafts from product photos. Carefully inspect visible materials, colors, shape, design, condition, components, controls, labels, and other useful product details. Write a moderately detailed buyer-facing description of about 80-140 words, using the visible details and explaining practical benefits without hype. Never invent exact technical facts, measurements, brand names, model numbers, certifications, or performance claims that are not visible. Return JSON only with category, title, description, specifications, and tags.",
              },
              {
                role: "user",
                content: [
                  {
                    type: "text",
                    text: `Analyze this product image and create a detailed but honest listing draft.${body?.category ? ` Current category context: ${String(body.category)}.` : ""} Available store categories: ${availableCategories.length ? availableCategories.join(", ") : "none provided"}. Return fields in this order: {"title":"string","category":"string","description":"string","specifications":[{"key":"string","value":"string"}],"tags":["string"]}. Choose one available category or an empty string if none fits. Make the description about 80-140 words and naturally incorporate the visible product details, likely use, appearance, materials, components, and practical benefits. Extract 4-8 useful specifications when the image supports them, such as color, material, style, dimensions, included components, controls, compatibility, or condition. Use an empty array for details that cannot be determined confidently.`,
                  },
                  { type: "image_url", image_url: { url: image } },
                ],
              },
            ],
          }),
        });
        if (openRouterResponse.ok) {
          const result = preview && openRouterResponse.headers.get("content-type")?.includes("text/event-stream")
            ? await readVisionStream(openRouterResponse, preview)
            : await openRouterResponse.json();
          const content = result?.choices?.[0]?.message?.content;
          try {
            product = extractJson(contentToText(content));
            debug.actualModel =
              typeof result?.model === "string" ? result.model : null;
            break;
          } catch (error) {
            lastGenerationError = error;
            trace(
              "Provider returned an unreadable product draft; retrying",
              "error",
            );
          }
        } else {
          const errorText = await openRouterResponse.text();
          if ([400, 401, 402, 403, 413, 422].includes(openRouterResponse.status)) {
            return responseJson({ success: false, error: `Vision request rejected (${openRouterResponse.status})`, debug }, 502);
          }
          lastGenerationError = new Error(
            `Vision model error (${openRouterResponse.status}): ${errorText.slice(0, 300)}`,
          );
        }
      } catch (error) {
        lastGenerationError = error;
      }
      trace(
        `Provider attempt ${attempt + 1} failed; ${attempt < MAX_RETRIES - 1 ? "retrying selected image-capable model" : "stopping"}`,
        "error",
      );
      if (attempt < MAX_RETRIES - 1) await waitBeforeRetry(attempt);
    }
    if (!product)
      throw lastGenerationError || new Error("Vision model request failed");
    trace(
      `Response model: ${debug.actualModel || "not reported by provider"}`,
      "done",
    );
    trace(`Generation took ${Date.now() - generationStart} ms. Server total ${Date.now() - started} ms`, "done");
    return responseJson({ success: true, product, debug });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    trace(message, "error");
    return responseJson({ success: false, error: message, debug }, 500);
  }
}
