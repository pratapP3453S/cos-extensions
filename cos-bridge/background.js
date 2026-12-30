const NATIVE_HOST = "com.contextos.bridge";

const DEFAULTS = {
  gatewayUrl: "http://127.0.0.1:4817",
  token: "",
  budget: 4000,
  mode: "map",
  projects: [],
  activeProjectId: ""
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

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (!msg || msg.type !== "cos_fetch") return false;

  (async () => {
    const settings = await getSettings();
    const hasExplicitTarget = msg.transport !== undefined || msg.repoPath !== undefined || msg.gatewayUrl !== undefined || msg.token !== undefined;
    const active = hasExplicitTarget ? null : getActiveProject(settings);

    if (!hasExplicitTarget && !active) {
      sendResponse({
        ok: false,
        status: 0,
        error: "No active ContextOS project. Open the extension popup and activate one."
      });
      return;
    }

    const transport = hasExplicitTarget ? (msg.transport || "http") : (active.transport || (active.repoPath ? "native" : "http"));
    const repoPath = hasExplicitTarget ? (msg.repoPath || "") : (active.repoPath || "");
    const projectName = active ? active.name : "";

    if (transport === "native") {
      const action = pathToAction(msg.path);
      const payload = {
        action,
        repo_path: repoPath,
        ...(msg.body || {})
      };
      const res = await sendNative(payload);
      sendResponse({ ...res, projectName });
      return;
    }

    const baseUrl = String(
      hasExplicitTarget ? (msg.gatewayUrl || DEFAULTS.gatewayUrl) : active.gatewayUrl
    ).replace(/\/+$/, "");
    const token = String(
      hasExplicitTarget ? (msg.token || "") : (active.token || "")
    ).trim();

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
