"use strict";

const API = "https://openrouter.ai/api/v1";
// Big AI labs the "auto-pick" buttons choose from (one newest model each)
const LABS = ["openai", "google", "anthropic", "x-ai", "deepseek", "meta-llama", "mistralai", "qwen", "moonshotai"];
const MAX_PAID_OUT_PER_MILLION = 10; // "Auto-pick newest" skips models pricier than this ($ per 1M output tokens)

const $ = (s) => document.querySelector(s);

const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage may be blocked */ } },
};

const state = {
  key: store.get("key", ""),
  selected: store.get("selected", []),
  history: store.get("history", []),
  models: [],
  ctrl: null,
  busy: false,
};

/* ---------- helpers ---------- */
function esc(s) {
  return s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
}

// Tiny, safe markdown: code blocks, inline code, bold, headings, bullets
function md(src) {
  return src.split("```").map((p, i) => {
    if (i % 2 === 1) {
      const nl = p.indexOf("\n");
      const code = nl >= 0 ? p.slice(nl + 1) : p;
      return "<pre><code>" + esc(code.replace(/\n$/, "")) + "</code></pre>";
    }
    let h = esc(p);
    h = h.replace(/`([^`\n]+)`/g, "<code>$1</code>");
    h = h.replace(/\*\*([^*\n]+)\*\*/g, "<strong>$1</strong>");
    h = h.replace(/^#{1,6}\s+(.+)$/gm, "<strong class='h'>$1</strong>");
    h = h.replace(/^\s*[-*]\s+(.+)$/gm, "• $1");
    return h;
  }).join("");
}

let toastTimer = 0;
function toast(msg) {
  const t = $("#toast");
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, 3200);
}

function copy(text) {
  navigator.clipboard.writeText(text).then(() => toast("Copied"), () => toast("Couldn't copy"));
}

const findModel = (id) => state.models.find((m) => m.id === id);
const nameOf = (id) => findModel(id)?.name || id;
const isFree = (m) => !!m.pricing && Number(m.pricing.prompt) === 0 && Number(m.pricing.completion) === 0;
const isText = (m) => {
  const out = m.architecture?.output_modalities;
  return !out || (out.length === 1 && out[0] === "text");
};
const outPerMillion = (m) => Number(m.pricing?.completion || 0) * 1e6;

/* ---------- models ---------- */
async function loadModels() {
  try {
    const res = await fetch(API + "/models");
    if (!res.ok) throw new Error("HTTP " + res.status);
    const j = await res.json();
    state.models = (j.data || []).filter(isText).sort((a, b) => (b.created || 0) - (a.created || 0));
    if (!state.selected.length) {
      state.selected = autoPick("free");
      store.set("selected", state.selected);
    }
    renderChips();
  } catch {
    toast("Couldn't load the model list. Check your internet.");
  }
}

function autoPick(mode) {
  const picks = [];
  for (const lab of LABS) {
    const pool = state.models.filter((m) => {
      if (!m.id.startsWith(lab + "/")) return false;
      if (mode === "free") return isFree(m);
      return !isFree(m) && outPerMillion(m) <= MAX_PAID_OUT_PER_MILLION;
    });
    if (pool.length) picks.push(pool[0].id); // list is already newest-first
  }
  return picks;
}

function setSelected(ids) {
  state.selected = ids;
  store.set("selected", ids);
  renderChips();
}

function renderChips() {
  const box = $("#chips");
  box.innerHTML = "";
  if (!state.selected.length) {
    box.innerHTML = '<span class="none">No AIs selected yet. Tap “Choose AIs”.</span>';
    return;
  }
  for (const id of state.selected) {
    const b = document.createElement("button");
    b.className = "chip ghost";
    b.textContent = nameOf(id).replace(/^[^:]+:\s*/, "");
    b.title = id;
    b.onclick = () => setSelected(state.selected.filter((x) => x !== id));
    box.appendChild(b);
  }
}

function renderModelList() {
  const q = $("#modelSearch").value.trim().toLowerCase();
  const freeOnly = $("#freeOnly").checked;
  const sel = new Set(state.selected);
  let list = state.models.filter((m) => {
    if (freeOnly && !isFree(m)) return false;
    if (!q) return true;
    return m.id.toLowerCase().includes(q) || (m.name || "").toLowerCase().includes(q);
  });
  // selected first, then newest
  list = [...list.filter((m) => sel.has(m.id)), ...list.filter((m) => !sel.has(m.id))].slice(0, 150);
  const box = $("#modelList");
  box.innerHTML = "";
  if (!state.models.length) { box.textContent = "Model list not loaded yet."; return; }
  for (const m of list) {
    const row = document.createElement("label");
    row.className = "mrow";
    const cb = document.createElement("input");
    cb.type = "checkbox";
    cb.checked = sel.has(m.id);
    cb.onchange = () => {
      setSelected(cb.checked ? [...state.selected, m.id] : state.selected.filter((x) => x !== m.id));
    };
    const name = document.createElement("span");
    name.className = "mname";
    name.textContent = m.name || m.id;
    const small = document.createElement("small");
    small.textContent = m.id;
    name.appendChild(small);
    const price = document.createElement("span");
    price.className = "price" + (isFree(m) ? " free" : "");
    price.textContent = isFree(m) ? "Free" : "$" + outPerMillion(m).toFixed(2) + "/M out";
    row.append(cb, name, price);
    box.appendChild(row);
  }
}

/* ---------- result cards ---------- */
function makeCard(id) {
  const el = document.createElement("article");
  el.className = "card";
  el.innerHTML = '<header><div><strong class="nm"></strong><small class="id"></small></div>' +
    '<div class="meta"><span class="st"></span><button class="ghost sm cp" hidden>Copy</button></div></header>' +
    '<div class="body"></div>';
  el.querySelector(".nm").textContent = nameOf(id);
  el.querySelector(".id").textContent = id;
  const body = el.querySelector(".body");
  const st = el.querySelector(".st");
  const cp = el.querySelector(".cp");
  let text = "";
  let raf = 0;
  const paint = () => { raf = 0; body.innerHTML = md(text); };
  const flush = () => { if (raf) { cancelAnimationFrame(raf); raf = 0; } body.innerHTML = md(text); };
  return {
    el,
    setStatus(s) { st.textContent = s; st.className = "st"; },
    setText(t) { text = t; if (!raf) raf = requestAnimationFrame(paint); },
    setDone(secs) {
      flush();
      st.textContent = secs ? secs + "s" : "";
      st.className = "st ok";
      cp.hidden = false;
      cp.onclick = () => copy(text);
    },
    setError(msg) {
      flush();
      st.textContent = "error";
      st.className = "st err";
      const d = document.createElement("div");
      d.className = "errmsg";
      d.textContent = msg;
      body.appendChild(d);
    },
  };
}

/* ---------- asking the AIs ---------- */
async function errMsg(res) {
  let detail = "";
  try { const j = await res.json(); detail = j.error?.message || ""; } catch { /* ignore */ }
  if (res.status === 401) return "Invalid API key. Check Settings.";
  if (res.status === 402) return "Not enough OpenRouter credit. This model isn't free.";
  if (res.status === 429) return "Rate limited. Free models have limits, try again in a minute.";
  if (res.status === 404) return "This model isn't available right now. " + detail;
  return detail || "Request failed (HTTP " + res.status + ")";
}

async function runOne(id, prompt, card, signal, entry) {
  const t0 = performance.now();
  let text = "";
  card.setStatus("waiting…");
  try {
    const res = await fetch(API + "/chat/completions", {
      method: "POST",
      signal,
      headers: {
        "Authorization": "Bearer " + state.key,
        "Content-Type": "application/json",
        "HTTP-Referer": location.origin,
        "X-Title": "AI Compare",
      },
      body: JSON.stringify({ model: id, stream: true, messages: [{ role: "user", content: prompt }] }),
    });
    if (!res.ok) throw new Error(await errMsg(res));

    const reader = res.body.getReader();
    const dec = new TextDecoder();
    let buf = "";
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      let i;
      while ((i = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, i).trim();
        buf = buf.slice(i + 1);
        if (!line.startsWith("data:")) continue;
        const data = line.slice(5).trim();
        if (!data || data === "[DONE]") continue;
        try {
          const j = JSON.parse(data);
          if (j.error) throw new Error(j.error.message || "Model error");
          const d = j.choices?.[0]?.delta?.content;
          if (d) { text += d; card.setText(text); card.setStatus("answering…"); }
        } catch (e) {
          if (!(e instanceof SyntaxError)) throw e;
        }
      }
    }
    const secs = ((performance.now() - t0) / 1000).toFixed(1);
    if (!text) {
      card.setError("Empty reply. The model may be busy or rate-limited. Try again.");
      entry.answers[id] = { error: "Empty reply" };
      return;
    }
    card.setDone(secs);
    entry.answers[id] = { text, secs };
  } catch (e) {
    if (e.name === "AbortError") {
      card.setStatus("stopped");
      entry.answers[id] = { text, stopped: true };
      return;
    }
    card.setError(e.message || "Something went wrong");
    entry.answers[id] = { error: e.message || "Error", text };
  }
}

function setBusy(b) {
  state.busy = b;
  $("#btnSend").textContent = b ? "Stop" : "Ask all";
}

async function askAll() {
  if (state.busy) { state.ctrl?.abort(); return; }
  const prompt = $("#prompt").value.trim();
  if (!prompt) { toast("Type a question first"); return; }
  if (!state.key) { toast("Add your OpenRouter key first"); openSettings(); return; }
  if (!state.selected.length) { openModels(); return; }

  const ctrl = new AbortController();
  state.ctrl = ctrl;
  const entry = { id: Date.now(), prompt, ts: Date.now(), answers: {} };
  const results = $("#results");
  results.innerHTML = "";
  const cards = {};
  for (const id of state.selected) {
    cards[id] = makeCard(id);
    results.appendChild(cards[id].el);
  }
  setBusy(true);
  await Promise.all(state.selected.map((id) => runOne(id, prompt, cards[id], ctrl.signal, entry)));
  setBusy(false);
  state.history.unshift(entry);
  state.history = state.history.slice(0, 50);
  store.set("history", state.history);
}

/* ---------- history ---------- */
function showEntry(entry) {
  $("#prompt").value = entry.prompt;
  const results = $("#results");
  results.innerHTML = "";
  for (const id of Object.keys(entry.answers)) {
    const a = entry.answers[id];
    const card = makeCard(id);
    results.appendChild(card.el);
    card.setText(a.text || "");
    if (a.error) card.setError(a.error); else card.setDone(a.secs);
  }
}

function renderHistory() {
  const box = $("#histList");
  box.innerHTML = "";
  if (!state.history.length) { box.textContent = "Nothing here yet."; return; }
  for (const e of state.history) {
    const b = document.createElement("button");
    b.className = "hitem";
    b.textContent = e.prompt.length > 90 ? e.prompt.slice(0, 90) + "…" : e.prompt;
    const small = document.createElement("small");
    small.textContent = new Date(e.ts).toLocaleString() + " · " + Object.keys(e.answers).length + " answers";
    b.appendChild(small);
    b.onclick = () => { showEntry(e); $("#dlgHistory").close(); };
    box.appendChild(b);
  }
}

/* ---------- dialogs ---------- */
function openSettings() { $("#keyInput").value = state.key; $("#dlgSettings").showModal(); }
function openModels() { renderModelList(); $("#dlgModels").showModal(); }
function openHistory() { renderHistory(); $("#dlgHistory").showModal(); }

function init() {
  $("#btnSend").onclick = askAll;
  $("#btnSettings").onclick = openSettings;
  $("#btnModels").onclick = openModels;
  $("#btnHistory").onclick = openHistory;
  $("#prompt").addEventListener("keydown", (e) => {
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) askAll();
  });

  $("#btnSaveKey").onclick = () => {
    state.key = $("#keyInput").value.trim();
    store.set("key", state.key);
    $("#dlgSettings").close();
    toast(state.key ? "Key saved" : "Key removed");
  };
  $("#btnClearHist").onclick = () => {
    state.history = [];
    store.set("history", []);
    toast("History cleared");
  };

  $("#btnAutoFree").onclick = () => { setSelected(autoPick("free")); renderModelList(); };
  $("#btnAutoPaid").onclick = () => { setSelected(autoPick("paid")); renderModelList(); };
  $("#btnNone").onclick = () => { setSelected([]); renderModelList(); };
  $("#modelSearch").oninput = renderModelList;
  $("#freeOnly").onchange = renderModelList;

  document.querySelectorAll("dialog").forEach((d) => {
    d.addEventListener("click", (e) => { if (e.target === d) d.close(); });
    d.querySelectorAll("[data-close]").forEach((b) => { b.onclick = () => d.close(); });
  });

  renderChips();
  loadModels();
  if (!state.key) setTimeout(openSettings, 400);

  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("sw.js").catch(() => { /* app still works without it */ });
  }
}

init();
