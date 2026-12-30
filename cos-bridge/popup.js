const DEFAULTS = {
  gatewayUrl: "http://127.0.0.1:4817",
  budget: 4000,
  mode: "map",
  projects: [],
  activeProjectId: ""
};

const listEl = document.getElementById("project-list");
const addDetails = document.getElementById("add-details");
const nameEl = document.getElementById("proj-name");
const transportEl = document.getElementById("transport");
const nativeFieldsEl = document.getElementById("native-fields");
const httpFieldsEl = document.getElementById("http-fields");
const repoPathEl = document.getElementById("repo-path");
const urlEl = document.getElementById("gateway-url");
const tokenEl = document.getElementById("token");
const budgetEl = document.getElementById("budget");
const modeEl = document.getElementById("mode");
const pillEl = document.getElementById("status-pill");
const msgEl = document.getElementById("message");
const updateBannerEl = document.getElementById("update-banner");

const UPDATE_API_URL = "https://api.github.com/repos/pratapP3453S/cos-extensions/releases/latest";
const UPDATE_CHECK_INTERVAL_MS = 24 * 60 * 60 * 1000;

function parseSemver(v) {
  return String(v || "")
    .trim()
    .replace(/^v/i, "")
    .split(".")
    .map((p) => parseInt(p, 10) || 0);
}

function isNewerVersion(latest, current) {
  const a = parseSemver(latest);
  const b = parseSemver(current);
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const x = a[i] || 0;
    const y = b[i] || 0;
    if (x !== y) return x > y;
  }
  return false;
}

function renderUpdateBanner(latestTag) {
  const current = chrome.runtime.getManifest().version;
  if (latestTag && isNewerVersion(latestTag, current)) {
    updateBannerEl.textContent = `Update available: ${latestTag} (current v${current}) — click to download`;
    updateBannerEl.hidden = false;
  } else {
    updateBannerEl.hidden = true;
  }
}

async function checkExtensionUpdate() {
  try {
    const stored = await chrome.storage.local.get({ updateCheck: null });
    const cached = stored.updateCheck;
    const now = Date.now();
    if (cached && now - (cached.checkedAt || 0) < UPDATE_CHECK_INTERVAL_MS) {
      renderUpdateBanner(cached.latestTag);
      return;
    }
    const res = await fetch(UPDATE_API_URL, { headers: { Accept: "application/vnd.github+json" } });
    if (!res.ok) return;
    const data = await res.json();
    const latestTag = String(data.tag_name || "").trim();
    if (!latestTag) return;
    await chrome.storage.local.set({ updateCheck: { checkedAt: now, latestTag } });
    renderUpdateBanner(latestTag);
  } catch {
    // Offline or rate-limited — stay silent.
  }
}

let state = { ...DEFAULTS };

function setStatus(kind, label, text) {
  pillEl.textContent = label;
  pillEl.className = `pill ${kind}`;
  msgEl.textContent = text || "";
  msgEl.className = kind === "err" ? "msg err" : "msg";
}

function syncTransportFields() {
  const isNative = transportEl.value === "native";
  nativeFieldsEl.style.display = isNative ? "block" : "none";
  httpFieldsEl.style.display = isNative ? "none" : "block";
}

