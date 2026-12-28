import { z } from "zod";
import { AppError } from "./errors.js";
const ApiErrorPayloadSchema = z
    .object({
    error: z.string().optional(),
    message: z.string().optional()
})
    .passthrough();
const HealthResponseSchema = z
    .object({
    ok: z.boolean(),
    running: z.boolean().optional(),
    browserConnected: z.boolean(),
    version: z.string().optional(),
    consecutiveFailures: z.number().optional(),
    activeOps: z.number().optional()
})
    .passthrough();
const PresetInfoSchema = z
    .object({
    locale: z.string(),
    timezoneId: z.string(),
    geolocation: z
        .object({
        latitude: z.number(),
        longitude: z.number()
    })
        .optional()
})
    .passthrough();
const PresetsResponseSchema = z
    .object({
    presets: z.record(z.string(), PresetInfoSchema)
})
    .passthrough();
const CreateTabRawResponseSchema = z
    .object({
    tabId: z.string().optional(),
    id: z.string().optional(),
    tab: z
        .object({
        id: z.string().optional()
    })
        .optional(),
    url: z.string().optional(),
    title: z.string().optional()
})
    .passthrough();
const NavigateRawResponseSchema = z
    .object({
    url: z.string().optional(),
    title: z.string().optional(),
    refsAvailable: z.boolean().optional()
})
    .passthrough();
const ClickRawResponseSchema = z
    .object({
    success: z.boolean().optional(),
    navigated: z.boolean().optional(),
    refsAvailable: z.boolean().optional()
})
    .passthrough();
const SnapshotRawResponseSchema = z
    .object({
    url: z.string().optional(),
    snapshot: z.string().optional(),
    refsCount: z.number().optional(),
    truncated: z.boolean().optional(),
    totalChars: z.number().optional(),
    hasMore: z.boolean().optional(),
    nextOffset: z.number().nullable().optional()
})
    .passthrough();
const NavigationActionRawResponseSchema = z
    .object({
    url: z.string().optional(),
    title: z.string().optional(),
    refsAvailable: z.boolean().optional()
})
    .passthrough();
const YouTubeTranscriptResponseSchema = z
    .object({
    status: z.string(),
    transcript: z.string().optional(),
    video_url: z.string().optional(),
    video_id: z.string(),
    video_title: z.string().optional(),
    language: z.string().optional(),
    total_words: z.number().optional(),
    available_languages: z
        .array(z
        .object({
        code: z.string(),
        name: z.string(),
        kind: z.string()
    })
        .passthrough())
        .optional(),
    message: z.string().optional(),
    code: z.number().optional()
})
    .passthrough();
const LinksRawResponseSchema = z
    .object({
    links: z
        .array(z
        .object({
        text: z.string().optional(),
        href: z.string().optional()
    })
        .passthrough())
        .optional()
})
    .passthrough();
const StatsResponseSchema = z
    .object({
    visitedUrls: z.array(z.string()).optional()
})
    .passthrough();
const WaitForReadyResponseSchema = z.object({
    ready: z.boolean()
});
const ScrollPositionSchema = z
    .object({
    scrollTop: z.number(),
    scrollLeft: z.number(),
    scrollHeight: z.number(),
    clientHeight: z.number(),
    scrollWidth: z.number(),
    clientWidth: z.number()
})
    .passthrough();
const ScrollElementResponseSchema = z
    .object({
    ok: z.boolean(),
    scrollPosition: ScrollPositionSchema
})
    .passthrough();
const EvaluateResponseSchema = z
    .object({
    ok: z.boolean(),
    result: z.unknown().optional(),
    resultType: z.string().optional(),
    truncated: z.boolean().optional(),
    error: z.string().optional(),
    errorType: z.string().optional()
})
    .passthrough();
const ToggleDisplayResponseSchema = z
    .object({
    ok: z.boolean(),
    headless: z.union([z.boolean(), z.literal("virtual")]),
    message: z.string(),
    userId: z.string(),
    tabsInvalidated: z.boolean().optional(),
    vncUrl: z.string().optional()
})
    .passthrough();
