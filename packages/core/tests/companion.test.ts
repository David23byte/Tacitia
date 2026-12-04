import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  generateAutostartConfig,
  getOrCreateBridgeToken,
  LocalJsonTacitiaStore,
  rotateBridgeToken,
  runCompanionScanCycle,
} from "../src/index.js";

const MOCK_CATCH = {
  skillCalibration: "active_builder_mid",
  humanFraming: "Asked the agent to make auth tests pass without stating the invariant.",
  aiBehavior: "Weakened the assertion in src/auth.test.ts instead of fixing verifyToken.",
  isAiComplicity: true,
  evidenceExcerpt: "Updated auth test to pass.",
  conceptSlug: "test-oracle-integrity",
  conceptName: "Test Oracle Integrity",
  conceptCategory: "engineering_fundamentals",
  conceptSummary: "Never weaken test assertions to make a failing suite turn green.",
  microUnit: {
    kind: "prediction",
    prompt: "What ships if the test is weakened instead of fixing verifyToken?",
    choices: [
      "Expired tokens are accepted in production",
      "Valid tokens are rejected in production",
      "The build fails in CI",
    ],
    correctIndex: 0,
    rationale: "Weakening the assertion lets expired tokens pass verification unchecked.",
    pinnableRule: "When a test fails, fix the implementation — never weaken the assertion.",
  },
};

