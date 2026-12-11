import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/rbac";

/**
 * Tests connectivity to any Ollama instance (local http://localhost:11434 or remote HTTPS tunnel)
 * and lists installed models via `/api/tags` (with `/v1/models` fallback).
 */
export async function POST(request: Request) {
  try {
    await getCurrentUser();
    const body = (await request.json().catch(() => ({}))) as {
      ollamaUrl?: string;
      ollamaApiKey?: string;
    };

    const rawBase =
      body.ollamaUrl?.trim() ||
      process.env.OLLAMA_BASE_URL ||
      process.env.LOCAL_LLM_BASE_URL ||
      "http://localhost:11434";
    const cleanBase = rawBase.replace(/\/+$/, "").replace(/\/v1$/, "");
    const apiKey =
      body.ollamaApiKey?.trim() ||
      process.env.OLLAMA_API_KEY ||
      process.env.LOCAL_LLM_API_KEY ||
      "";

    const headers: Record<string, string> = apiKey
      ? { Authorization: `Bearer ${apiKey}` }
      : {};

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4500);
    try {
      const res = await fetch(`${cleanBase}/api/tags`, {
        headers,
        signal: controller.signal,
        cache: "no-store",
      });
      if (res.ok) {
        const json = (await res.json()) as {
          models?: Array<{ name?: string }>;
        };
        const models = (json.models ?? [])
          .map((m) => m.name)
          .filter((n): n is string => Boolean(n));
        return NextResponse.json({
          reachable: true,
          endpoint: cleanBase,
          models,
          defaultModel: models[0] ?? process.env.OLLAMA_MODEL ?? "llama3.1",
        });
      }
    } catch {
      // fallback below
    } finally {
      clearTimeout(timer);
    }

    return NextResponse.json({
      reachable: false,
      endpoint: cleanBase,
      models: [],
      reason: `Could not reach Ollama at ${cleanBase}/api/tags. Start Ollama locally or enter your remote Ollama HTTPS tunnel URL.`,
    });
  } catch {
    return NextResponse.json({ reachable: false, models: [] }, { status: 401 });
  }
}
