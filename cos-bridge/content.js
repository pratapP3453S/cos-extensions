(() => {
  if (document.getElementById("cos-bridge-fab")) return;

  const MARKER_START = "<!-- cos:context:start -->";
  const MARKER_END = "<!-- cos:context:end -->";

  const COMPOSER_SELECTORS = [
    'textarea#prompt-textarea',
    'div[contenteditable="true"]#prompt-textarea',
    'rich-textarea div[contenteditable="true"]',
    'div.ProseMirror[contenteditable="true"]',
    'fieldset div[contenteditable="true"]',
    'main textarea',
    'main div[contenteditable="true"]'
  ];

  // Inject minimal scoped animation styles once.
  const style = document.createElement("style");
  style.id = "cos-bridge-styles";
  style.textContent = `
    #cos-bridge-fab {
      position: fixed;
      right: 20px;
      bottom: 88px;
      z-index: 2147483640;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 6px;
      min-width: 44px;
      height: 44px;
      padding: 0 12px;
      border-radius: 999px;
      border: 1px solid rgba(34, 197, 94, 0.55);
      background: linear-gradient(145deg, rgba(11, 18, 32, 0.96), rgba(15, 29, 34, 0.96));
      color: #e2f9ea;
      font-family: system-ui, -apple-system, sans-serif;
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
      backdrop-filter: blur(10px);
      box-shadow: 0 8px 24px rgba(0, 0, 0, 0.4), 0 0 0 1px rgba(34, 197, 94, 0.15);
      transition: transform 160ms ease, box-shadow 160ms ease, border-color 160ms ease;
    }
    #cos-bridge-fab:hover:not(:disabled) {
      transform: translateY(-2px);
      border-color: #22e58b;
      box-shadow: 0 12px 28px rgba(0, 0, 0, 0.48), 0 0 16px rgba(34, 229, 139, 0.3);
    }
    #cos-bridge-fab:active:not(:disabled) {
      transform: translateY(0) scale(0.97);
    }
    #cos-bridge-fab:disabled {
      cursor: progress;
      border-color: #22e58b;
    }
    #cos-bridge-fab img {
      width: 22px;
      height: 22px;
      border-radius: 6px;
      display: block;
    }
    #cos-bridge-fab .cos-dots {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 0 2px;
    }
    #cos-bridge-fab .cos-dot {
      width: 5px;
      height: 5px;
      border-radius: 999px;
      background: #22e58b;
      animation: cosBridgeBounce 1.1s infinite ease-in-out;
    }
    #cos-bridge-fab .cos-dot:nth-child(2) { animation-delay: 0.16s; }
    #cos-bridge-fab .cos-dot:nth-child(3) { animation-delay: 0.32s; }
    @keyframes cosBridgeBounce {
      0%, 80%, 100% { transform: scale(0.65); opacity: 0.45; }
      40% { transform: scale(1.15); opacity: 1; }
    }
    #cos-bridge-toast {
      position: fixed;
      right: 20px;
      bottom: 142px;
      z-index: 2147483640;
      max-width: 320px;
      padding: 9px 13px;
      border-radius: 10px;
      background: rgba(11, 18, 32, 0.96);
      color: #f8fafc;
      border: 1px solid rgba(34, 197, 94, 0.5);
      font-family: system-ui, -apple-system, sans-serif;
      font-size: 12px;
      line-height: 1.4;
      backdrop-filter: blur(10px);
      box-shadow: 0 10px 26px rgba(0, 0, 0, 0.45);
      opacity: 0;
      transform: translateY(6px);
      pointer-events: none;
      transition: opacity 180ms ease, transform 180ms ease;
    }
    #cos-bridge-toast.show {
      opacity: 1;
      transform: translateY(0);
    }
    #cos-bridge-toast.err {
      border-color: rgba(239, 68, 68, 0.7);
    }
    @media (max-width: 640px) {
      #cos-bridge-fab { right: 12px; bottom: 76px; height: 40px; padding: 0 10px; }
      #cos-bridge-toast { right: 12px; bottom: 124px; max-width: calc(100vw - 24px); }
    }
  `;
  document.documentElement.appendChild(style);

  function findComposer() {
    const active = document.activeElement;
    if (active && (active.tagName === "TEXTAREA" || active.isContentEditable)) {
      return active;
    }
    for (const sel of COMPOSER_SELECTORS) {
      const el = document.querySelector(sel);
      if (el && el.offsetParent !== null) return el;
    }
    return null;
  }

  const PLACEHOLDER_TEXTS = new Set([
    "ask chatgpt",
    "message chatgpt",
    "message claude",
    "how can i help you today?",
    "enter a prompt here",
    "ask gemini"
  ]);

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

  // Build floating button safely with official ContextOS logo (no innerHTML).
  const fab = document.createElement("button");
  fab.id = "cos-bridge-fab";
  fab.type = "button";
  fab.title = "Inject ContextOS context into prompt (Alt+Shift+C)";
  fab.setAttribute("aria-label", "Inject ContextOS context");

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

  function setIdleUI() {
    fab.textContent = "";
    fab.appendChild(logoImg);
  }

  function setLoadingUI() {
    fab.textContent = "";
    fab.appendChild(logoImg);
    fab.appendChild(dotsWrap);
  }

  setIdleUI();

  const toast = document.createElement("div");
  toast.id = "cos-bridge-toast";

  let toastTimer = null;
  function showToast(message, isError = false) {
    toast.textContent = message;
    toast.className = isError ? "show err" : "show";
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toast.className = "";
    }, 3600);
  }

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
      // sessionStorage unavailable
    }
  }

  function buildSearchQuery(currentPrompt) {
    const curKws = extractKeywords(currentPrompt);
    const first = (String(currentPrompt || "").toLowerCase().trim().split(/\s+/)[0] || "").replace(/^[^\w]+|[^\w]+$/g, "");
    const leadFollowUp = ["but","and","so","then","also","it","this","that","they","those","why","how","what","where","which"].includes(first);
    if (!(curKws.length <= 2 || (leadFollowUp && curKws.length <= 4))) {
      return currentPrompt;
    }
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
      showToast("Type your task or question first, then click the ContextOS logo.", true);
      return;
    }
    const searchQuery = buildSearchQuery(rawPrompt);

    busy = true;
    fab.disabled = true;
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
      fab.disabled = false;
      setIdleUI();
    }
  }

  fab.addEventListener("click", injectContext);
  document.addEventListener("keydown", (e) => {
    if (e.altKey && e.shiftKey && e.key.toLowerCase() === "c") {
      e.preventDefault();
      injectContext();
    }
  });

  document.body.appendChild(fab);
  document.body.appendChild(toast);
})();
