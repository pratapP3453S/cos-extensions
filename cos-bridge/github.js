// Pure-JS GitHub REST API & strict unified-diff engine for Remote (.cos) mode.
// Used inside background.js via importScripts("github.js") and testable in Node.

(function (global) {
  const GH_API = "https://api.github.com";
  const GH_TIMEOUT_MS = 12000;
  const GH_CACHE_TTL_MS = 60 * 1000;
  const _fileCache = new Map();

  function parseGitHubRepo(raw) {
    const s = String(raw || "").trim();
    if (!s) return null;
    const cleaned = s
      .replace(/^https?:\/\/(www\.)?github\.com\//i, "")
      .replace(/^git@github\.com:/i, "")
      .replace(/^github\.com\//i, "")
      .replace(/\.git$/i, "")
      .replace(/\/+$/, "");
    const parts = cleaned.split("/").filter(Boolean);
    if (parts.length < 2) return null;
    const owner = parts[0];
    const repo = parts[1];
    if (!/^[A-Za-z0-9_.-]+$/.test(owner) || !/^[A-Za-z0-9_.-]+$/.test(repo)) return null;
    return { owner, repo, full: `${owner}/${repo}` };
  }

  function ghHeaders(pat, accept) {
    const h = {
      Accept: accept || "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28"
    };
    const tok = String(pat || "").trim();
    if (tok) h["Authorization"] = `Bearer ${tok}`;
    return h;
  }

  async function ghRequest(path, opts = {}) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), GH_TIMEOUT_MS);
    try {
      const res = await fetch(`${GH_API}${path}`, {
        method: opts.method || "GET",
        headers: {
          ...ghHeaders(opts.pat, opts.accept),
          ...(opts.body ? { "Content-Type": "application/json" } : {})
        },
        body: opts.body ? JSON.stringify(opts.body) : undefined,
        signal: controller.signal
      });
      const text = await res.text();
      let data = null;
      try {
        data = text ? JSON.parse(text) : {};
      } catch {
        data = { message: text };
      }
      if (!res.ok) {
        const msg = (data && data.message) || `GitHub API HTTP ${res.status}`;
        const err = new Error(msg);
        err.status = res.status;
        throw err;
      }
      return data;
    } catch (e) {
      if (e && e.name === "AbortError") {
        const err = new Error("GitHub request timed out.");
        err.status = 0;
        throw err;
      }
      throw e;
    } finally {
      clearTimeout(timer);
    }
  }

  async function ghGetRepoInfo(proj) {
    const parsed = parseGitHubRepo(proj.repoUrl);
    if (!parsed) throw new Error("Invalid GitHub repository URL. Use owner/repo or https://github.com/owner/repo.");
    try {
      const info = await ghRequest(`/repos/${parsed.full}`, { pat: proj.pat });
      const branch = String(proj.branch || "").trim() || info.default_branch || "main";
      return { ...parsed, branch, defaultBranch: info.default_branch || "main", isPrivate: Boolean(info.private) };
    } catch (e) {
      if (e.status === 404 && !String(proj.pat || "").trim()) {
        const err = new Error("Repository not found or private. Add a GitHub PAT (Contents: Read).");
        err.code = "NEED_PAT";
        throw err;
      }
      if (e.status === 401 || e.status === 403) {
        const err = new Error("GitHub token rejected or lacks permission.");
        err.code = "NEED_PAT";
        throw err;
      }
      throw e;
    }
  }

  async function ghGetRawFile(info, path, pat) {
    const key = `${info.full}@${info.branch}:${path}`;
    const hit = _fileCache.get(key);
    if (hit && Date.now() - hit.at < GH_CACHE_TTL_MS) return hit.text;
    try {
      const data = await ghRequest(
        `/repos/${info.full}/contents/${encodeURI(path)}?ref=${encodeURIComponent(info.branch)}`,
        { pat }
      );
      if (!data || data.type !== "file" || typeof data.content !== "string") return "";
      const binary = atob(data.content.replace(/\s+/g, ""));
      const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
      const text = new TextDecoder("utf-8").decode(bytes);
      _fileCache.set(key, { at: Date.now(), text });
      return text;
    } catch (e) {
      if (e.status === 404) return "";
      throw e;
    }
  }

  async function ghListDir(info, dirPath, pat) {
    try {
      const data = await ghRequest(
        `/repos/${info.full}/contents/${encodeURI(dirPath)}?ref=${encodeURIComponent(info.branch)}`,
        { pat }
      );
      return Array.isArray(data) ? data : [];
    } catch (e) {
      if (e.status === 404) return [];
      throw e;
    }
  }

  async function ghHealth(proj) {
    const info = await ghGetRepoInfo(proj);
    return {
      ok: true,
      project: info.full,
      branch: info.branch,
      head_sha: info.isPrivate ? "private" : "public",
      mode: "github"
    };
  }

  async function ghStatus(proj) {
    const info = await ghGetRepoInfo(proj);
    const wikiItems = await ghListDir(info, ".cos/wiki", proj.pat);
    const sumItems = await ghListDir(info, ".cos/wiki/summaries", proj.pat);
    const decItems = await ghListDir(info, ".cos/memory/decisions", proj.pat);
    const commitItems = await ghListDir(info, ".cos/memory/commits", proj.pat);
    return {
      project: info.full,
      branch: info.branch,
      head_sha: info.isPrivate ? "private" : "public",
      files: wikiItems.filter((x) => x.type === "file").length + sumItems.filter((x) => x.name && x.name.endsWith(".md")).length,
      symbols: 0,
      adrs: decItems.filter((x) => x.name && x.name.endsWith(".md")).length,
      commit_intents: commitItems.filter((x) => x.name && x.name.endsWith(".md")).length,
      rejected: 0,
      mode: "github"
    };
  }

  function approxTokens(s) {
    return Math.ceil(String(s || "").length / 4);
  }

  function clipToTokens(s, maxTok) {
    const maxChars = Math.max(0, maxTok * 4);
    if (s.length <= maxChars) return s;
    const cut = s.slice(0, maxChars);
    const nl = cut.lastIndexOf("\n");
    return (nl > maxChars * 0.5 ? cut.slice(0, nl) : cut) + "\n... [trimmed]";
  }

  async function ghContext(proj, query, budget) {
    const info = await ghGetRepoInfo(proj);
    const maxBudget = Math.max(500, Math.min(32000, Number(budget) || 4000));
    const corePaths = [
      { path: ".cos/wiki/index.md", label: "Project Map (.cos/wiki/index.md)" },
      { path: ".cos/wiki/architecture.md", label: "Architecture (.cos/wiki/architecture.md)" },
      { path: ".cos/wiki/conventions.md", label: "Conventions (.cos/wiki/conventions.md)" },
      { path: ".cos/wiki/decisions.md", label: "Decisions & Avoid Lessons (.cos/wiki/decisions.md)" }
    ];

    const sections = [];
    let used = 0;

    for (const item of corePaths) {
      if (used >= maxBudget) break;
      const content = (await ghGetRawFile(info, item.path, proj.pat)).trim();
      if (!content) continue;
      const remaining = maxBudget - used;
      const slice = clipToTokens(content, Math.min(remaining, Math.floor(maxBudget * 0.35)));
      sections.push(`### ${item.label}\n${slice}`);
      used += approxTokens(slice);
    }

    // Match module summaries by query keywords.
    const qWords = String(query || "")
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length >= 3);

    if (used < maxBudget && qWords.length > 0) {
      const sumEntries = await ghListDir(info, ".cos/wiki/summaries", proj.pat);
      const mdFiles = sumEntries.filter((x) => x.type === "file" && x.name.endsWith(".md") && !x.name.startsWith("_"));
      const matched = mdFiles.filter((f) => {
        const low = f.name.toLowerCase();
        return qWords.some((w) => low.includes(w));
      }).slice(0, 4);

      for (const f of matched) {
        if (used >= maxBudget) break;
        const content = (await ghGetRawFile(info, f.path, proj.pat)).trim();
        if (!content) continue;
        const slice = clipToTokens(content, maxBudget - used);
        sections.push(`### Module Summary (${f.path})\n${slice}`);
        used += approxTokens(slice);
      }
    }

    if (sections.length === 0) {
      throw new Error(`No .cos/wiki/ files found in ${info.full} (${info.branch}). Run 'cos init' and push .cos/wiki/.`);
    }

    const prompt = [
      `## Remote Project Context (${info.full} · ${info.branch})`,
      "Source: committed `.cos/wiki/` (remote GitHub mode — no local index.db).",
      "",
      ...sections,
      "",
      "## Output Format",
      "If proposing code changes, return a standard unified diff inside a ```diff code block so the user can apply it safely as a GitHub PR."
    ].join("\n");

    return {
      prompt,
      used_tokens: approxTokens(prompt),
      budget: maxBudget,
      baseline_tokens: 0,
      saved_pct: 0,
      touched_files: sections.length,
      anchors: sections.map((s) => s.split("\n")[0].replace(/^###\s*/, "")),
      mode: "github"
    };
  }

  // ----- Strict Unified Diff Parser & Applier -----

  function extractDiffBlock(text) {
    const raw = String(text || "");
    const fenceRe = /```diff\s*\r?\n([\s\S]*?)```/gi;
    let last = "";
    let m;
    while ((m = fenceRe.exec(raw)) !== null) {
      last = m[1].trim();
    }
    if (last) return last;
    if (/^diff --git /m.test(raw) || (/^---\s+/m.test(raw) && /^\+\+\+\s+/m.test(raw))) {
      return raw.trim();
    }
    return "";
  }

  function parseUnifiedDiff(diffText) {
    const lines = String(diffText || "").replace(/\r\n/g, "\n").split("\n");
    const patches = [];
    let cur = null;
    let hunk = null;

    const stripPrefix = (p) => {
      const t = String(p || "").trim().split("\t")[0];
      if (t === "/dev/null") return "/dev/null";
      if (t.startsWith("a/") || t.startsWith("b/")) return t.slice(2);
      return t;
    };

    const flushHunk = () => {
      if (cur && hunk) {
        cur.hunks.push(hunk);
        hunk = null;
      }
    };
    const flushPatch = () => {
      flushHunk();
      if (cur && (cur.newPath || cur.oldPath)) {
        patches.push(cur);
        cur = null;
      }
    };

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (line.startsWith("diff --git ")) {
        flushPatch();
        cur = { oldPath: "", newPath: "", hunks: [], isNew: false, isDelete: false };
        continue;
      }
      if (line.startsWith("--- ")) {
        if (!cur || cur.hunks.length > 0 || cur.newPath) {
          flushPatch();
          cur = { oldPath: "", newPath: "", hunks: [], isNew: false, isDelete: false };
        }
        cur.oldPath = stripPrefix(line.slice(4));
        cur.isNew = cur.oldPath === "/dev/null";
        continue;
      }
      if (line.startsWith("+++ ") && cur) {
        cur.newPath = stripPrefix(line.slice(4));
        cur.isDelete = cur.newPath === "/dev/null";
        continue;
      }
      if (line.startsWith("@@ ") && cur) {
        flushHunk();
        const m = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(line);
        if (!m) throw new Error(`Invalid hunk header: ${line}`);
        hunk = {
          oldStart: parseInt(m[1], 10),
          oldCount: m[2] !== undefined ? parseInt(m[2], 10) : 1,
          newStart: parseInt(m[3], 10),
          newCount: m[4] !== undefined ? parseInt(m[4], 10) : 1,
          lines: []
        };
        continue;
      }
      if (hunk) {
        if (line.startsWith(" ") || line.startsWith("+") || line.startsWith("-")) {
          hunk.lines.push(line);
        } else if (line.startsWith("\\ No newline")) {
          continue;
        }
      }
    }
    flushPatch();

    for (const p of patches) {
      const target = p.isDelete ? p.oldPath : p.newPath;
      if (!target || target === "/dev/null" || target.includes("..") || target.startsWith("/")) {
        throw new Error(`Unsafe or missing file path in diff: ${target}`);
      }
      p.targetPath = target;
    }
    if (patches.length === 0) {
      throw new Error("No valid unified diff hunks found.");
    }
    return patches;
  }

  function applyPatchToText(origText, patch) {
    if (patch.isNew) {
      const out = [];
      for (const h of patch.hunks) {
        for (const l of h.lines) {
          if (l.startsWith("+")) out.push(l.slice(1));
        }
      }
      return out.join("\n") + (out.length > 0 ? "\n" : "");
    }
    const hadTrailingNewline = origText.endsWith("\n");
    const srcLines = origText === "" ? [] : origText.replace(/\r\n/g, "\n").split("\n");
    if (hadTrailingNewline && srcLines[srcLines.length - 1] === "") {
      srcLines.pop();
    }

    const out = [];
    let cursor = 0;

    for (const h of patch.hunks) {
      const startIdx = Math.max(0, h.oldStart - 1);
      if (startIdx > srcLines.length) {
        throw new Error(`Hunk start out of range in ${patch.targetPath} (line ${h.oldStart}).`);
      }
      while (cursor < startIdx) {
        out.push(srcLines[cursor++]);
      }
      for (const l of h.lines) {
        const tag = l[0];
        const text = l.slice(1);
        if (tag === " ") {
          if (cursor >= srcLines.length || srcLines[cursor] !== text) {
            throw new Error(`Context mismatch in ${patch.targetPath} near line ${cursor + 1}.`);
          }
          out.push(srcLines[cursor++]);
        } else if (tag === "-") {
          if (cursor >= srcLines.length || srcLines[cursor] !== text) {
            throw new Error(`Remove line mismatch in ${patch.targetPath} near line ${cursor + 1}.`);
          }
          cursor++;
        } else if (tag === "+") {
          out.push(text);
        }
      }
    }
    while (cursor < srcLines.length) {
      out.push(srcLines[cursor++]);
    }
    return out.join("\n") + (hadTrailingNewline || out.length > 0 ? "\n" : "");
  }

  async function ghApplyDiff(proj, rawDiff, opts = {}) {
    const pat = String(opts.pat || proj.pat || "").trim();
    if (!pat) {
      const err = new Error("A GitHub Personal Access Token (Contents: Read & Write, Pull requests: Read & Write) is required to apply diffs.");
      err.code = "NEED_PAT";
      throw err;
    }
    const diffText = extractDiffBlock(rawDiff);
    if (!diffText) throw new Error("No unified diff found to apply.");
    const patches = parseUnifiedDiff(diffText);

    const effectiveProj = { ...proj, pat };
    const info = await ghGetRepoInfo(effectiveProj);
    const baseBranch = info.branch;
    const directCommit = Boolean(opts.directCommit);
    const commitMsg = String(opts.message || "").trim() || `chore(cos): apply patch (${patches.map((p) => p.targetPath).slice(0, 3).join(", ")})`;

    // 1. Resolve base branch commit & tree.
    const refData = await ghRequest(`/repos/${info.full}/git/ref/heads/${encodeURIComponent(baseBranch)}`, { pat });
    const baseCommitSha = refData.object.sha;
    const baseCommit = await ghRequest(`/repos/${info.full}/git/commits/${baseCommitSha}`, { pat });
    const baseTreeSha = baseCommit.tree.sha;

    // 2. Build updated blobs atomically in memory (fail before touching GitHub refs).
    const treeEntries = [];
    for (const p of patches) {
      if (p.isDelete) {
        treeEntries.push({ path: p.targetPath, mode: "100644", type: "blob", sha: null });
        continue;
      }
      const orig = p.isNew ? "" : await ghGetRawFile(info, p.targetPath, pat);
      if (!p.isNew && orig === "") {
        throw new Error(`Target file not found on ${baseBranch}: ${p.targetPath}`);
      }
      const updated = applyPatchToText(orig, p);
      const blob = await ghRequest(`/repos/${info.full}/git/blobs`, {
        method: "POST",
        pat,
        body: { content: updated, encoding: "utf-8" }
      });
      treeEntries.push({ path: p.targetPath, mode: "100644", type: "blob", sha: blob.sha });
    }

    // 3. Create new tree & commit.
    const newTree = await ghRequest(`/repos/${info.full}/git/trees`, {
      method: "POST",
      pat,
      body: { base_tree: baseTreeSha, tree: treeEntries }
    });
    const newCommit = await ghRequest(`/repos/${info.full}/git/commits`, {
      method: "POST",
      pat,
      body: { message: commitMsg, tree: newTree.sha, parents: [baseCommitSha] }
    });

    // 4. Direct commit (opt-in) OR safe new branch + Pull Request (default).
    if (directCommit) {
      await ghRequest(`/repos/${info.full}/git/refs/heads/${encodeURIComponent(baseBranch)}`, {
        method: "PATCH",
        pat,
        body: { sha: newCommit.sha, force: false }
      });
      _fileCache.clear();
      return {
        mode: "direct_commit",
        branch: baseBranch,
        commitSha: newCommit.sha.slice(0, 7),
        files: patches.map((p) => p.targetPath),
        url: `https://github.com/${info.full}/commit/${newCommit.sha}`
      };
    }

    const stamp = new Date().toISOString().replace(/[-:TZ.]/g, "").slice(0, 14);
    const patchBranch = `cos/patch-${stamp}`;
    await ghRequest(`/repos/${info.full}/git/refs`, {
      method: "POST",
      pat,
      body: { ref: `refs/heads/${patchBranch}`, sha: newCommit.sha }
    });
    const pr = await ghRequest(`/repos/${info.full}/pulls`, {
      method: "POST",
      pat,
      body: {
        title: commitMsg,
        head: patchBranch,
        base: baseBranch,
        body: [
          "Applied via **ContextOS Bridge** from a web AI unified diff.",
          "",
          "Files touched:",
          ...patches.map((p) => `- \`${p.targetPath}\``),
          "",
          "> Review carefully and run CI/tests before merging."
        ].join("\n")
      }
    });
    return {
      mode: "pr",
      branch: patchBranch,
      prNumber: pr.number,
      commitSha: newCommit.sha.slice(0, 7),
      files: patches.map((p) => p.targetPath),
      url: pr.html_url
    };
  }

  global.CosGitHub = {
    parseGitHubRepo,
    ghHealth,
    ghStatus,
    ghContext,
    ghApplyDiff,
    extractDiffBlock,
    parseUnifiedDiff,
    applyPatchToText
  };
})(typeof globalThis !== "undefined" ? globalThis : this);
