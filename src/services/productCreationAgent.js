// One cancellable owner for preparation, requests, validation and retry delays.
export const abortError = () =>
  Object.assign(new Error("Agent cancelled"), { name: "AbortError" });

export const agentTask = (task, signal, timeoutMs = 120000) =>
  new Promise((resolve, reject) => {
    if (signal.aborted) return reject(abortError());
    const controller = new AbortController();
    let timer;
    const finish = (callback, value) => {
      clearTimeout(timer);
      signal.removeEventListener("abort", cancel);
      callback(value);
    };
    const cancel = () => {
      controller.abort();
      finish(reject, abortError());
    };
    signal.addEventListener("abort", cancel, { once: true });
    timer = setTimeout(() => {
      controller.abort();
      finish(reject, new Error("Agent request timed out"));
    }, timeoutMs);
    Promise.resolve()
      .then(() => {
        if (controller.signal.aborted) throw abortError();
        return task(controller.signal);
      })
      .then(
        (value) => finish(resolve, value),
        (error) => finish(reject, error),
      );
  });

export const agentDelay = (ms, signal) =>
  new Promise((resolve, reject) => {
    if (signal.aborted) return reject(abortError());
    const cancel = () => {
      clearTimeout(timer);
      signal.removeEventListener("abort", cancel);
      reject(abortError());
    };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", cancel);
      resolve();
    }, ms);
    signal.addEventListener("abort", cancel, { once: true });
  });

export const validateProductDraft = (product) => {
  if (
    !product ||
    typeof product.title !== "string" ||
    !product.title.trim() ||
    typeof product.description !== "string" ||
    !product.description.trim() ||
    typeof product.category !== "string" ||
    !Array.isArray(product.tags) ||
    !product.tags.every((tag) => typeof tag === "string") ||
    !Array.isArray(product.specifications) ||
    !product.specifications.every(
      (spec) =>
        spec && typeof spec.key === "string" && typeof spec.value === "string",
    )
  ) {
    throw new Error("AI returned an incomplete or invalid draft");
  }
  return product;
};

export const runProductCreationAgent = async ({
  prepare,
  request,
  signal,
  onEvent,
  onDebug,
  delay = agentDelay,
  timeoutMs = 120000,
}) => {
  const started = Date.now();
  let image;
  for (let attempt = 1; !signal.aborted; attempt += 1) {
    const emit = (message, status = "info") =>
      onEvent({ message, status, attempt });
    try {
      emit(`Attempt ${attempt}: preparing product image`, "active");
      if (!image) {
        image = await agentTask(prepare, signal, timeoutMs);
        emit(`Image ready in ${Date.now() - started} ms`);
      }
      emit(
        "Requesting vision analysis; awaiting server model selection",
        "active",
      );
      const result = await agentTask(
        (requestSignal) => request(image, requestSignal),
        signal,
        timeoutMs,
      );
      if (signal.aborted) throw abortError();
      const debugPayload = result?.debug ?? result?.data?.debug ?? null;
      if (debugPayload) onDebug?.(debugPayload);
      for (const event of debugPayload?.events || []) {
        emit(event.message, event.status || "info");
      }
      if (!result?.success) {
        // The edge function already retries provider failures.
        throw Object.assign(new Error(result?.error || "Vision request failed"), {
          retryable: false,
        });
      }
      emit("Validating generated draft", "active");
      const product = validateProductDraft(result.product);
      emit(`Draft validated in ${Date.now() - started} ms total`, "done");
      return product;
    } catch (error) {
      if (signal.aborted) throw abortError();
      emit(error?.message || "Generation failed", "error");
      if (!image || attempt >= 2 || error?.retryable === false ||
          Date.now() - started >= 15000) throw error;
      const delayMs = 500;
      emit(`Retrying in ${delayMs / 1000}s. Cancel to stop.`, "waiting");
      await delay(delayMs, signal);
    }
  }
  throw abortError();
};

// One validated draft per mounted seller screen. Never persist photos or inventory.
export function createDraftCache() {
  let last;
  return {
    read(image, context) {
      if (!last || last.expires <= Date.now()) last = undefined;
      return last && last.image === image && last.context === context
        ? last.product : null;
    },
    save(image, context, draft) {
      const { title, category, description, specifications, tags } = validateProductDraft(draft);
      last = { image, context, expires: Date.now() + 300000,
        product: { title, category, description, specifications, tags } };
    },
  };
}

export function draftFailureMessage(error) {
  if (/429|rate.limit/i.test(error?.message || "")) {
    return "Tag AI is busy. Try again in a minute or continue manually.";
  }
  return "Couldn't create the draft. Try again or enter the details manually.";
}
