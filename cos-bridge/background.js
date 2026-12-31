importScripts("github.js");

const NATIVE_HOST = "com.contextos.bridge";

const DEFAULTS = {
  gatewayUrl: "http://127.0.0.1:4817",
  token: "",
  budget: 4000,
  mode: "map",
  projects: [],
  activeProjectId: "",
  customSites: []
};

function isLoopbackUrl(raw) {
  try {
    const u = new URL(raw);
    if (u.protocol !== "http:") return false;
    const h = u.hostname.toLowerCase();
    return h === "127.0.0.1" || h === "localhost" || h === "::1" || h === "[::1]";
  } catch {
    return false;
  }
}

async function getSettings() {
  const stored = await chrome.storage.local.get(Object.keys(DEFAULTS));
  const cfg = { ...DEFAULTS, ...stored };
  if (!Array.isArray(cfg.projects)) cfg.projects = [];

  if (cfg.projects.length === 0 && cfg.token) {
    const migrated = {
      id: "default",
      name: "Default",
      transport: "http",
      gatewayUrl: cfg.gatewayUrl || DEFAULTS.gatewayUrl,
      token: cfg.token
    };
    cfg.projects = [migrated];
    cfg.activeProjectId = migrated.id;
    await chrome.storage.local.set({ projects: cfg.projects, activeProjectId: cfg.activeProjectId });
  }
  return cfg;
}

function getActiveProject(cfg) {
  if (!cfg.activeProjectId) return null;
  return cfg.projects.find((p) => p.id === cfg.activeProjectId) || null;
}

function resolveTransport(proj) {
  if (!proj) return "http";
  if (proj.transport) return proj.transport;
  if (proj.repoUrl) return "github";
  if (proj.repoPath) return "native";
  return "http";
}

function pathToAction(reqPath) {
  const clean = String(reqPath || "").replace(/^\/+/, "");
  if (clean === "health") return "health";
  if (clean.startsWith("v1/")) return clean.slice(3);
  return clean;
}

function sendNative(payload) {
  return new Promise((resolve) => {
    try {
      chrome.runtime.sendNativeMessage(NATIVE_HOST, payload, (resp) => {
        if (chrome.runtime.lastError) {
          resolve({
            ok: false,
            status: 0,
            error: "Native host not installed. Run 'cos bridge install-native' once."
          });
          return;
        }
        if (!resp || !resp.ok) {
          resolve({ ok: false, status: 500, error: (resp && resp.error) || "Native bridge error." });
          return;
        }
        resolve({ ok: true, status: 200, data: resp.data });
      });
    } catch {
      resolve({ ok: false, status: 0, error: "Native Messaging unavailable in this browser." });
    }
  });
}

