import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { getTacitiaHomeDir } from "../storage/config.js";

/**
 * Phase B "Mini-Mirror" launcher.
 *
 * Opens Tacitia's compact /mini card as a borderless app window (Edge/Chrome `--app` mode)
 * in the bottom-right corner. No PowerShell, no shell strings: the browser binary is spawned
 * directly with an argv array. Phase A replaces this with a native tray app.
 */

export interface ScreenArea {
  availLeft: number;
  availTop: number;
  availWidth: number;
  availHeight: number;
}

export interface MiniWindowLaunchPlan {
  command: string;
  args: string[];
  browser: string;
}

const EDGE_MARGIN_PX = 12;

function windowsBrowserCandidates(env: NodeJS.ProcessEnv): Array<{ name: string; path: string }> {
  const roots = [env["ProgramFiles(x86)"], env.ProgramFiles, env.LOCALAPPDATA].filter(
    (r): r is string => Boolean(r)
  );
  const out: Array<{ name: string; path: string }> = [];
  for (const root of roots) {
    out.push({ name: "Microsoft Edge", path: path.win32.join(root, "Microsoft", "Edge", "Application", "msedge.exe") });
  }
  for (const root of roots) {
    out.push({ name: "Google Chrome", path: path.win32.join(root, "Google", "Chrome", "Application", "chrome.exe") });
  }
  for (const root of roots) {
    out.push({
      name: "Brave",
      path: path.win32.join(root, "BraveSoftware", "Brave-Browser", "Application", "brave.exe"),
    });
  }
  return out;
}

function macBrowserCandidates(): Array<{ name: string; path: string }> {
  return [
    { name: "Google Chrome", path: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" },
    { name: "Microsoft Edge", path: "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge" },
    { name: "Brave", path: "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser" },
    { name: "Chromium", path: "/Applications/Chromium.app/Contents/MacOS/Chromium" },
  ];
}

function linuxBrowserCandidates(env: NodeJS.ProcessEnv): Array<{ name: string; path: string }> {
  const names = ["google-chrome", "google-chrome-stable", "chromium", "chromium-browser", "microsoft-edge", "brave-browser"];
  const dirs = (env.PATH || "").split(":").filter(Boolean);
  const out: Array<{ name: string; path: string }> = [];
  for (const n of names) for (const d of dirs) out.push({ name: n, path: path.posix.join(d, n) });
  return out;
}

export function findAppModeBrowser(options: {
  platform?: NodeJS.Platform;
  env?: NodeJS.ProcessEnv;
  exists?: (p: string) => boolean;
} = {}): { name: string; path: string } | null {
  const platform = options.platform ?? process.platform;
  const env = options.env ?? process.env;
  const exists = options.exists ?? ((p: string) => fs.existsSync(p));
  const candidates =
    platform === "win32"
      ? windowsBrowserCandidates(env)
      : platform === "darwin"
        ? macBrowserCandidates()
        : linuxBrowserCandidates(env);
  return candidates.find((c) => exists(c.path)) ?? null;
}

/** Pure: computes the argv for a bottom-right app window. */
export function buildMiniWindowLaunch(params: {
  browserPath: string;
  browserName: string;
  url: string;
  width: number;
  height: number;
  screen?: ScreenArea;
  profileDir: string;
}): MiniWindowLaunchPlan {
  const args = [
    `--app=${params.url}`,
    `--window-size=${params.width},${params.height}`,
    `--user-data-dir=${params.profileDir}`,
    "--no-first-run",
    "--no-default-browser-check",
  ];
  if (params.screen) {
    const x = Math.max(
      params.screen.availLeft,
      params.screen.availLeft + params.screen.availWidth - params.width - EDGE_MARGIN_PX
    );
    const y = Math.max(
      params.screen.availTop,
      params.screen.availTop + params.screen.availHeight - params.height - EDGE_MARGIN_PX
    );
    args.push(`--window-position=${Math.round(x)},${Math.round(y)}`);
  }
  return { command: params.browserPath, args, browser: params.browserName };
}

export type MiniWindowResult =
  | { method: "app_window"; browser: string }
  | { method: "default_browser" }
  | { method: "failed"; error: string };

/**
 * Opens the Mini-Mirror. Falls back to the default browser if no Chromium-based browser is found.
 */
export function launchMiniMirror(params: {
  url: string;
  width: number;
  height: number;
  screen?: ScreenArea;
  platform?: NodeJS.Platform;
  env?: NodeJS.ProcessEnv;
  spawnImpl?: typeof spawn;
  exists?: (p: string) => boolean;
}): MiniWindowResult {
  const platform = params.platform ?? process.platform;
  const spawnImpl = params.spawnImpl ?? spawn;
  const browser = findAppModeBrowser({ platform, env: params.env, exists: params.exists });

  const run = (command: string, args: string[]): boolean => {
    try {
      const child = spawnImpl(command, args, { detached: true, stdio: "ignore", windowsHide: false });
      child.on("error", () => {
        /* swallow: the companion must never crash on a launcher failure */
      });
      child.unref();
      return true;
    } catch {
      return false;
    }
  };

  if (browser) {
    const plan = buildMiniWindowLaunch({
      browserPath: browser.path,
      browserName: browser.name,
      url: params.url,
      width: params.width,
      height: params.height,
      screen: params.screen,
      profileDir: path.join(getTacitiaHomeDir(), "mini-window-profile"),
    });
    if (run(plan.command, plan.args)) return { method: "app_window", browser: browser.name };
  }

  const fallback: [string, string[]] =
    platform === "win32"
      ? ["explorer.exe", [params.url]]
      : platform === "darwin"
        ? ["open", [params.url]]
        : ["xdg-open", [params.url]];
  if (run(fallback[0], fallback[1])) return { method: "default_browser" };
  return { method: "failed", error: "No browser could be launched." };
}
