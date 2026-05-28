/**
 * @file prompt-translate.ts
 * @author pi
 * @brief Pi extension that translates Chinese input to English.
 *        Manual translation via Alt+T shortcut with persistent cache.
 * @date 2026-05-28
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import type {
	ExtensionAPI,
	ExtensionContext,
} from "@earendil-works/pi-coding-agent";
import { complete, type Model, type UserMessage } from "@earendil-works/pi-ai";
import { Key } from "@earendil-works/pi-tui";

const WIDGET_ID = "prompt-translate";
const CACHE_LIMIT = 200;
const MAX_SOURCE_CHARS = 1200;

type CacheEntry = {
	text: string;
	result: string;
};

type TranslationSettings = {
	provider?: string;
	model?: string;
	targetLanguage?: string;
	systemPrompt?: string;
	autoTranslate?: boolean;
	previewBeforeSend?: boolean;
};

// ---- Language detection ----

function hasChinese(text: string): boolean {
	return /[\u3400-\u9fff\uf900-\ufaff]/u.test(text);
}

// ---- Utilities ----

function normalizeInput(text: string): string {
	return text.trim().slice(0, MAX_SOURCE_CHARS);
}

function getAgentDir(): string {
	return (
		process.env.PI_CODING_AGENT_DIR ?? path.join(os.homedir(), ".pi", "agent")
	);
}

function getSettingsPath(): string {
	return path.join(getAgentDir(), "settings.json");
}

function getCachePath(): string {
	return path.join(getAgentDir(), "prompt-translate-cache.json");
}

// ---- Settings ----

function readTranslationSettings(): TranslationSettings {
	try {
		const raw = fs.readFileSync(getSettingsPath(), "utf8");
		const settings = JSON.parse(raw) as {
			promptTranslate?: TranslationSettings;
		};
		return settings.promptTranslate ?? {};
	} catch {
		return {};
	}
}

function writeTranslationSettings(next: TranslationSettings): void {
	const settingsPath = getSettingsPath();
	let root: Record<string, unknown> = {};
	try {
		const raw = fs.readFileSync(settingsPath, "utf8");
		root = JSON.parse(raw) as Record<string, unknown>;
	} catch {
		root = {};
	}
	root.promptTranslate = next;
	fs.writeFileSync(settingsPath, `${JSON.stringify(root, null, 2)}\n`, "utf8");
}

function getTargetLanguage(settings = readTranslationSettings()): string {
	return settings.targetLanguage ?? "English";
}

function setAutoTranslate(enabled: boolean): TranslationSettings {
	const next = { ...readTranslationSettings(), autoTranslate: enabled };
	writeTranslationSettings(next);
	return next;
}

function toggleAutoTranslate(): TranslationSettings {
	const current = readTranslationSettings();
	const next = { ...current, autoTranslate: !current.autoTranslate };
	writeTranslationSettings(next);
	return next;
}

// ---- Persistent cache ----

function loadCache(): CacheEntry[] {
	try {
		const raw = fs.readFileSync(getCachePath(), "utf8");
		const parsed = JSON.parse(raw) as CacheEntry[];
		if (Array.isArray(parsed)) return parsed.slice(0, CACHE_LIMIT);
	} catch {
		/* file missing or corrupt */
	}
	return [];
}

let saveCacheTimer: ReturnType<typeof setTimeout> | null = null;

function saveCache(cache: CacheEntry[]): void {
	if (saveCacheTimer) clearTimeout(saveCacheTimer);
	saveCacheTimer = setTimeout(() => {
		try {
			fs.writeFileSync(
				getCachePath(),
				JSON.stringify(cache.slice(0, CACHE_LIMIT)),
				"utf8",
			);
		} catch {
			/* ignore */
		}
	}, 1000);
}

function cacheGet(cache: CacheEntry[], text: string): string | undefined {
	return cache.find((entry) => entry.text === text)?.result;
}

function cacheSet(cache: CacheEntry[], text: string, result: string): void {
	const idx = cache.findIndex((entry) => entry.text === text);
	if (idx >= 0) cache.splice(idx, 1);
	cache.unshift({ text, result });
	cache.splice(CACHE_LIMIT);
	saveCache(cache);
}

// ---- Model ----

function selectTranslationModel(ctx: ExtensionContext): Model {
	const settings = readTranslationSettings();
	if (!settings.provider && !settings.model) {
		if (!ctx.model) throw new Error("No model selected");
		return ctx.model;
	}
	if (!settings.provider || !settings.model) {
		throw new Error(
			'settings.json promptTranslate requires both "provider" and "model"',
		);
	}
	const model = ctx.modelRegistry.find(settings.provider, settings.model);
	if (!model)
		throw new Error(
			`Translation model not found: ${settings.provider}/${settings.model}`,
		);
	return model;
}

// ---- System prompt ----

function buildSystemPrompt(settings: TranslationSettings): string {
	if (settings.systemPrompt?.trim()) return settings.systemPrompt.trim();
	const targetLanguage = getTargetLanguage(settings);
	return `You are a concise translation engine.
Translate the user's text into natural, clear ${targetLanguage}.
Rules:
- Output only the ${targetLanguage} translation.
- Preserve code identifiers, paths, commands, URLs, and markdown formatting.
- Do not answer the user's request; only translate it.
- If the input is already ${targetLanguage} or needs no translation, return it unchanged.`;
}

// ---- Translation ----