async function handleGitHubFetch(proj, reqPath, body) {
  const action = pathToAction(reqPath);
  try {
    if (action === "health") {
      return { ok: true, status: 200, data: await CosGitHub.ghHealth(proj) };
    }
    if (action === "status") {
      return { ok: true, status: 200, data: await CosGitHub.ghStatus(proj) };
    }
    if (action === "context") {
      return { ok: true, status: 200, data: await CosGitHub.ghContext(proj, body?.query || "", body?.budget) };
    }
    return { ok: false, status: 400, error: `Unsupported remote action: ${action}` };
  } catch (err) {
    return {
      ok: false,
      status: err.status || 0,
      code: err.code || "",
      error: (err && err.message) || "GitHub API error."
    };
  }
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (!msg || !msg.type) return false;

  if (msg.type === "cos_active_info") {
    (async () => {
      const cfg = await getSettings();
      const active = getActiveProject(cfg);
      if (!active) {
        sendResponse({ ok: true, active: null });
        return;
      }
      const transport = resolveTransport(active);
      sendResponse({
        ok: true,
        active: {
          id: active.id,
          name: active.name,
          transport,
          repoUrl: active.repoUrl || "",
          branch: active.branch || "",
          directCommit: Boolean(active.directCommit),
          hasPat: Boolean(String(active.pat || "").trim())
        }
      });
    })();
    return true;
  }

  if (msg.type === "cos_save_pat") {
    (async () => {
      const cfg = await getSettings();
      const active = getActiveProject(cfg);
      if (!active) {
        sendResponse({ ok: false, error: "No active project." });
        return;
      }
      const pat = String(msg.pat || "").trim();
      const next = cfg.projects.map((p) => (p.id === active.id ? { ...p, pat } : p));
      await chrome.storage.local.set({ projects: next });
      sendResponse({ ok: true });
    })();
    return true;
  }

  if (msg.type === "cos_github_apply") {
    (async () => {
      const cfg = await getSettings();
      const active = getActiveProject(cfg);
      if (!active || resolveTransport(active) !== "github") {
        sendResponse({
          ok: false,
          error: "Activate a Remote (GitHub) project in the extension popup first."
        });
        return;
      }
      try {
        const res = await CosGitHub.ghApplyDiff(active, msg.diff || "", {
          pat: msg.pat || active.pat || "",
          directCommit: msg.directCommit !== undefined ? Boolean(msg.directCommit) : Boolean(active.directCommit),
          message: msg.message || ""
        });
        sendResponse({ ok: true, data: res });
      } catch (err) {
        sendResponse({
          ok: false,
          code: err.code || "",
          error: (err && err.message) || "Failed to apply diff to GitHub."
        });
      }
    })();
    return true;
  }

  if (msg.type !== "cos_fetch") return false;

  (async () => {
    const settings = await getSettings();
    const hasExplicitTarget =
      msg.transport !== undefined ||
      msg.repoPath !== undefined ||
      msg.repoUrl !== undefined ||
      msg.gatewayUrl !== undefined ||
      msg.token !== undefined;
    const active = hasExplicitTarget ? null : getActiveProject(settings);

    if (!hasExplicitTarget && !active) {
      sendResponse({
        ok: false,
        status: 0,
        error: "No active ContextOS project. Open the extension popup and activate one."
      });
      return;
    }

    const proj = hasExplicitTarget
      ? {
          transport: msg.transport || "http",
          repoPath: msg.repoPath || "",
          repoUrl: msg.repoUrl || "",
          branch: msg.branch || "",
          pat: msg.pat || "",
          gatewayUrl: msg.gatewayUrl || DEFAULTS.gatewayUrl,
          token: msg.token || ""
        }
      : active;

    const transport = resolveTransport(proj);
    const projectName = active ? active.name : (proj.repoUrl || "");

    if (transport === "github") {
      const res = await handleGitHubFetch(proj, msg.path, msg.body);
      sendResponse({ ...res, projectName });
      return;
    }

    if (transport === "native") {
      const action = pathToAction(msg.path);
      const payload = {
        action,
        repo_path: proj.repoPath || "",
        ...(msg.body || {})
      };
      const res = await sendNative(payload);
      sendResponse({ ...res, projectName });
      return;
    }

    const baseUrl = String(proj.gatewayUrl || DEFAULTS.gatewayUrl).replace(/\/+$/, "");
    const token = String(proj.token || "").trim();

    if (!isLoopbackUrl(baseUrl)) {
      sendResponse({ ok: false, status: 0, error: "Gateway URL must use http://127.0.0.1, localhost, or [::1]." });
      return;
    }

    const reqPath = typeof msg.path === "string" && msg.path.startsWith("/") ? msg.path : "";
    if (!reqPath) {
      sendResponse({ ok: false, status: 0, error: "Invalid bridge path." });
      return;
    }

    const headers = { "Content-Type": "application/json" };
    if (token && reqPath !== "/health") {
      headers["Authorization"] = `Bearer ${token}`;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);
    try {
      const res = await fetch(baseUrl + reqPath, {
        method: msg.method || "GET",
        headers,
        body: msg.body ? JSON.stringify(msg.body) : undefined,
        signal: controller.signal
      });
      const text = await res.text();
      let data = null;
      try {
        data = text ? JSON.parse(text) : {};
      } catch {
        data = { raw: text };
      }
      if (!res.ok) {
        sendResponse({
          ok: false,
          status: res.status,
          error: (data && data.error) || `Bridge returned HTTP ${res.status}`,
          data
        });
        return;
      }
      sendResponse({ ok: true, status: res.status, data, projectName });
    } catch (err) {
      const message = err && err.name === "AbortError"
        ? "Bridge request timed out."
        : "Cannot reach local cos bridge. Run 'cos bridge' in your repo.";
      sendResponse({ ok: false, status: 0, error: message });
    } finally {
      clearTimeout(timer);
    }
  })();

  return true;
});

// Auto-inject content.js on user-approved custom AI sites.
async function maybeInjectCustomSite(tabId, rawUrl) {
  if (!rawUrl || (!rawUrl.startsWith("https://") && !rawUrl.startsWith("http://"))) return;
  try {
    const u = new URL(rawUrl);
    const origin = u.origin;
    const stored = await chrome.storage.local.get({ customSites: [] });
    const sites = Array.isArray(stored.customSites) ? stored.customSites : [];
    if (!sites.includes(origin)) return;
    await chrome.scripting.executeScript({
      target: { tabId },
      files: ["content.js"]
    });
  } catch {
    // Permission revoked or restricted page — ignore silently.
  }
}

chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (changeInfo.status === "complete" && tab && tab.url) {
    maybeInjectCustomSite(tabId, tab.url);
  }
});
