(() => {
  if (document.getElementById("cos-bridge-dock")) return;

  const MARKER_START = "<!-- cos:context:start -->";
  const MARKER_END = "<!-- cos:context:end -->";
  const SVG_NS = "http://www.w3.org/2000/svg";

  const COMPOSER_SELECTORS = [
    'textarea#prompt-textarea',
    'div[contenteditable="true"]#prompt-textarea',
    'rich-textarea div[contenteditable="true"]',
    'div.ProseMirror[contenteditable="true"]',
    'fieldset div[contenteditable="true"]',
    'main textarea',
    'main div[contenteditable="true"]'
  ];

  const PLACEHOLDER_TEXTS = new Set([
    "ask chatgpt",
    "message chatgpt",
    "message claude",
    "how can i help you today?",
    "enter a prompt here",
    "ask gemini"
  ]);

  const HISTORY_KEY_PREFIX = "cos_bridge_hist:";
  const FILLER_WORDS = new Set([
    "the","and","for","how","does","what","why","with","this","that","from","into",
    "are","was","can","you","please","make","add","fix","use","using","about","to",
    "of","in","on","is","it","or","be","do","we","me","my","should","when","where",
    "which","all","explain","shortly","very","just","check","tell","show","give",
    "list","work","works","working","like","want","need","also","then","there","here",
    "some","more","actually","basically","help","know","did","done","get","got",
    "still","but","now","really","maybe","thing","things","way","part","case","used",
    "have","has","had","been","will","would","could","only","so","if","as","at","by",
    "not","no","its"
  ]);

  const style = document.createElement("style");
  style.id = "cos-bridge-styles";
  style.textContent = `
    #cos-bridge-dock {
      position: fixed;
      right: 20px;
      bottom: 88px;
      z-index: 2147483640;
      display: flex;
      flex-direction: column-reverse;
      align-items: center;
      gap: 4px;
      padding: 4px;
      border-radius: 999px;
      border: 1px solid rgba(34, 229, 139, 0.35);
      background: linear-gradient(180deg, rgba(13, 25, 20, 0.95), rgba(6, 12, 10, 0.95));
      backdrop-filter: blur(12px);
      -webkit-backdrop-filter: blur(12px);
      box-shadow:
        inset 0 1px 0 rgba(255, 255, 255, 0.09),
        0 8px 24px rgba(0, 0, 0, 0.48);
      transition: border-color 180ms ease, box-shadow 180ms ease, padding 180ms ease;
    }
    #cos-bridge-dock:hover, #cos-bridge-dock:focus-within {
      border-color: rgba(34, 229, 139, 0.62);
      box-shadow:
        inset 0 1px 0 rgba(255, 255, 255, 0.12),
        0 12px 30px rgba(0, 0, 0, 0.56),
        0 0 16px rgba(34, 229, 139, 0.18);
    }
    #cos-bridge-dock .cos-dock-drawer {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 4px;
      max-height: 0;
      opacity: 0;
      overflow: hidden;
      transform: translateY(6px);
      pointer-events: none;
      transition: max-height 220ms cubic-bezier(0.22, 1, 0.36, 1), opacity 180ms ease, transform 200ms cubic-bezier(0.22, 1, 0.36, 1);
    }
    #cos-bridge-dock:hover .cos-dock-drawer,
    #cos-bridge-dock:focus-within .cos-dock-drawer {
      max-height: 180px;
      opacity: 1;
      transform: translateY(0);
      pointer-events: auto;
      padding-bottom: 4px;
      border-bottom: 1px solid rgba(255, 255, 255, 0.09);
      margin-bottom: 2px;
    }
    .cos-dock-btn {
      position: relative;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 5px;
      min-width: 34px;
      height: 34px;
      padding: 0 7px;
      border: 1px solid transparent;
      border-radius: 999px;
      background: transparent;
      color: #c8ead8;
      cursor: pointer;
      transition: background 140ms ease, color 140ms ease, transform 100ms ease, border-color 140ms ease;
    }
    .cos-dock-btn[data-tip]::before {
      content: attr(data-tip);
      position: absolute;
      right: calc(100% + 10px);
      top: 50%;
      transform: translateY(-50%) translateX(4px);
      padding: 4px 8px;
      border-radius: 7px;
      white-space: nowrap;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif;
      font-size: 11px;
      font-weight: 600;
      color: #eaf6f0;
      background: rgba(8, 16, 13, 0.96);
      border: 1px solid rgba(34, 229, 139, 0.35);
      box-shadow: 0 6px 16px rgba(0, 0, 0, 0.45);
      opacity: 0;
      pointer-events: none;
      transition: opacity 140ms ease, transform 140ms ease;
    }
    .cos-dock-btn[data-tip]:hover::before {
      opacity: 1;
      transform: translateY(-50%) translateX(0);
    }
    .cos-dock-btn:hover:not(:disabled) {
      background: rgba(34, 229, 139, 0.14);
      border-color: rgba(34, 229, 139, 0.3);
      color: #eaf6f0;
    }
    .cos-dock-btn:active:not(:disabled) {
      transform: scale(0.94);
    }
    .cos-dock-btn:disabled {
      cursor: progress;
      opacity: 0.9;
    }
    .cos-dock-btn img {
      width: 21px;
      height: 21px;
      border-radius: 6px;
      display: block;
    }
    .cos-dock-btn svg {
      width: 15px;
      height: 15px;
      display: block;
    }
    .cos-dots {
      display: inline-flex;
      align-items: center;
      gap: 3px;
      padding: 0 2px;
    }
    .cos-dot {
      width: 4px;
      height: 4px;
      border-radius: 999px;
      background: #22e58b;
      animation: cosBridgeBounce 1.1s infinite ease-in-out;
    }
    .cos-dot:nth-child(2) { animation-delay: 0.16s; }
    .cos-dot:nth-child(3) { animation-delay: 0.32s; }
    @keyframes cosBridgeBounce {
      0%, 80%, 100% { transform: scale(0.65); opacity: 0.45; }
      40% { transform: scale(1.15); opacity: 1; }
    }
    #cos-bridge-toast {
      position: fixed;
      right: 20px;
      bottom: 140px;
      z-index: 2147483641;
      max-width: 330px;
      padding: 9px 13px;
      border-radius: 11px;
      background: linear-gradient(180deg, rgba(16, 31, 25, 0.96), rgba(8, 16, 13, 0.96));
      color: #eaf6f0;
      border: 1px solid rgba(34, 229, 139, 0.45);
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif;
      font-size: 12px;
      line-height: 1.4;
      backdrop-filter: blur(12px);
      box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.08), 0 10px 26px rgba(0, 0, 0, 0.5);
      opacity: 0;
      transform: translateY(6px);
      pointer-events: none;
      transition: opacity 170ms ease, transform 170ms ease;
    }
    #cos-bridge-toast.show {
      opacity: 1;
      transform: translateY(0);
      pointer-events: auto;
    }
    #cos-bridge-toast.err {
      border-color: rgba(248, 113, 113, 0.65);
    }
    #cos-bridge-toast a {
      color: #34f59d;
      text-decoration: underline;
      font-weight: 600;
      display: inline-block;
      margin-left: 6px;
    }
    #cos-bridge-modal-backdrop {
      position: fixed;
      inset: 0;
      z-index: 2147483645;
      background: rgba(0, 0, 0, 0.62);
      backdrop-filter: blur(6px);
      display: none;
      align-items: center;
      justify-content: center;
      padding: 16px;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif;
    }
    #cos-bridge-modal-backdrop.open { display: flex; }
    #cos-bridge-modal {
      width: 100%;
      max-width: 420px;
      padding: 16px;
      border-radius: 14px;
      color: #eaf6f0;
      background: linear-gradient(175deg, rgba(16, 31, 25, 0.98), rgba(7, 14, 11, 0.98));
      border: 1px solid rgba(34, 229, 139, 0.35);
      box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.08), 0 24px 60px rgba(0, 0, 0, 0.65);
    }
    #cos-bridge-modal h2 { margin: 0 0 4px; font-size: 15px; font-weight: 700; }
    #cos-bridge-modal p { margin: 0 0 12px; font-size: 12px; color: #86a396; line-height: 1.4; }
    #cos-bridge-modal label { display: flex; flex-direction: column; gap: 4px; margin-bottom: 10px; font-size: 11px; color: #9fc0b1; font-weight: 600; }
    #cos-bridge-modal input[type="text"], #cos-bridge-modal input[type="password"], #cos-bridge-modal textarea {
      width: 100%; box-sizing: border-box;
      border-radius: 8px; padding: 7px 9px; font-size: 12px;
      color: #eaf6f0; background: rgba(4, 10, 8, 0.85);
      border: 1px solid rgba(255, 255, 255, 0.12); outline: none;
    }
    #cos-bridge-modal input:focus, #cos-bridge-modal textarea:focus {
      border-color: #22e58b;
    }
    #cos-bridge-modal .cos-check {
      flex-direction: row; align-items: center; gap: 8px; cursor: pointer; font-weight: 500;
    }
    #cos-bridge-modal .cos-modal-actions {
      display: flex; justify-content: flex-end; gap: 8px; margin-top: 12px;
    }
    #cos-bridge-modal button {
      padding: 7px 12px; border-radius: 8px; font-size: 12px; font-weight: 600; cursor: pointer;
      border: 1px solid rgba(255, 255, 255, 0.14); background: #14261f; color: #eaf6f0;
      transition: transform 100ms ease, border-color 140ms ease;
    }
    #cos-bridge-modal button:active { transform: scale(0.96); }
    #cos-bridge-modal button.cos-primary {
      background: linear-gradient(180deg, #32f098, #18c574);
      border-color: #34f59d; color: #032114; font-weight: 700;
    }
    #cos-bridge-modal .cos-modal-err { color: #fca5a5; font-size: 11px; margin-top: 6px; }
    @media (max-width: 640px) {
      #cos-bridge-dock { right: 12px; bottom: 76px; }
      #cos-bridge-toast { right: 12px; bottom: 126px; max-width: calc(100vw - 24px); }
    }
  `;
  document.documentElement.appendChild(style);

  function svgIcon(paths) {
    const svg = document.createElementNS(SVG_NS, "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("fill", "none");
    svg.setAttribute("stroke", "currentColor");
    svg.setAttribute("stroke-width", "2");
    svg.setAttribute("stroke-linecap", "round");
    svg.setAttribute("stroke-linejoin", "round");
    for (const d of paths) {
      const p = document.createElementNS(SVG_NS, "path");
      p.setAttribute("d", d);
      svg.appendChild(p);
    }
    return svg;
  }

  function findComposer() {
    const active = document.activeElement;
    if (active && (active.tagName === "TEXTAREA" || active.isContentEditable)) return active;
    for (const sel of COMPOSER_SELECTORS) {
      const el = document.querySelector(sel);
      if (el && el.offsetParent !== null) return el;
    }
    return null;
  }

  function readText(el) {
    if (!el) return "";
    if (el.tagName === "TEXTAREA") return (el.value || "").trim();
    if (el.classList?.contains("is-editor-empty") || el.querySelector?.("p.is-editor-empty, .ProseMirror-trailingBreak:only-child")) {
      return "";
    }
    const raw = (el.innerText || "").replace(/\u200B/g, "").trim();
    if (!raw) return "";
    const low = raw.toLowerCase();
    const attrPlaceholder = (el.getAttribute?.("data-placeholder") || el.getAttribute?.("aria-placeholder") || "").trim().toLowerCase();
    if (attrPlaceholder && low === attrPlaceholder) return "";
    if (PLACEHOLDER_TEXTS.has(low)) return "";
    return raw;
  }

  function stripExistingContext(text) {
    const s = text.indexOf(MARKER_START);
    const e = text.indexOf(MARKER_END);
    if (s >= 0 && e > s) {
      return (text.slice(0, s) + text.slice(e + MARKER_END.length)).trim();
    }
    return text.trim();
  }

  function writeText(el, fullText) {
    el.focus();
    if (el.tagName === "TEXTAREA") {
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set;
      if (setter) setter.call(el, fullText);
      else el.value = fullText;
      el.dispatchEvent(new Event("input", { bubbles: true }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
      return;
    }
    const selection = window.getSelection();
    const range = document.createRange();
    range.selectNodeContents(el);
    selection.removeAllRanges();
    selection.addRange(range);
    const inserted = document.execCommand("insertText", false, fullText);
    if (!inserted) {
      el.textContent = fullText;
      el.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText", data: fullText }));
    }
  }

  function extractKeywords(text) {
    const out = [];
    const seen = new Set();
    for (const raw of String(text || "").toLowerCase().split(/[^a-z0-9_./]+/)) {
      const tok = raw.replace(/^[./]+|[./]+$/g, "");
      if (tok.length < 2 || FILLER_WORDS.has(tok) || seen.has(tok)) continue;
      seen.add(tok);
      out.push(tok);
    }
    return out;
  }

  function historyKey() {
    return `${HISTORY_KEY_PREFIX}${location.pathname || "/"}`;
  }

  function readPromptHistory() {
    try {
      const parsed = JSON.parse(sessionStorage.getItem(historyKey()) || "[]");
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  function savePromptHistory(prompt) {
    try {
      const hist = readPromptHistory().filter((p) => p !== prompt);
      hist.push(prompt);
      sessionStorage.setItem(historyKey(), JSON.stringify(hist.slice(-3)));
    } catch {
      // ignore
    }
  }

  function buildSearchQuery(currentPrompt) {
    const curKws = extractKeywords(currentPrompt);
    const first = (String(currentPrompt || "").toLowerCase().trim().split(/\s+/)[0] || "").replace(/^[^\w]+|[^\w]+$/g, "");
    const leadFollowUp = ["but","and","so","then","also","it","this","that","they","those","why","how","what","where","which"].includes(first);
    if (!(curKws.length <= 2 || (leadFollowUp && curKws.length <= 4))) return currentPrompt;
    const hist = readPromptHistory();
    const seen = new Set(curKws);
    const carry = [];
    for (let i = hist.length - 1; i >= 0 && carry.length < 4; i--) {
      for (const kw of extractKeywords(hist[i])) {
        if (seen.has(kw)) continue;
        seen.add(kw);
        carry.push(kw);
        if (carry.length >= 4) break;
      }
      if (carry.length > 0) break;
    }
    return carry.length > 0 ? `${carry.join(" ")} ${currentPrompt}` : currentPrompt;
  }

  function findLatestDiffOnPage() {
    const blocks = Array.from(document.querySelectorAll("pre code, code.language-diff, pre"));
    for (let i = blocks.length - 1; i >= 0; i--) {
      const txt = (blocks[i].innerText || "").trim();
      if (/^diff --git /m.test(txt) || (/^---\s+/m.test(txt) && /^\+\+\+\s+/m.test(txt) && /^@@ /m.test(txt))) {
        return txt;
      }
    }
    return "";
  }

  // Build vertical macOS dark-glass mini-dock (only cos logo visible at rest).
  const dock = document.createElement("div");
  dock.id = "cos-bridge-dock";

  const injectBtn = document.createElement("button");
  injectBtn.className = "cos-dock-btn";
  injectBtn.type = "button";
  injectBtn.setAttribute("data-tip", "Inject .cos Context (Alt+Shift+C)");
  injectBtn.setAttribute("aria-label", "Inject ContextOS context");

  const logoImg = document.createElement("img");
  logoImg.src = chrome.runtime.getURL("icon.png");
  logoImg.alt = "ContextOS";

  const dotsWrap = document.createElement("span");
  dotsWrap.className = "cos-dots";
  for (let i = 0; i < 3; i++) {
    const dot = document.createElement("span");
    dot.className = "cos-dot";
    dotsWrap.appendChild(dot);
  }

  const drawer = document.createElement("div");
  drawer.className = "cos-dock-drawer";

  const prBtn = document.createElement("button");
  prBtn.className = "cos-dock-btn";
  prBtn.type = "button";
  prBtn.setAttribute("data-tip", "Apply Diff to GitHub PR");
  prBtn.setAttribute("aria-label", "Apply diff to GitHub");
  prBtn.appendChild(svgIcon(["M6 3v12", "M18 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6z", "M6 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6z", "M18 9a9 9 0 0 1-9 9"]));

  const vscodeBtn = document.createElement("button");
  vscodeBtn.className = "cos-dock-btn";
  vscodeBtn.type = "button";
  vscodeBtn.setAttribute("data-tip", "Open Repo in vscode.dev");
  vscodeBtn.setAttribute("aria-label", "Open in vscode.dev");
  vscodeBtn.appendChild(svgIcon(["M16 18l6-6-6-6", "M8 6l-6 6 6 6"]));

  const clearBtn = document.createElement("button");
  clearBtn.className = "cos-dock-btn";
  clearBtn.type = "button";
  clearBtn.setAttribute("data-tip", "Clear Injected Context");
  clearBtn.setAttribute("aria-label", "Clear injected context");
  clearBtn.appendChild(svgIcon(["M18 6L6 18", "M6 6l12 12"]));

  function setIdleUI() {
    injectBtn.textContent = "";
    injectBtn.appendChild(logoImg);
  }

  function setLoadingUI() {
    injectBtn.textContent = "";
    injectBtn.appendChild(logoImg);
    injectBtn.appendChild(dotsWrap);
  }

  setIdleUI();
  drawer.appendChild(clearBtn);
  drawer.appendChild(vscodeBtn);
  drawer.appendChild(prBtn);
  dock.appendChild(injectBtn);
  dock.appendChild(drawer);

  const toast = document.createElement("div");
  toast.id = "cos-bridge-toast";

  let toastTimer = null;
  function showToast(message, isError = false, linkHref = "", linkLabel = "") {
    toast.textContent = message;
    if (linkHref && linkLabel) {
      const a = document.createElement("a");
      a.href = linkHref;
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      a.textContent = linkLabel;
      toast.appendChild(a);
    }
    toast.className = isError ? "show err" : "show";
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toast.className = "";
    }, linkHref ? 7000 : 3800);
  }

  // In-page macOS modal for applying unified diff to GitHub (asks PAT cleanly if missing).
  const backdrop = document.createElement("div");
  backdrop.id = "cos-bridge-modal-backdrop";
  const modal = document.createElement("div");
  modal.id = "cos-bridge-modal";
  backdrop.appendChild(modal);

  function closeModal() {
    backdrop.classList.remove("open");
    modal.textContent = "";
  }
  backdrop.addEventListener("click", (e) => {
    if (e.target === backdrop) closeModal();
  });

  async function openApplyModal() {
    const infoRes = await chrome.runtime.sendMessage({ type: "cos_active_info" });
    const active = infoRes && infoRes.active;
    if (!active || active.transport !== "github") {
      showToast("Activate a Remote (GitHub) project in the extension popup to apply diffs.", true);
      return;
    }

    const detected = findLatestDiffOnPage();
    modal.textContent = "";

    const h2 = document.createElement("h2");
    h2.textContent = "Apply Diff to GitHub";
    const sub = document.createElement("p");
    sub.textContent = `Target: ${active.repoUrl || active.name}${active.branch ? ` (${active.branch})` : ""}. Safe default creates a new branch and opens a Pull Request.`;

    const diffLabel = document.createElement("label");
    diffLabel.textContent = "Unified Diff (auto-detected from chat)";
    const diffArea = document.createElement("textarea");
    diffArea.rows = 6;
    diffArea.placeholder = "Paste unified diff here if not detected automatically...";
    diffArea.value = detected;
    diffLabel.appendChild(diffArea);

    const msgLabel = document.createElement("label");
    msgLabel.textContent = "Commit / PR Title (optional)";
    const msgInput = document.createElement("input");
    msgInput.type = "text";
    msgInput.placeholder = "e.g. fix: handle empty token in auth";
    msgLabel.appendChild(msgInput);

    const patLabel = document.createElement("label");
    patLabel.textContent = active.hasPat
      ? "GitHub PAT (saved — leave blank to reuse)"
      : "GitHub PAT required (Contents R/W + Pull requests R/W)";
    const patInput = document.createElement("input");
    patInput.type = "password";
    patInput.placeholder = active.hasPat ? "••••••••" : "github_pat_...";
    patLabel.appendChild(patInput);

    const checkLabel = document.createElement("label");
    checkLabel.className = "cos-check";
    const directBox = document.createElement("input");
    directBox.type = "checkbox";
    directBox.checked = Boolean(active.directCommit);
    const checkText = document.createElement("span");
    checkText.textContent = "Commit directly to branch (unchecked = safe PR)";
    checkLabel.appendChild(directBox);
    checkLabel.appendChild(checkText);

    const errBox = document.createElement("div");
    errBox.className = "cos-modal-err";

    const actions = document.createElement("div");
    actions.className = "cos-modal-actions";
    const cancelBtn = document.createElement("button");
    cancelBtn.type = "button";
    cancelBtn.textContent = "Cancel";
    cancelBtn.addEventListener("click", closeModal);

    const applyBtn = document.createElement("button");
    applyBtn.type = "button";
    applyBtn.className = "cos-primary";
    applyBtn.textContent = directBox.checked ? "Commit Directly" : "Create PR";
    directBox.addEventListener("change", () => {
      applyBtn.textContent = directBox.checked ? "Commit Directly" : "Create PR";
    });

    applyBtn.addEventListener("click", async () => {
      errBox.textContent = "";
      const diff = diffArea.value.trim();
      if (!diff) {
        errBox.textContent = "Paste or generate a unified diff first.";
        return;
      }
      const pat = patInput.value.trim();
      if (!active.hasPat && !pat) {
        errBox.textContent = "Enter a GitHub Fine-grained PAT (Contents R/W + PRs R/W).";
        patInput.focus();
        return;
      }
      applyBtn.disabled = true;
      applyBtn.textContent = "Applying...";
      try {
        const res = await chrome.runtime.sendMessage({
          type: "cos_github_apply",
          diff,
          pat,
          directCommit: directBox.checked,
          message: msgInput.value.trim()
        });
        if (!res || !res.ok) {
          errBox.textContent = (res && res.error) || "Failed to apply diff.";
          if (res && res.code === "NEED_PAT") {
            patLabel.textContent = "GitHub PAT required (Contents R/W + Pull requests R/W)";
            patInput.focus();
          }
          return;
        }
        if (pat) {
          await chrome.runtime.sendMessage({ type: "cos_save_pat", pat });
        }
        const d = res.data || {};
        closeModal();
        if (d.mode === "pr") {
          showToast(`Opened PR #${d.prNumber} on ${d.branch}`, false, d.url, "View PR");
        } else {
          showToast(`Committed ${d.commitSha} to ${d.branch}`, false, d.url, "View Commit");
        }
      } catch {
        errBox.textContent = "Extension error. Reload this tab and try again.";
      } finally {
        applyBtn.disabled = false;
        applyBtn.textContent = directBox.checked ? "Commit Directly" : "Create PR";
      }
    });

    actions.appendChild(cancelBtn);
    actions.appendChild(applyBtn);
    modal.appendChild(h2);
    modal.appendChild(sub);
    modal.appendChild(diffLabel);
    modal.appendChild(msgLabel);
    modal.appendChild(patLabel);
    modal.appendChild(checkLabel);
    modal.appendChild(errBox);
    modal.appendChild(actions);
    backdrop.classList.add("open");
    if (!active.hasPat && !detected) diffArea.focus();
    else if (!active.hasPat) patInput.focus();
  }

  let busy = false;
  async function injectContext() {
    if (busy) return;
    const composer = findComposer();
    if (!composer) {
      showToast("No chat input box found on this page.", true);
      return;
    }
    const rawPrompt = stripExistingContext(readText(composer));
    if (!rawPrompt) {
      showToast("Type your task or question first, then click the cos logo.", true);
      return;
    }
    const searchQuery = buildSearchQuery(rawPrompt);

    busy = true;
    injectBtn.disabled = true;
    setLoadingUI();
    try {
      const settings = await chrome.storage.local.get({ budget: 4000, mode: "map" });
      const sessionId = `web:${location.hostname}:${location.pathname || "/"}`;
      const res = await chrome.runtime.sendMessage({
        type: "cos_fetch",
        path: "/v1/context",
        method: "POST",
        body: {
          query: searchQuery,
          budget: Number(settings.budget) || 4000,
          include_code: settings.mode === "code",
          session_id: sessionId
        }
      });
      if (!res || !res.ok) {
        showToast((res && res.error) || "Failed to fetch ContextOS context.", true);
        return;
      }
      savePromptHistory(rawPrompt);
      const d = res.data || {};
      const block = `${MARKER_START}\n${(d.prompt || "").trim()}\n${MARKER_END}`;
      writeText(composer, `${block}\n\n${rawPrompt}`);
      const tok = d.used_tokens || 0;
      const saved = typeof d.saved_pct === "number" && d.saved_pct > 0
        ? ` · ${Math.round(d.saved_pct)}% smaller`
        : "";
      const proj = res.projectName ? `${res.projectName}: ` : "";
      showToast(`${proj}${tok} tok (${d.mode || "map"}${saved})`);
    } catch {
      showToast("Extension bridge error. Reload this tab after updating.", true);
    } finally {
      busy = false;
      injectBtn.disabled = false;
      setIdleUI();
    }
  }

  injectBtn.addEventListener("click", injectContext);
  prBtn.addEventListener("click", openApplyModal);
  vscodeBtn.addEventListener("click", async () => {
    const infoRes = await chrome.runtime.sendMessage({ type: "cos_active_info" });
    const active = infoRes && infoRes.active;
    if (!active || active.transport !== "github" || !active.repoUrl) {
      showToast("Activate a Remote (GitHub) project to open it in vscode.dev.", true);
      return;
    }
    const slug = String(active.repoUrl)
      .trim()
      .replace(/^https?:\/\/(www\.)?github\.com\//i, "")
      .replace(/^git@github\.com:/i, "")
      .replace(/\.git$/i, "")
      .replace(/\/+$/, "");
    const parts = slug.split("/").filter(Boolean);
    if (parts.length < 2) {
      showToast("Invalid GitHub repository URL on the active project.", true);
      return;
    }
    window.open(`https://vscode.dev/github/${parts[0]}/${parts[1]}`, "_blank", "noopener,noreferrer");
  });
  clearBtn.addEventListener("click", () => {
    const composer = findComposer();
    if (!composer) return;
    const cleaned = stripExistingContext(readText(composer));
    writeText(composer, cleaned);
    showToast("Cleared injected .cos context.");
  });

  document.addEventListener("keydown", (e) => {
    if (e.altKey && e.shiftKey && e.key.toLowerCase() === "c") {
      e.preventDefault();
      injectContext();
    }
    if (e.key === "Escape" && backdrop.classList.contains("open")) {
      closeModal();
    }
  });

  document.body.appendChild(dock);
  document.body.appendChild(toast);
  document.body.appendChild(backdrop);
})();