async function translateWithModel(
	ctx: ExtensionContext,
	source: string,
	signal?: AbortSignal,
): Promise<string> {
	const text = normalizeInput(source);
	if (!text) throw new Error("No text to translate");

	const settings = readTranslationSettings();
	const model = selectTranslationModel(ctx);
	const auth = await ctx.modelRegistry.getApiKeyAndHeaders(model);
	if (!auth.ok || !auth.apiKey) {
		throw new Error(auth.ok ? `No API key for ${model.provider}` : auth.error);
	}

	const userMessage: UserMessage = {
		role: "user",
		content: [{ type: "text", text }],
		timestamp: Date.now(),
	};

	const response = await complete(
		model,
		{ systemPrompt: buildSystemPrompt(settings), messages: [userMessage] },
		{ apiKey: auth.apiKey, headers: auth.headers, signal },
	);

	if (response.stopReason === "aborted") throw new Error("Translation aborted");

	return response.content
		.filter(
			(part): part is { type: "text"; text: string } => part.type === "text",
		)
		.map((part) => part.text)
		.join("\n")
		.trim();
}

async function translateText(
	ctx: ExtensionContext,
	cache: CacheEntry[],
	source: string,
	signal?: AbortSignal,
): Promise<string> {
	const cached = cacheGet(cache, source);
	if (cached) return cached;
	const result = await translateWithModel(ctx, source, signal);
	cacheSet(cache, source, result);
	return result;
}

// ---- Entry point ----

export default function (pi: ExtensionAPI): void {
	const cache = loadCache();

	// ---- Auto translation before send ----

	pi.on("input", async (event, ctx) => {
		const settings = readTranslationSettings();
		if (event.source === "extension" || !settings.autoTranslate) {
			return { action: "continue" };
		}

		const source = normalizeInput(event.text);
		if (!source || !hasChinese(source)) {
			return { action: "continue" };
		}

		try {
			const result = await translateText(ctx, cache, source, ctx.signal);
			if (settings.previewBeforeSend && ctx.hasUI) {
				ctx.ui.setEditorText(result);
				ctx.ui.notify(
					"Translated into the editor. Press Enter again to send.",
					"info",
				);
				return { action: "handled" };
			}
			ctx.ui.notify("Translated before sending", "info");
			return { action: "transform", text: result, images: event.images };
		} catch (error) {
			const message = error instanceof Error ? error.message : String(error);
			ctx.ui.notify(
				`Translation failed; sending original text: ${message}`,
				"warning",
			);
			return { action: "continue" };
		}
	});

	// ---- Shortcut: Alt+T manual translation ----

	pi.registerShortcut(Key.alt("t"), {
		description: "Translate editor text to English",
		handler: async (ctx) => {
			if (!ctx.hasUI) {
				ctx.ui.notify("Translation requires interactive mode", "error");
				return;
			}
			const source = normalizeInput(ctx.ui.getEditorText());
			if (!source) {
				ctx.ui.notify("Editor is empty", "warning");
				return;
			}
			if (!hasChinese(source)) {
				ctx.ui.notify("No Chinese text detected", "info");
				return;
			}

			ctx.ui.setStatus(WIDGET_ID, ctx.ui.theme.fg("accent", "Translating…"));
			try {
				const result = await translateText(ctx, cache, source, ctx.signal);
				ctx.ui.setEditorText(result);
				ctx.ui.setStatus(WIDGET_ID, ctx.ui.theme.fg("success", "Translated"));
				ctx.ui.notify("Translated", "info");
			} catch (error) {
				const message = error instanceof Error ? error.message : String(error);
				ctx.ui.setStatus(WIDGET_ID, ctx.ui.theme.fg("error", "Failed"));
				ctx.ui.notify(`Translation failed: ${message}`, "error");
			}
		},
	});

	// ---- Shortcut: Alt+Shift+T toggle auto translation ----

	pi.registerShortcut("alt+shift+t", {
		description: "Toggle automatic Chinese translation",
		handler: async (ctx) => {
			const settings = toggleAutoTranslate();
			ctx.ui.setStatus(
				WIDGET_ID,
				ctx.ui.theme.fg(
					settings.autoTranslate ? "success" : "muted",
					settings.autoTranslate ? "Auto translate: ON" : "Auto translate: OFF",
				),
			);
			ctx.ui.notify(
				`Automatic Chinese translation ${settings.autoTranslate ? "enabled" : "disabled"}`,
				"info",
			);
		},
	});

	// ---- Commands ----

	pi.registerCommand("prompt-toggle", {
		description: "Toggle automatic Chinese translation",
		handler: async (_args, ctx) => {
			const settings = toggleAutoTranslate();
			ctx.ui.notify(
				`Automatic Chinese translation ${settings.autoTranslate ? "enabled" : "disabled"}`,
				"info",
			);
		},
	});

	pi.registerCommand("prompt-on", {
		description: "Enable automatic Chinese translation",
		handler: async (_args, ctx) => {
			setAutoTranslate(true);
			ctx.ui.notify("Automatic Chinese translation enabled", "info");
		},
	});

	pi.registerCommand("prompt-off", {
		description: "Disable automatic Chinese translation",
		handler: async (_args, ctx) => {
			setAutoTranslate(false);
			ctx.ui.notify("Automatic Chinese translation disabled", "info");
		},
	});

	// ---- Command: show status ----

	pi.registerCommand("prompt-status", {
		description: "Show translation settings",
		handler: async (_args, ctx) => {
			const settings = readTranslationSettings();
			const model =
				settings.provider && settings.model
					? `${settings.provider}/${settings.model}`
					: "current session model";
			ctx.ui.notify(
				[
					"Source language: Chinese only",
					`Target language: ${getTargetLanguage(settings)}`,
					`Model: ${model}`,
					`Auto translate: ${settings.autoTranslate ? "on" : "off"}`,
					`Preview before send: ${settings.previewBeforeSend ? "on" : "off"}`,
					"Toggle shortcut: Alt+Shift+T",
					`Cache entries: ${cache.length}`,
				].join("\n"),
				"info",
			);
		},
	});
}