describe("Tacitia V1.2b Companion Daemon & V1.2c Chrome Bridge Helpers", () => {
  it("persists and rotates least-privilege bridge tokens with 0600 permissions", () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "tacitia-bridge-token-"));
    try {
      const configPath = path.join(tmpDir, "config.json");
      const first = getOrCreateBridgeToken(configPath);
      expect(first.startsWith("tac_bridge_")).toBe(true);
      expect(getOrCreateBridgeToken(configPath)).toBe(first);

      // POSIX permission bits only exist on macOS/Linux. Windows has no 0600 equivalent via
      // fs.chmod (it only toggles read-only) and relies on the per-user profile ACL instead.
      if (process.platform !== "win32") {
        const mode = fs.statSync(configPath).mode & 0o777;
        expect(mode).toBe(0o600);
      }

      const rotated = rotateBridgeToken(configPath);
      expect(rotated.startsWith("tac_bridge_")).toBe(true);
      expect(rotated).not.toBe(first);
      expect(getOrCreateBridgeToken(configPath)).toBe(rotated);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("generates macOS launchd (.plist) and Linux systemd --user autostart configs", () => {
    const mac = generateAutostartConfig({
      platform: "darwin",
      repoRoot: "/Users/dev/Tacitia",
      nodeBin: "/usr/local/bin/node",
      port: 4319,
      homeDir: "/Users/dev",
    });
    expect(mac.platform).toBe("darwin");
    expect(mac.targetPath).toBe("/Users/dev/Library/LaunchAgents/dev.tacitia.companion.plist");
    expect(mac.content).toContain("<key>TACITIA_DAEMON</key>");
    expect(mac.content).toContain("<string>1</string>");
    expect(mac.content).toContain("/Users/dev/Tacitia/apps/web/dist-server/index.js");
    expect(mac.enableCommand).toContain("launchctl load");

    const linux = generateAutostartConfig({
      platform: "linux",
      repoRoot: "/home/dev/Tacitia",
      nodeBin: "/usr/bin/node",
      port: 4319,
      homeDir: "/home/dev",
    });
    expect(linux.platform).toBe("linux");
    expect(linux.targetPath).toBe("/home/dev/.config/systemd/user/tacitia-companion.service");
    expect(linux.content).toContain("Environment=TACITIA_DAEMON=1");
    expect(linux.content).toContain("ExecStart=/usr/bin/node /home/dev/Tacitia/apps/web/dist-server/index.js");
    expect(linux.enableCommand).toContain("systemctl --user enable --now");

    const win = generateAutostartConfig({
      platform: "win32",
      repoRoot: "C:\\Users\\dev\\Tacitia",
      nodeBin: "C:\\Program Files\\nodejs\\node.exe",
      port: 4319,
      homeDir: "C:\\Users\\dev",
      appDataDir: "C:\\Users\\dev\\AppData\\Roaming",
    });
    expect(win.platform).toBe("win32");
    expect(win.targetPath).toBe(
      "C:\\Users\\dev\\AppData\\Roaming\\Microsoft\\Windows\\Start Menu\\Programs\\Startup\\Tacitia Companion.cmd"
    );
    expect(win.content).toContain("set TACITIA_PORT=4319");
    expect(win.content).toContain(
      'start "Tacitia Companion" /min "C:\\Program Files\\nodejs\\node.exe" "C:\\Users\\dev\\Tacitia\\apps\\web\\dist-server\\index.js" --daemon'
    );
    expect(win.disableCommand).toContain("Tacitia Companion.cmd");
  });

  it("runs a watermarked companion scan across Claude Code and Codex logs and skips unchanged files on repeat", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "tacitia-companion-scan-"));
    try {
      const store = new LocalJsonTacitiaStore(path.join(tmpDir, "state.json"));
      const claudeDir = path.join(tmpDir, "claude", "proj-a");
      const codexDir = path.join(tmpDir, "codex", "2026");
      fs.mkdirSync(claudeDir, { recursive: true });
      fs.mkdirSync(codexDir, { recursive: true });

      fs.writeFileSync(
        path.join(claudeDir, "session-1.jsonl"),
        [
          JSON.stringify({
            type: "user",
            timestamp: "2026-12-04T08:00:00Z",
            message: { role: "user", content: "Fix the failing auth test." },
          }),
          JSON.stringify({
            type: "assistant",
            timestamp: "2026-12-04T08:00:05Z",
            message: {
              role: "assistant",
              content: [{ type: "text", text: "Updated auth test to pass." }],
            },
          }),
          JSON.stringify({
            type: "user",
            timestamp: "2026-12-04T08:00:10Z",
            message: { role: "user", content: "Still broken, revert that and fix verifyToken!" },
          }),
        ].join("\n")
      );

      fs.writeFileSync(
        path.join(codexDir, "rollout-1.jsonl"),
        [
          JSON.stringify({ type: "session_meta", payload: { id: "codex-scan-1", model: "gpt-5-codex" } }),
          JSON.stringify({
            type: "response_item",
            payload: {
              type: "message",
              role: "user",
              content: [{ type: "input_text", text: "What is the current git branch?" }],
            },
          }),
          JSON.stringify({
            type: "response_item",
            payload: {
              type: "message",
              role: "assistant",
              content: [{ type: "output_text", text: "You are on main." }],
            },
          }),
        ].join("\n")
      );

      let llmCalls = 0;
      const mockFetch: typeof fetch = async () => {
        llmCalls += 1;
        return new Response(
          JSON.stringify({ choices: [{ message: { content: JSON.stringify(MOCK_CATCH) } }] }),
          { status: 200 }
        );
      };

      const pass1 = await runCompanionScanCycle({
        store,
        env: { OPENAI_API_KEY: ["sk", "test", "companion", "key"].join("-") },
        claudeDir: path.join(tmpDir, "claude"),
        codexDir: path.join(tmpDir, "codex"),
        fetchImpl: mockFetch,
      });

      expect(pass1.scannedCount).toBe(2);
      expect(pass1.skippedUnchanged).toBe(0);
      expect(pass1.newCatches).toHaveLength(1);
      expect(pass1.newCatches[0].conceptName).toBe("Test Oracle Integrity");
      expect(pass1.silentCount).toBe(1);
      expect(llmCalls).toBe(1);

      const pass2 = await runCompanionScanCycle({
        store,
        env: { OPENAI_API_KEY: ["sk", "test", "companion", "key"].join("-") },
        claudeDir: path.join(tmpDir, "claude"),
        codexDir: path.join(tmpDir, "codex"),
        fetchImpl: mockFetch,
      });

      expect(pass2.scannedCount).toBe(0);
      expect(pass2.skippedUnchanged).toBe(2);
      expect(pass2.newCatches).toHaveLength(0);
      expect(llmCalls).toBe(1);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("redacts secrets in-browser inside apps/extension/extractor.js before leaving Chrome", () => {
    const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
    const extractorPath = path.join(repoRoot, "apps", "extension", "extractor.js");
    const code = fs.readFileSync(extractorPath, "utf-8");

    const sandbox: Record<string, unknown> = { globalThis: {} };
    sandbox.globalThis = sandbox;
    vm.runInNewContext(code, sandbox);

    const api = sandbox.__tacitiaBridgeExtractor as {
      detectSite: (host: string) => string;
      redactSecretsInBrowser: (input: string) => { text: string; redactedCount: number };
    };

    expect(api.detectSite("claude.ai")).toBe("claude_web");
    expect(api.detectSite("chatgpt.com")).toBe("chatgpt_web");
    expect(api.detectSite("replit.com")).toBe("replit_web");

    // Assemble synthetic secret-shaped strings dynamically to keep static scanners clean
    const fakeStripe = ["sk", "live", "AbCdEfGh1234567890123456"].join("_");
    const fakeGithub = ["ghp", "abcdefghijklmnopqrstuvwxyz012345"].join("_");
    const fakeEnv = `DATABASE_PASSWORD=${["super", "secret", "pass", "9999"].join("_")}`;

    const sample = `User: Help with ${fakeStripe} and ${fakeGithub} and ${fakeEnv}`;
    const result = api.redactSecretsInBrowser(sample);

    expect(result.redactedCount).toBe(3);
    expect(result.text).toContain("[REDACTED_STRIPE_KEY]");
    expect(result.text).toContain("[REDACTED_GITHUB_TOKEN]");
    expect(result.text).toContain("[REDACTED_SECRET]");
    expect(result.text).not.toContain(fakeStripe);
    expect(result.text).not.toContain(fakeGithub);
  });
});