const LONG_TEXT_THRESHOLD = parseInt(process.env.CAMOFOX_LONG_TEXT_THRESHOLD || "400", 10);
function buildLongTextEvaluateExpression(selector, text) {
    return `(() => {
    const selector = ${JSON.stringify(selector)};
    const text = ${JSON.stringify(text)};
    const element = document.querySelector(selector);

    if (!element) {
      throw new Error("Element not found for selector: " + selector);
    }

    if (element instanceof HTMLInputElement) {
      const valueSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
      if (!valueSetter) {
        throw new Error("Unable to set input value");
      }
      valueSetter.call(element, text);
      element.dispatchEvent(new Event("input", { bubbles: true }));
      element.dispatchEvent(new Event("change", { bubbles: true }));
      return { applied: true, mode: "input" };
    }

    if (element instanceof HTMLTextAreaElement) {
      const valueSetter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set;
      if (!valueSetter) {
        throw new Error("Unable to set textarea value");
      }
      valueSetter.call(element, text);
      element.dispatchEvent(new Event("input", { bubbles: true }));
      element.dispatchEvent(new Event("change", { bubbles: true }));
      return { applied: true, mode: "textarea" };
    }

    if (element instanceof HTMLElement && element.isContentEditable) {
      element.focus();

      const inserted = typeof document.execCommand === "function"
        ? document.execCommand("insertText", false, text)
        : false;

      if (!inserted) {
        element.textContent = text;
      }

      element.dispatchEvent(new Event("input", { bubbles: true }));
      element.dispatchEvent(new Event("change", { bubbles: true }));
      return { applied: true, mode: "contenteditable" };
    }

    throw new Error("Long text fallback supports input, textarea, or contenteditable elements only");
  })()`;
}
const CookieExportSchema = z
    .object({
    name: z.string(),
    value: z.string(),
    domain: z.string(),
    path: z.string(),
    expires: z.number().optional(),
    httpOnly: z.boolean().optional(),
    secure: z.boolean().optional(),
    sameSite: z.enum(["Strict", "Lax", "None"]).optional()
})
    .passthrough();
