const COMPANION_ORIGIN = "http://127.0.0.1:4319";
const STORAGE_KEY = "tacitiaBridgeToken";

const statusDot = document.getElementById("status-dot");
const statusText = document.getElementById("status-text");
const siteChip = document.getElementById("site-chip");
const companionMetric = document.getElementById("companion-metric");
const captureBtn = document.getElementById("capture-btn");
const openMirrorBtn = document.getElementById("open-mirror-btn");
const feedbackEl = document.getElementById("feedback");
const pairingDetails = document.getElementById("pairing-details");
const tokenInput = document.getElementById("token-input");
const saveTokenBtn = document.getElementById("save-token-btn");

function setStatus(kind, label) {
  statusDot.className = `dot ${kind}`;
  statusText.textContent = label;
}

function showFeedback(kind, htmlText) {
  feedbackEl.className = `feedback visible ${kind}`;
  feedbackEl.textContent = htmlText;
}

function clearFeedback() {
  feedbackEl.className = "feedback";
  feedbackEl.textContent = "";
}

async function getStoredToken() {
  const result = await chrome.storage.local.get(STORAGE_KEY);
  return typeof result[STORAGE_KEY] === "string" ? result[STORAGE_KEY].trim() : "";
}

async function saveStoredToken(token) {
  await chrome.storage.local.set({ [STORAGE_KEY]: token.trim() });
}

function describeSite(urlString) {
  try {
    const host = new URL(urlString).hostname.toLowerCase();
    if (host.includes("claude.ai")) return "Claude.ai";
    if (host.includes("chatgpt.com") || host.includes("chat.openai.com")) return "ChatGPT";
    if (host.includes("replit.com")) return "Replit";
    return host || "Current Tab";
  } catch {
    return "Unsupported Tab";
  }
}

async function refreshCompanionStatus() {
  const token = await getStoredToken();
  if (!token) {
    setStatus("warn", "Pairing needed");
    pairingDetails.open = true;
    companionMetric.textContent =
      "Paste your local bridge token below to pair this browser with Tacitia.";
    return { connected: false, token: "" };
  }

  try {
    const res = await fetch(`${COMPANION_ORIGIN}/api/companion/status`, {
      headers: { "X-Tacitia-Bridge-Token": token },
    });
    if (res.status === 401 || res.status === 403) {
      setStatus("warn", "Invalid token");
      pairingDetails.open = true;
      companionMetric.textContent =
        "Pairing token did not match your local Tacitia daemon. Copy the current token from Add & Settings.";
      return { connected: false, token };
    }
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const data = await res.json();
    setStatus("ok", data.unreadCatchCount > 0 ? `${data.unreadCatchCount} unread` : "Connected");
    if (data.unreadCatchCount > 0) {
      companionMetric.innerHTML = `<strong>${data.unreadCatchCount}</strong> unread catch${
        data.unreadCatchCount === 1 ? "" : "es"
      } waiting in your Morning Mirror.`;
    } else {
      companionMetric.textContent =
        "Local companion ready. Quiet mode active — only real catches surface.";
    }
    return { connected: true, token };
  } catch {
    setStatus("err", "Offline");
    companionMetric.textContent =
      "Tacitia daemon not reachable on 127.0.0.1:4319. Start it locally with `npm run companion`.";
    return { connected: false, token };
  }
}

async function init() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  siteChip.textContent = tab?.url ? describeSite(tab.url) : "No Active Tab";

  const token = await getStoredToken();
  if (token) {
    tokenInput.value = token;
  }
  await refreshCompanionStatus();
}

openMirrorBtn.addEventListener("click", () => {
  chrome.tabs.create({ url: COMPANION_ORIGIN });
});

saveTokenBtn.addEventListener("click", async () => {
  const token = tokenInput.value.trim();
  if (!token) {
    showFeedback("error", "Paste a non-empty bridge token first.");
    return;
  }
  await saveStoredToken(token);
  clearFeedback();
  const status = await refreshCompanionStatus();
  if (status.connected) {
    pairingDetails.open = false;
    showFeedback("silent", "Paired with your local Tacitia companion.");
  }
});

captureBtn.addEventListener("click", async () => {
  clearFeedback();
  const token = await getStoredToken();
  if (!token) {
    pairingDetails.open = true;
    showFeedback("error", "Save your local Pairing Token before sending a session.");
    return;
  }

  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id || !tab.url || !/^https?:\/\//i.test(tab.url)) {
    showFeedback("error", "Open a Claude.ai, ChatGPT, or Replit tab first.");
    return;
  }

  captureBtn.disabled = true;
  captureBtn.textContent = "Redacting & sending…";

  try {
    const injected = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      files: ["extractor.js"],
    });
    const extracted = injected?.[0]?.result;
    if (!extracted || !extracted.ok) {
      showFeedback(
        "error",
        extracted?.error || "Could not read conversation turns from this page."
      );
      return;
    }

    const res = await fetch(`${COMPANION_ORIGIN}/api/ingest/upload`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Tacitia-Bridge-Token": token,
      },
      body: JSON.stringify({
        content: extracted.transcript,
        fileName: `${extracted.site}.txt`,
        title: extracted.title,
      }),
    });

    const payload = await res.json().catch(() => ({}));
    if (!res.ok) {
      showFeedback("error", payload.error || `Companion returned HTTP ${res.status}.`);
      return;
    }

    const first = Array.isArray(payload.results) ? payload.results[0] : null;
    const totalRedacted =
      (extracted.redactedCount || 0) + (first?.redactedSecretCount || 0);
    const redactNote =
      totalRedacted > 0 ? ` (${totalRedacted} secret${totalRedacted === 1 ? "" : "s"} redacted)` : "";

    if (first?.status === "analyzed" && first.conceptName) {
      showFeedback(
        "catch",
        `Catch surfaced: ${first.conceptName}${redactNote}. Open Morning Mirror to review.`
      );
    } else if (first?.status === "provider_required") {
      showFeedback(
        "error",
        first.notice || "Add an LLM API key in Tacitia → Add & Settings to analyze this session."
      );
    } else if (first?.notice) {
      showFeedback("silent", `${first.notice}${redactNote}`);
    } else {
      showFeedback("silent", `Session captured cleanly${redactNote}.`);
    }

    await refreshCompanionStatus();
  } catch (err) {
    showFeedback(
      "error",
      err instanceof Error
        ? err.message
        : "Could not connect to 127.0.0.1:4319. Is `npm run companion` running?"
    );
  } finally {
    captureBtn.disabled = false;
    captureBtn.textContent = "Send This Session to Tacitia";
  }
});

void init();