function makeId() {
  return `p_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

async function persist(patch) {
  state = { ...state, ...patch };
  await chrome.storage.local.set(patch);
}

async function verifyActive() {
  const active = state.projects.find((p) => p.id === state.activeProjectId);
  if (!active) {
    setStatus("off", "off", "Inactive — activate a project to use .cos in web AI.");
    return;
  }
  const transport = active.transport || (active.repoPath ? "native" : "http");
  const target = transport === "native"
    ? { transport: "native", repoPath: active.repoPath || "" }
    : { transport: "http", gatewayUrl: active.gatewayUrl, token: active.token };

  const health = await chrome.runtime.sendMessage({
    type: "cos_fetch",
    ...target,
    path: "/health",
    method: "GET"
  });
  if (!health || !health.ok) {
    setStatus("err", "offline", (health && health.error) || `Cannot reach ${active.name}.`);
    return;
  }
  const st = await chrome.runtime.sendMessage({
    type: "cos_fetch",
    ...target,
    path: "/v1/status",
    method: "GET"
  });
  if (!st || !st.ok) {
    setStatus("err", "error", (st && st.error) || "Could not read project status.");
    return;
  }
  const d = st.data || {};
  const tag = transport === "native" ? "direct" : "http";
  setStatus("ok", tag, `${active.name} (${d.branch}) · ${d.files} files · ${d.symbols} symbols · ${d.rejected || 0} avoid`);
}

function renderProjects() {
  listEl.textContent = "";
  if (state.projects.length === 0) {
    const empty = document.createElement("li");
    empty.className = "empty";
    empty.textContent = "No projects added yet. Open '+ Add project' below.";
    listEl.appendChild(empty);
    addDetails.open = true;
    return;
  }

  for (const p of state.projects) {
    const isActive = p.id === state.activeProjectId;
    const transport = p.transport || (p.repoPath ? "native" : "http");
    const li = document.createElement("li");
    li.className = isActive ? "proj-item active" : "proj-item";

    const meta = document.createElement("div");
    meta.className = "proj-meta";
    const nm = document.createElement("span");
    nm.className = "proj-name";
    nm.textContent = p.name;
    const ur = document.createElement("span");
    ur.className = "proj-url";
    ur.textContent = transport === "native" ? `Direct · ${p.repoPath}` : `HTTP · ${p.gatewayUrl}`;
    meta.appendChild(nm);
    meta.appendChild(ur);

    const actions = document.createElement("div");
    actions.className = "proj-actions";

    const toggleBtn = document.createElement("button");
    toggleBtn.type = "button";
    toggleBtn.textContent = isActive ? "Active" : "Use";
    toggleBtn.addEventListener("click", async () => {
      await persist({ activeProjectId: isActive ? "" : p.id });
      renderProjects();
      await verifyActive();
    });

    const delBtn = document.createElement("button");
    delBtn.type = "button";
    delBtn.className = "ghost";
    delBtn.textContent = "×";
    delBtn.title = `Remove ${p.name}`;
    delBtn.addEventListener("click", async () => {
      const next = state.projects.filter((x) => x.id !== p.id);
      const nextActive = state.activeProjectId === p.id ? "" : state.activeProjectId;
      await persist({ projects: next, activeProjectId: nextActive });
      renderProjects();
      await verifyActive();
    });

    actions.appendChild(toggleBtn);
    actions.appendChild(delBtn);
    li.appendChild(meta);
    li.appendChild(actions);
    listEl.appendChild(li);
  }
}

transportEl.addEventListener("change", syncTransportFields);

document.getElementById("deactivate-btn").addEventListener("click", async () => {
  await persist({ activeProjectId: "" });
  renderProjects();
  await verifyActive();
});

document.getElementById("add-btn").addEventListener("click", async () => {
  const transport = transportEl.value === "http" ? "http" : "native";
  const id = makeId();
  let entry;

  if (transport === "native") {
    const repoPath = repoPathEl.value.trim();
    if (!repoPath) {
      setStatus("err", "error", "Enter the full path to your project folder (containing .cos).");
      return;
    }
    const baseName = repoPath.split(/[\\/]/).filter(Boolean).pop() || repoPath;
    entry = { id, name: (nameEl.value || baseName).trim(), transport: "native", repoPath };
    repoPathEl.value = "";
  } else {
    const gatewayUrl = (urlEl.value || DEFAULTS.gatewayUrl).trim().replace(/\/+$/, "");
    const token = tokenEl.value.trim();
    if (!token) {
      setStatus("err", "error", "Paste the Bearer token printed by 'cos bridge'.");
      return;
    }
    const name = (nameEl.value || gatewayUrl.replace(/^https?:\/\//, "")).trim();
    entry = { id, name, transport: "http", gatewayUrl, token };
    tokenEl.value = "";
  }

  await persist({ projects: [...state.projects, entry], activeProjectId: id });
  nameEl.value = "";
  addDetails.open = false;
  renderProjects();
  await verifyActive();
});

budgetEl.addEventListener("change", async () => {
  const budget = Math.max(500, Math.min(32000, Number(budgetEl.value) || 4000));
  budgetEl.value = budget;
  await persist({ budget });
});

modeEl.addEventListener("change", async () => {
  await persist({ mode: modeEl.value === "code" ? "code" : "map" });
});

(async () => {
  const saved = await chrome.storage.local.get(["gatewayUrl", "token", "budget", "mode", "projects", "activeProjectId"]);
  state = {
    ...DEFAULTS,
    ...saved,
    projects: Array.isArray(saved.projects) ? saved.projects : []
  };
  if (state.projects.length === 0 && saved.token) {
    const migrated = {
      id: "default",
      name: "Default",
      transport: "http",
      gatewayUrl: saved.gatewayUrl || DEFAULTS.gatewayUrl,
      token: saved.token
    };
    await persist({ projects: [migrated], activeProjectId: migrated.id });
  }
  urlEl.value = DEFAULTS.gatewayUrl;
  budgetEl.value = state.budget;
  modeEl.value = state.mode;
  syncTransportFields();
  renderProjects();
  await verifyActive();
  checkExtensionUpdate();
})();
