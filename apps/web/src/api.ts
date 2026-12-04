import type { AlertSettings, ConceptRecord, ProviderStatus, TacitiaState } from "@tacitia/core";

export interface StateEnvelope {
  personalState: TacitiaState;
  demoState: TacitiaState;
  provider: ProviderStatus;
}

export interface LocalSessionFile {
  filePath: string;
  projectSlug: string;
  fileName: string;
  sizeBytes: number;
  modifiedAt: string;
  source?: "claude_code_jsonl" | "codex_jsonl";
}

export interface UploadResultItem {
  status: "analyzed" | "silent" | "provider_required";
  notice?: string;
  session: {
    title: string;
    redactedSecretCount: number;
    restraint: { verdict: string; reason: string };
  };
  causalCatch: { conceptName: string } | null;
}

let cachedToken: string | null = null;

async function getLoopbackToken(): Promise<string> {
  if (cachedToken) return cachedToken;
  const res = await fetch("/api/bootstrap");
  if (!res.ok) throw new Error("Could not authenticate with local Tacitia server.");
  const data = (await res.json()) as { token: string };
  cachedToken = data.token;
  return cachedToken;
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const token = await getLoopbackToken();
  const res = await fetch(url, {
    ...init,
    headers: {
      "content-type": "application/json",
      "x-tacitia-token": token,
      ...(init?.headers ?? {}),
    },
  });
  const data = (await res.json()) as T & { error?: string; code?: string };
  if (!res.ok) {
    const err = new Error(data.error || `Request failed (${res.status})`) as Error & {
      code?: string;
      status?: number;
    };
    err.code = data.code;
    err.status = res.status;
    throw err;
  }
  return data;
}

export const api = {
  getState: () => requestJson<StateEnvelope>("/api/state"),
  listLocalSessions: () =>
    requestJson<{ sessions: LocalSessionFile[] }>("/api/ingest/local-sessions"),
  saveProviderSettings: (payload: {
    preferredProvider?: "anthropic" | "openai" | "gemini";
    anthropicApiKey?: string;
    openaiApiKey?: string;
    geminiApiKey?: string;
    anthropicBaseUrl?: string;
    openaiBaseUrl?: string;
    geminiBaseUrl?: string;
  }) =>
    requestJson<{ provider: ProviderStatus }>("/api/settings/provider", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  uploadTranscript: (payload: { content: string; fileName?: string; title?: string }) =>
    requestJson<{
      ingestedCount: number;
      results: UploadResultItem[];
      personalState: TacitiaState;
    }>("/api/ingest/upload", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  scanLocalSessions: (filePaths?: string[]) =>
    requestJson<{
      scannedCount: number;
      skippedUnchanged: number;
      results: UploadResultItem[];
      personalState: TacitiaState;
    }>("/api/ingest/scan-local", {
      method: "POST",
      body: JSON.stringify({ filePaths }),
    }),
  answerMicroUnit: (
    microUnitId: string,
    selectedIndex: number,
    scope: "demo" | "personal"
  ) =>
    requestJson<{ demoState?: TacitiaState; personalState?: TacitiaState }>(
      `/api/micro-units/${encodeURIComponent(microUnitId)}/answer`,
      {
        method: "POST",
        body: JSON.stringify({ selectedIndex, scope }),
      }
    ),
  markUncertainReveal: (microUnitId: string, scope: "demo" | "personal") =>
    requestJson<{ demoState?: TacitiaState; personalState?: TacitiaState }>(
      `/api/micro-units/${encodeURIComponent(microUnitId)}/uncertain`,
      {
        method: "POST",
        body: JSON.stringify({ scope }),
      }
    ),
  setConceptStatus: (
    slug: string,
    status: ConceptRecord["status"],
    scope: "demo" | "personal",
    evidence?: string
  ) =>
    requestJson<{ demoState?: TacitiaState; personalState?: TacitiaState }>(
      `/api/concepts/${encodeURIComponent(slug)}/status`,
      {
        method: "POST",
        body: JSON.stringify({ status, scope, evidence }),
      }
    ),
  exportConceptRule: (slug: string, scope: "demo" | "personal") =>
    requestJson<{ demoState?: TacitiaState; personalState?: TacitiaState }>(
      `/api/concepts/${encodeURIComponent(slug)}/export-rule`,
      {
        method: "POST",
        body: JSON.stringify({ scope }),
      }
    ),
  dismissCatch: (catchId: string, scope: "demo" | "personal") =>
    requestJson<{ demoState?: TacitiaState; personalState?: TacitiaState }>(
      `/api/catches/${encodeURIComponent(catchId)}/dismiss`,
      {
        method: "POST",
        body: JSON.stringify({ scope }),
      }
    ),
  resetDemo: () =>
    requestJson<{ demoState: TacitiaState }>("/api/demo/reset", { method: "POST" }),
  getBridgeToken: () => requestJson<{ bridgeToken: string }>("/api/settings/bridge"),
  rotateBridgeToken: () =>
    requestJson<{ bridgeToken: string }>("/api/settings/bridge/rotate", { method: "POST" }),
  getAlertSettings: () => requestJson<{ settings: AlertSettings }>("/api/settings/alerts"),
  saveAlertSettings: (patch: Partial<AlertSettings>) =>
    requestJson<{ settings: AlertSettings }>("/api/settings/alerts", {
      method: "POST",
      body: JSON.stringify(patch),
    }),
  sendTestAlert: () =>
    requestJson<{ result: { method: string; browser?: string; error?: string }; usedDemo: boolean }>(
      "/api/alerts/test",
      { method: "POST" }
    ),
  snoozeAlerts: (minutes = 60) =>
    requestJson<{ snoozeUntil: string }>("/api/alerts/snooze", {
      method: "POST",
      body: JSON.stringify({ minutes }),
    }),
  reportScreen: (area: { availLeft: number; availTop: number; availWidth: number; availHeight: number }) =>
    requestJson<{ ok: boolean }>("/api/alerts/screen", {
      method: "POST",
      body: JSON.stringify(area),
    }),
};