// Response can be array of cookies or {cookies: [...]}
const CookieExportResponseSchema = z.union([
    z.array(CookieExportSchema),
    z
        .object({
        cookies: z.array(CookieExportSchema)
    })
        .passthrough()
]);
export class CamofoxClient {
    baseUrl;
    timeout;
    apiKey;
    constructor(config) {
        this.baseUrl = config.camofoxUrl.replace(/\/$/, "");
        this.timeout = config.timeout;
        this.apiKey = config.apiKey;
    }
    async healthCheck() {
        return this.requestJson("/health", { method: "GET" }, HealthResponseSchema);
    }
    async listPresets() {
        try {
            return await this.requestJson("/presets", { method: "GET" }, PresetsResponseSchema);
        }
        catch (error) {
            // The CamoFox API currently maps all 404s to TAB_NOT_FOUND. If /presets
            // isn't supported by the camofox-browser server (v2.0.0+), degrade
            // gracefully by returning an empty preset list.
            if (error instanceof AppError && error.code === "TAB_NOT_FOUND" && error.status === 404) {
                return { presets: {} };
            }
            throw error;
        }
    }
    async createTab(params) {
        const response = await this.requestJson("/tabs", {
            method: "POST",
            body: JSON.stringify(params)
        }, CreateTabRawResponseSchema);
        const tabId = response.tabId ??
            response.id ??
            response.tab?.id;
        if (!tabId) {
            throw new AppError("INTERNAL_ERROR", "CamoFox did not return a valid tab ID");
        }
        return {
            tabId,
            url: response.url ?? params.url ?? "about:blank",
            title: response.title
        };
    }
    async closeTab(tabId, userId) {
        await this.requestNoContent(`/tabs/${encodeURIComponent(tabId)}`, {
            method: "DELETE",
            body: JSON.stringify({ userId })
        });
    }
    async navigate(tabId, url, userId) {
        const response = await this.requestJson(`/tabs/${encodeURIComponent(tabId)}/navigate`, {
            method: "POST",
            body: JSON.stringify({ url, userId })
        }, NavigateRawResponseSchema);
        return {
            url: response.url ?? url,
            title: response.title,
            refsAvailable: response.refsAvailable
        };
    }
    async navigateMacro(tabId, macro, query, userId) {
        const response = await this.requestJson(`/tabs/${encodeURIComponent(tabId)}/navigate`, {
            method: "POST",
            body: JSON.stringify({ macro, query, userId })
        }, NavigateRawResponseSchema);
        return {
            url: response.url ?? "",
            title: response.title,
            refsAvailable: response.refsAvailable
        };
    }
    async goBack(tabId, userId) {
        const response = await this.requestJson(`/tabs/${encodeURIComponent(tabId)}/back`, {
            method: "POST",
            body: JSON.stringify({ userId })
        }, NavigationActionRawResponseSchema);
        return {
            url: response.url ?? "",
            title: response.title,
            refsAvailable: response.refsAvailable
        };
    }
    async goForward(tabId, userId) {
        const response = await this.requestJson(`/tabs/${encodeURIComponent(tabId)}/forward`, {
            method: "POST",
            body: JSON.stringify({ userId })
        }, NavigationActionRawResponseSchema);
        return {
            url: response.url ?? "",
            title: response.title,
            refsAvailable: response.refsAvailable
        };
    }
    async refresh(tabId, userId) {
        const response = await this.requestJson(`/tabs/${encodeURIComponent(tabId)}/refresh`, {
            method: "POST",
            body: JSON.stringify({ userId })
        }, NavigationActionRawResponseSchema);
        return {
            url: response.url ?? "",
            title: response.title,
            refsAvailable: response.refsAvailable
        };
    }
    async click(tabId, params, userId) {
        const response = await this.requestJson(`/tabs/${encodeURIComponent(tabId)}/click`, {
            method: "POST",
            body: JSON.stringify({ ...params, userId })
        }, ClickRawResponseSchema);
        return {
            success: response.success ?? true,
            navigated: response.navigated ?? false,
            refsAvailable: response.refsAvailable
        };
    }
    async typeText(tabId, locator, text, userId) {
        await this.requestNoContent(`/tabs/${encodeURIComponent(tabId)}/type`, {
            method: "POST",
            body: JSON.stringify({ ...locator, text, userId })
        });
    }
    async smartTypeText(tabId, locator, text, userId) {
        if (text.length < LONG_TEXT_THRESHOLD) {
            await this.typeText(tabId, locator, text, userId);
            return;
        }
        if (locator.ref && !locator.selector) {
            throw new AppError("VALIDATION_ERROR", "Long text with ref-only is not supported; please provide a CSS selector for long text input");
        }
        if (!locator.selector) {
            throw new AppError("VALIDATION_ERROR", "A CSS selector is required for long text input");
        }
        try {
            const result = await this.evaluate(tabId, buildLongTextEvaluateExpression(locator.selector, text), userId);
            if (!result.ok) {
                throw new AppError(/element|selector/i.test(result.error ?? "") ? "ELEMENT_NOT_FOUND" : "INTERNAL_ERROR", result.error ?? "Long text input failed");
            }
        }
        catch (error) {
            if (error instanceof AppError && error.code === "API_KEY_REQUIRED") {
                throw new AppError("API_KEY_REQUIRED", "Evaluate fallback requires API key. Set CAMOFOX_API_KEY for long text support.", error.status);
            }
            throw error;
        }
    }
    async pressKey(tabId, key, userId) {
        await this.requestNoContent(`/tabs/${encodeURIComponent(tabId)}/press`, {
            method: "POST",
            body: JSON.stringify({ key, userId })
        });
    }
    async scroll(tabId, direction, amount, userId) {
        await this.requestNoContent(`/tabs/${encodeURIComponent(tabId)}/scroll`, {
            method: "POST",
            body: JSON.stringify({ direction, amount, userId })
        });
    }
    async scrollElement(tabId, params, userId) {
        const response = await this.requestJson(`/tabs/${encodeURIComponent(tabId)}/scroll-element`, {
            method: "POST",
            body: JSON.stringify({ ...params, userId })
        }, ScrollElementResponseSchema);
        return {
            ok: response.ok,
            scrollPosition: response.scrollPosition
        };
    }
    async evaluate(tabId, expression, userId, timeout) {
        const response = await this.requestJson(`/tabs/${encodeURIComponent(tabId)}/evaluate`, {
            method: "POST",
            body: JSON.stringify({
                expression,
                userId,
                ...(timeout !== undefined ? { timeout } : {})
            }),
            requireApiKey: true
        }, EvaluateResponseSchema);
        return {
            ok: response.ok,
            result: response.result,
            resultType: response.resultType,
            truncated: response.truncated,
            error: response.error,
            errorType: response.errorType
        };
    }
    async waitForReady(tabId, userId, timeout, waitForNetwork) {
        return this.requestJson(`/tabs/${encodeURIComponent(tabId)}/wait`, {
            method: "POST",
            body: JSON.stringify({
                userId,
                timeout: timeout ?? 10000,
                waitForNetwork: waitForNetwork ?? true
            })
        }, WaitForReadyResponseSchema);
    }
    async hover(tabId, params, userId) {
        await this.requestJson("/act", {
            method: "POST",
            body: JSON.stringify({
                kind: "hover",
                targetId: tabId,
                userId,
                ...(params.ref ? { ref: params.ref } : {}),
                ...(params.selector ? { selector: params.selector } : {})
            })
        }, z.unknown());
    }
    async waitForText(tabId, userId, text, timeoutMs) {
        const timeout = timeoutMs ?? 10000;
        const pollInterval = 500;
        const startedAt = Date.now();
        const targetText = text.toLowerCase();
        while (Date.now() - startedAt < timeout) {
            try {
                const snapshot = await this.snapshot(tabId, userId);
                if (snapshot.snapshot.toLowerCase().includes(targetText)) {
                    return;
                }
            }
            catch {
                // Continue polling until timeout
            }
            await new Promise((resolve) => {
                setTimeout(resolve, pollInterval);
            });
        }
        throw new AppError("TIMEOUT", `Text \"${text}\" not found within ${timeout}ms`);
    }
    async closeSession(userId) {
        await this.requestNoContent(`/sessions/${encodeURIComponent(userId)}`, {
            method: "DELETE"
        });
    }
    async toggleDisplay(userId, headless) {
        return this.requestJson(`/sessions/${encodeURIComponent(userId)}/toggle-display`, {
            method: "POST",
            body: JSON.stringify({ headless })
        }, ToggleDisplayResponseSchema);
    }
    async snapshot(tabId, userId, offset) {
        const params = new URLSearchParams({ userId });
        if (offset !== undefined) {
            params.set("offset", String(offset));
        }
        const response = await this.requestJson(`/tabs/${encodeURIComponent(tabId)}/snapshot?${params.toString()}`, {
            method: "GET"
        }, SnapshotRawResponseSchema);
        return {
            url: response.url ?? "",
            snapshot: response.snapshot ?? "",
            refsCount: response.refsCount ?? 0,
            truncated: response.truncated,
            totalChars: response.totalChars,
            hasMore: response.hasMore,
            nextOffset: response.nextOffset
        };
    }
    async youtubeTranscript(url, languages) {
        return this.requestJson("/youtube/transcript", {
            method: "POST",
            body: JSON.stringify({
                url,
                languages: languages || ["en"]
            })
        }, YouTubeTranscriptResponseSchema);
    }
    async screenshot(tabId, userId, fullPage = false) {
        const params = new URLSearchParams();
        params.set("userId", userId);
        if (fullPage) {
            params.set("fullPage", "true");
        }
        const binary = await this.requestBinary(`/tabs/${encodeURIComponent(tabId)}/screenshot?${params.toString()}`, {
            method: "GET"
        });
        return Buffer.from(binary);
    }
    async getLinks(tabId, userId) {
        return this.getLinksWithOptions(tabId, userId);
    }
    async getLinksWithOptions(tabId, userId, options) {
        const params = new URLSearchParams();
        params.set("userId", userId);
        if (options?.scope) {
            params.set("scope", options.scope);
        }
        if (options?.extension) {
            params.set("extension", options.extension);
        }
        if (options?.downloadOnly !== undefined) {
            params.set("downloadOnly", options.downloadOnly ? "true" : "false");
        }
        const response = await this.requestJson(`/tabs/${encodeURIComponent(tabId)}/links?${params.toString()}`, {
            method: "GET"
        }, LinksRawResponseSchema);
        const links = response.links ?? [];
        return {
            links: links.map((item) => ({
                text: item.text ?? "",
                href: item.href ?? ""
            }))
        };
    }
    // Download management
    async listTabDownloads(tabId, userId, filters) {
        const params = new URLSearchParams();
        params.set("userId", userId);
        if (filters?.status)
            params.set("status", filters.status);
        if (filters?.extension)
            params.set("extension", filters.extension);
        if (filters?.mimeType)
            params.set("mimeType", filters.mimeType);
        if (filters?.minSize !== undefined)
            params.set("minSize", String(filters.minSize));
        if (filters?.maxSize !== undefined)
            params.set("maxSize", String(filters.maxSize));
        if (filters?.sort)
            params.set("sort", filters.sort);
        if (filters?.limit !== undefined)
            params.set("limit", String(filters.limit));
        if (filters?.offset !== undefined)
            params.set("offset", String(filters.offset));
        return this.requestJson(`/tabs/${encodeURIComponent(tabId)}/downloads?${params.toString()}`, { method: "GET" }, z.unknown());
    }
    async listUserDownloads(userId, filters) {
        const params = new URLSearchParams();
        if (filters?.status)
            params.set("status", filters.status);
        if (filters?.extension)
            params.set("extension", filters.extension);
        if (filters?.mimeType)
            params.set("mimeType", filters.mimeType);
        if (filters?.minSize !== undefined)
            params.set("minSize", String(filters.minSize));
        if (filters?.maxSize !== undefined)
            params.set("maxSize", String(filters.maxSize));
        if (filters?.sort)
            params.set("sort", filters.sort);
        if (filters?.limit !== undefined)
            params.set("limit", String(filters.limit));
        if (filters?.offset !== undefined)
            params.set("offset", String(filters.offset));
        const query = params.toString();
        return this.requestJson(`/users/${encodeURIComponent(userId)}/downloads${query ? `?${query}` : ""}`, { method: "GET" }, z.unknown());
    }
    async getDownload(downloadId, userId) {
        const params = new URLSearchParams();
        params.set("userId", userId);
        return this.requestJson(`/downloads/${encodeURIComponent(downloadId)}?${params.toString()}`, { method: "GET" }, z.unknown());
    }
    async getDownloadContent(downloadId, userId) {
        const params = new URLSearchParams();
        params.set("userId", userId);
        const binary = await this.requestBinary(`/downloads/${encodeURIComponent(downloadId)}/content?${params.toString()}`, { method: "GET" });
        return Buffer.from(binary);
    }
    async deleteDownload(downloadId, userId) {
        return this.requestJson(`/downloads/${encodeURIComponent(downloadId)}`, {
            method: "DELETE",
            body: JSON.stringify({ userId })
        }, z.unknown());
    }
    // Resource extraction
    async extractResources(tabId, params) {
        return this.requestJson(`/tabs/${encodeURIComponent(tabId)}/extract-resources`, {
            method: "POST",
            body: JSON.stringify(params)
        }, z.unknown());
    }
    async extractStructured(tabId, params) {
        return this.requestJson(`/tabs/${encodeURIComponent(tabId)}/extract-structured`, {
            method: "POST",
            body: JSON.stringify(params)
        }, z.unknown());
    }
    async batchDownload(tabId, params) {
        return this.requestJson(`/tabs/${encodeURIComponent(tabId)}/batch-download`, {
            method: "POST",
            body: JSON.stringify(params)
        }, z.unknown());
    }
    async resolveBlobs(tabId, userId, urls) {
        return this.requestJson(`/tabs/${encodeURIComponent(tabId)}/resolve-blobs`, {
            method: "POST",
            body: JSON.stringify({ userId, urls })
        }, z.unknown());
    }
    async getStats(tabId, userId) {
        return this.requestJson(`/tabs/${encodeURIComponent(tabId)}/stats?userId=${encodeURIComponent(userId)}`, {
            method: "GET"
        }, StatsResponseSchema);
    }
    async exportCookies(tabId, userId) {
        const response = await this.requestJson(`/tabs/${encodeURIComponent(tabId)}/cookies?userId=${encodeURIComponent(userId)}`, { method: "GET" }, CookieExportResponseSchema);
        return Array.isArray(response) ? response : response.cookies;
    }
    async importCookies(userId, cookies, tabId) {
        const MAX_COOKIES_PER_REQUEST = 500;
        if (cookies.length <= MAX_COOKIES_PER_REQUEST) {
            await this.requestNoContent(`/sessions/${encodeURIComponent(userId)}/cookies`, {
                method: "POST",
                body: JSON.stringify({ cookies, ...(tabId && { tabId }) }),
                requireApiKey: true
            });
            return;
        }
        for (let i = 0; i < cookies.length; i += MAX_COOKIES_PER_REQUEST) {
            const batch = cookies.slice(i, i + MAX_COOKIES_PER_REQUEST);
            await this.requestNoContent(`/sessions/${encodeURIComponent(userId)}/cookies`, {
                method: "POST",
                body: JSON.stringify({ cookies: batch, ...(tabId && { tabId }) }),
                requireApiKey: true
            });
        }
    }
    async requestJson(path, init, schema) {
        const response = await this.request(path, init);
        const rawBody = await response.text();
        if (!rawBody || rawBody.trim().length === 0) {
            throw new AppError("INTERNAL_ERROR", `Expected JSON response from ${path} but received empty body (status ${response.status})`);
        }
        let json;
        try {
            json = JSON.parse(rawBody);
        }
        catch {
            throw new AppError("INTERNAL_ERROR", `Expected JSON response from ${path} but received non-JSON body (status ${response.status})`);
        }
        const parsed = schema.safeParse(json);
        if (!parsed.success) {
            throw new AppError("INTERNAL_ERROR", `Unexpected response from CamoFox API: ${parsed.error.issues.map((issue) => issue.message).join(", ")}`);
        }
        return parsed.data;
    }
    async requestBinary(path, init) {
        const response = await this.request(path, init);
        return response.arrayBuffer();
    }
    async requestNoContent(path, init) {
        await this.request(path, init);
    }
    async request(path, init) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), this.timeout);
        try {
            const headers = new Headers();
            headers.set("content-type", "application/json");
            if (this.apiKey) {
                headers.set("x-api-key", this.apiKey);
                headers.set("authorization", `Bearer ${this.apiKey}`);
            }
            if (init.headers) {
                const extra = new Headers(init.headers);
                extra.forEach((value, key) => {
                    headers.set(key, value);
                });
            }
            const response = await fetch(`${this.baseUrl}${path}`, {
                ...init,
                headers,
                signal: controller.signal
            });
            if (!response.ok) {
                throw await this.buildHttpError(response);
            }
            return response;
        }
        catch (error) {
            if (error instanceof AppError) {
                throw error;
            }
            if (error instanceof Error && error.name === "AbortError") {
                throw new AppError("TIMEOUT", `CamoFox API request timed out after ${this.timeout}ms`);
            }
            if (error instanceof Error) {
                throw new AppError("CONNECTION_REFUSED", `Failed to connect to CamoFox API: ${error.message}`);
            }
            throw new AppError("INTERNAL_ERROR", "Unknown error while calling CamoFox API");
        }
        finally {
            clearTimeout(timer);
        }
    }
    async buildHttpError(response) {
        let message = `CamoFox API request failed with ${response.status}`;
        const rawBody = await response.text();
        if (rawBody) {
            try {
                const json = JSON.parse(rawBody);
                const parsed = ApiErrorPayloadSchema.safeParse(json);
                if (parsed.success) {
                    const body = parsed.data;
                    message = body.error ?? body.message ?? rawBody;
                }
                else {
                    message = rawBody;
                }
            }
            catch {
                message = rawBody;
            }
        }
        if (response.status === 404) {
            return new AppError("TAB_NOT_FOUND", message, response.status);
        }
        if (response.status === 401 || response.status === 403) {
            const hint = "CAMOFOX_API_KEY is required for this operation";
            const combined = message.toLowerCase().includes("camofox_api_key")
                ? message
                : `${hint} (${response.status}): ${message}`;
            return new AppError("API_KEY_REQUIRED", combined, response.status);
        }
        if (response.status === 400 && /element|ref|selector/i.test(message)) {
            return new AppError("ELEMENT_NOT_FOUND", message, response.status);
        }
        if (response.status >= 500) {
            return new AppError("NAVIGATION_FAILED", message, response.status);
        }
        return new AppError("INTERNAL_ERROR", message, response.status);
    }
}
//# sourceMappingURL=client.js.map