/**
 * Tacitia Local Chrome Bridge — On-demand DOM Extractor & In-Browser Secret Redactor.
 *
 * Executed ONLY when the user clicks "Send This Session to Tacitia" via chrome.scripting.executeScript
 * under activeTab permission. Never runs passively in the background.
 */
(() => {
  const SECRET_PATTERNS = [
    {
      pattern: /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g,
      replacement: "[REDACTED_PRIVATE_KEY]",
    },
    {
      pattern: /\bsk-ant-[A-Za-z0-9_-]{16,}\b/g,
      replacement: "[REDACTED_ANTHROPIC_KEY]",
    },
    {
      pattern: /\b(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{16,}\b/g,
      replacement: "[REDACTED_STRIPE_KEY]",
    },
    {
      pattern: /\bsk-(?:proj-|live-|test-)?[A-Za-z0-9_-]{20,}\b/g,
      replacement: "[REDACTED_API_KEY]",
    },
    {
      pattern: /\b(?:ghp|gho|ghu|ghs|ghr|github_pat)_[A-Za-z0-9_]{20,}\b/g,
      replacement: "[REDACTED_GITHUB_TOKEN]",
    },
    {
      pattern: /\bxox[baprs]-[0-9A-Za-z-]{16,}\b/g,
      replacement: "[REDACTED_SLACK_TOKEN]",
    },
    {
      pattern: /\bAIza[0-9A-Za-z_-]{30,}\b/g,
      replacement: "[REDACTED_GOOGLE_KEY]",
    },
    {
      pattern: /\bAKIA[0-9A-Z]{16}\b/g,
      replacement: "[REDACTED_AWS_KEY]",
    },
    {
      pattern: /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g,
      replacement: "[REDACTED_JWT]",
    },
    {
      pattern: /\b(Bearer\s+)[A-Za-z0-9._~+/=-]{20,}\b/gi,
      replacement: "$1[REDACTED_TOKEN]",
    },
    {
      pattern: /\b((?:Set-)?Cookie\s*:\s*)([^\r\n;]{8,})/gi,
      replacement: "$1[REDACTED_COOKIE]",
    },
    {
      pattern:
        /\b([A-Z0-9_]*(?:API_KEY|SECRET|PASSWORD|TOKEN|AUTH_TOKEN|PRIVATE_KEY)[A-Z0-9_]*\s*=\s*["']?)([^\s"'\n]{8,})(["']?)/g,
      replacement: "$1[REDACTED_SECRET]$3",
    },
    {
      pattern: /\b((?:postgres|postgresql|mysql|mongodb(?:\+srv)?|redis):\/\/[^:\s/]+:)([^@\s]+)(@)/gi,
      replacement: "$1[REDACTED_PASSWORD]$3",
    },
  ];

  function redactSecretsInBrowser(input) {
    let text = String(input || "");
    let redactedCount = 0;
    for (const { pattern, replacement } of SECRET_PATTERNS) {
      pattern.lastIndex = 0;
      const matches = text.match(pattern);
      if (matches && matches.length > 0) {
        redactedCount += matches.length;
        text = text.replace(pattern, replacement);
      }
    }
    return { text, redactedCount };
  }

  function cleanText(raw) {
    return String(raw || "")
      .replace(/\r\n/g, "\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
  }

  function dedupeNestedElements(elements) {
    return elements.filter(
      (el) => !elements.some((other) => other !== el && other.contains(el))
    );
  }

  function sortInDomOrder(items) {
    return items.sort((a, b) => {
      if (a.el === b.el) return 0;
      const pos = a.el.compareDocumentPosition(b.el);
      if (pos & Node.DOCUMENT_POSITION_FOLLOWING) return -1;
      if (pos & Node.DOCUMENT_POSITION_PRECEDING) return 1;
      return 0;
    });
  }

  function detectSite(hostname) {
    const host = (hostname || "").toLowerCase();
    if (host.includes("claude.ai")) return "claude_web";
    if (host.includes("chatgpt.com") || host.includes("chat.openai.com")) return "chatgpt_web";
    if (host.includes("replit.com")) return "replit_web";
    return "web_session";
  }

  function extractClaudeTurns(doc) {
    const userNodes = dedupeNestedElements(
      Array.from(doc.querySelectorAll('[data-testid="user-message"], [data-testid="human-turn"]'))
    );
    const assistantNodes = dedupeNestedElements(
      Array.from(
        doc.querySelectorAll(
          '.font-claude-message, .font-claude-response, [data-testid="assistant-message"], [data-is-streaming]'
        )
      )
    );
    const combined = sortInDomOrder([
      ...userNodes.map((el) => ({ role: "User", el })),
      ...assistantNodes.map((el) => ({ role: "Assistant", el })),
    ]);

    const turns = [];
    for (const item of combined) {
      const text = cleanText(item.el.innerText || item.el.textContent || "");
      if (!text) continue;
      if (turns.length > 0 && turns[turns.length - 1].role === item.role) {
        turns[turns.length - 1].text += "\n\n" + text;
      } else {
        turns.push({ role: item.role, text });
      }
    }
    return turns;
  }

  function extractChatGptTurns(doc) {
    const roleNodes = dedupeNestedElements(
      Array.from(doc.querySelectorAll("[data-message-author-role]"))
    );
    const turns = [];
    for (const el of roleNodes) {
      const rawRole = (el.getAttribute("data-message-author-role") || "").toLowerCase();
      if (rawRole !== "user" && rawRole !== "assistant") continue;
      const role = rawRole === "user" ? "User" : "Assistant";
      const text = cleanText(el.innerText || el.textContent || "");
      if (!text) continue;
      turns.push({ role, text });
    }
    if (turns.length >= 2) return turns;

    const articles = Array.from(doc.querySelectorAll('article[data-testid^="conversation-turn-"]'));
    for (let i = 0; i < articles.length; i += 1) {
      const text = cleanText(articles[i].innerText || articles[i].textContent || "");
      if (!text) continue;
      turns.push({ role: i % 2 === 0 ? "User" : "Assistant", text });
    }
    return turns;
  }

  function extractReplitTurns(doc) {
    const userNodes = dedupeNestedElements(
      Array.from(
        doc.querySelectorAll(
          '[data-cy*="user-message"], [data-testid*="user-message"], [data-author="user"]'
        )
      )
    );
    const assistantNodes = dedupeNestedElements(
      Array.from(
        doc.querySelectorAll(
          '[data-cy*="agent-message"], [data-cy*="assistant-message"], [data-testid*="assistant-message"], [data-author="assistant"]'
        )
      )
    );
    if (userNodes.length > 0 && assistantNodes.length > 0) {
      const combined = sortInDomOrder([
        ...userNodes.map((el) => ({ role: "User", el })),
        ...assistantNodes.map((el) => ({ role: "Assistant", el })),
      ]);
      const turns = [];
      for (const item of combined) {
        const text = cleanText(item.el.innerText || item.el.textContent || "");
        if (text) turns.push({ role: item.role, text });
      }
      if (turns.length >= 2) return turns;
    }

    // Fallback: look for Replit Agent / AI chat panel before falling back to main
    const chatContainers = Array.from(
      doc.querySelectorAll(
        '[aria-label*="Agent"], [aria-label*="Assistant"], [data-cy*="agent"], [data-testid*="chat"]'
      )
    );
    for (const container of chatContainers) {
      const text = cleanText(container.innerText || container.textContent || "");
      if (text.length >= 120) {
        return [{ role: "Raw", text }];
      }
    }
    return [];
  }

  function formatTurns(turns) {
    if (turns.length === 1 && turns[0].role === "Raw") {
      return turns[0].text;
    }
    return turns.map((t) => `${t.role}: ${t.text}`).join("\n\n");
  }

  function extractCurrentPage(doc, loc) {
    const site = detectSite(loc.hostname);
    let turns = [];
    if (site === "claude_web") {
      turns = extractClaudeTurns(doc);
    } else if (site === "chatgpt_web") {
      turns = extractChatGptTurns(doc);
    } else if (site === "replit_web") {
      turns = extractReplitTurns(doc);
    }

    let fallbackUsed = false;
    let rawTranscript = "";
    let turnCount = 0;

    if (turns.length >= 2) {
      rawTranscript = formatTurns(turns);
      turnCount = turns.length;
    } else if (turns.length === 1 && turns[0].role === "Raw") {
      fallbackUsed = true;
      rawTranscript = turns[0].text;
    } else {
      fallbackUsed = true;
      const root = doc.querySelector("main") || doc.body;
      rawTranscript = cleanText(root ? root.innerText || root.textContent || "" : "");
    }

    if (!rawTranscript || rawTranscript.length < 40) {
      return {
        ok: false,
        site,
        error: "No conversation text found on this tab. Open a Claude.ai, ChatGPT, or Replit chat first.",
      };
    }

    // Cap overly huge DOM dumps at 250k chars so local POST stays snappy
    const bounded = rawTranscript.length > 250000 ? rawTranscript.slice(-250000) : rawTranscript;
    const redacted = redactSecretsInBrowser(bounded);
    const title = cleanText(doc.title || `${site} session`).slice(0, 140);

    return {
      ok: true,
      site,
      title,
      url: loc.origin + loc.pathname,
      turnCount,
      fallbackUsed,
      redactedCount: redacted.redactedCount,
      transcript: redacted.text,
    };
  }

  // Allow Node/Vitest unit testing when loaded outside a browser tab
  if (typeof globalThis !== "undefined") {
    globalThis.__tacitiaBridgeExtractor = {
      redactSecretsInBrowser,
      detectSite,
      extractCurrentPage,
    };
  }

  if (typeof document !== "undefined" && typeof window !== "undefined") {
    return extractCurrentPage(document, window.location);
  }
  return undefined;
})();
