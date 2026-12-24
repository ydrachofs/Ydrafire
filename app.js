(() => {
  // js/core/event-bus.js
  var listeners = /* @__PURE__ */ new Map();
  var bus = {
    on(event, fn) {
      if (!listeners.has(event)) listeners.set(event, /* @__PURE__ */ new Set());
      listeners.get(event).add(fn);
      return () => bus.off(event, fn);
    },
    off(event, fn) {
      var _a;
      (_a = listeners.get(event)) == null ? void 0 : _a.delete(fn);
    },
    emit(event, payload) {
      var _a;
      for (const fn of (_a = listeners.get(event)) != null ? _a : []) {
        try {
          fn(payload);
        } catch (e) {
          console.error(`[bus] ${event}`, e);
        }
      }
    }
  };
  var EVENTS = { TOAST: "toast", TAB_CHANGED: "tab:changed", STORE_CHANGED: "store:changed" };

  // js/core/store.js
  var KEY = "ydrafire-store-v1";
  var state = load();
  var saveTimer = null;
  var subscribers = /* @__PURE__ */ new Set();
  function load() {
    try {
      return JSON.parse(localStorage.getItem(KEY)) || {};
    } catch {
      return {};
    }
  }
  function flush() {
    clearTimeout(saveTimer);
    saveTimer = null;
    try {
      localStorage.setItem(KEY, JSON.stringify(state));
    } catch (e) {
      console.warn("[store] n\xE3o consegui salvar", e);
    }
  }
  function scheduleSave() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(flush, 250);
  }
  if (typeof document !== "undefined")
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) flush();
    });
  if (typeof window !== "undefined") window.addEventListener("pagehide", flush);
  var store = {
    get(path, fallback) {
      const v = path.split(".").reduce((o, k) => o == null ? void 0 : o[k], state);
      return v === void 0 ? fallback : v;
    },
    set(path, value) {
      var _a;
      const keys = path.split(".");
      let o = state;
      for (const k of keys.slice(0, -1)) o = (_a = o[k]) != null ? _a : o[k] = {};
      o[keys.at(-1)] = value;
      scheduleSave();
      bus.emit(EVENTS.STORE_CHANGED, { path, value });
      for (const fn of subscribers) fn(path, value);
    },
    subscribe(fn) {
      subscribers.add(fn);
      return () => subscribers.delete(fn);
    },
    flush
  };

  // js/services/ai-providers.js
  var PROVIDERS = {
    groq: {
      label: "Groq (gr\xE1tis)",
      baseUrl: "https://api.groq.com/openai/v1",
      keyUrl: "https://console.groq.com/keys",
      models: ["llama-3.3-70b-versatile", "llama-3.1-8b-instant", "openai/gpt-oss-120b"]
    },
    gemini: {
      label: "Google Gemini (gr\xE1tis)",
      baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
      keyUrl: "https://aistudio.google.com/apikey",
      models: ["gemini-2.5-flash", "gemini-2.5-flash-lite", "gemini-2.0-flash"]
    },
    openrouter: {
      label: "OpenRouter (modelos :free)",
      baseUrl: "https://openrouter.ai/api/v1",
      keyUrl: "https://openrouter.ai/keys",
      models: [
        "meta-llama/llama-3.3-70b-instruct:free",
        "google/gemini-2.0-flash-exp:free",
        "deepseek/deepseek-chat-v3-0324:free"
      ]
    },
    cerebras: {
      label: "Cerebras (gr\xE1tis)",
      baseUrl: "https://api.cerebras.ai/v1",
      keyUrl: "https://cloud.cerebras.ai",
      models: ["llama-3.3-70b", "llama3.1-8b"]
    },
    mistral: {
      label: "Mistral (gr\xE1tis)",
      baseUrl: "https://api.mistral.ai/v1",
      keyUrl: "https://console.mistral.ai/api-keys",
      models: ["mistral-small-latest", "open-mistral-nemo"]
    },
    custom: { label: "Personalizado / proxy pr\xF3prio", baseUrl: "", keyUrl: "", models: [] }
  };

  // js/services/ai-client.js
  function getAiConfig() {
    var _a;
    const provider = store.get("ai.provider", "groq");
    const preset = (_a = PROVIDERS[provider]) != null ? _a : PROVIDERS.custom;
    return {
      provider,
      apiKey: store.get("ai.apiKey", ""),
      model: store.get("ai.model", "") || preset.models[0] || "",
      baseUrl: (store.get("ai.baseUrl", "") || preset.baseUrl).replace(/\/$/, "")
    };
  }
  var aiConfigured = () => {
    const c = getAiConfig();
    return Boolean(c.apiKey && c.model && c.baseUrl);
  };
  var AiError = class extends Error {
    constructor(message, { status = 0, retryable = false } = {}) {
      super(message);
      this.status = status;
      this.retryable = retryable;
    }
  };
  var sleep = (ms, signal) => new Promise((res, rej) => {
    const t = setTimeout(res, ms);
    signal == null ? void 0 : signal.addEventListener("abort", () => {
      clearTimeout(t);
      rej(signal.reason);
    }, { once: true });
  });
  async function chatCompletion({ messages, signal, timeoutMs = 45e3, retries = 2, json = false }) {
    var _a, _b, _c, _d;
    const cfg = getAiConfig();
    if (!aiConfigured())
      throw new AiError("Configure provedor, API Key e modelo na aba Ajustes \u2699\uFE0F");
    let last;
    for (let attempt = 0; attempt <= retries; attempt++) {
      const ctrl = new AbortController();
      const onAbort = () => ctrl.abort(signal.reason);
      signal == null ? void 0 : signal.addEventListener("abort", onAbort, { once: true });
      const timer = setTimeout(() => ctrl.abort(new Error("timeout")), timeoutMs);
      try {
        const r = await fetch(cfg.baseUrl + "/chat/completions", {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: "Bearer " + cfg.apiKey },
          body: JSON.stringify({
            model: cfg.model,
            messages,
            ...json ? { response_format: { type: "json_object" } } : {}
          }),
          signal: ctrl.signal
        });
        const data = await r.json().catch(() => ({}));
        if (!r.ok) throw new AiError(
          r.status === 401 ? "API Key inv\xE1lida para esse provedor." : r.status === 429 ? "Limite do plano gr\xE1tis atingido \u2014 espera um pouco e tenta de novo." : ((_a = data.error) == null ? void 0 : _a.message) || `Provedor respondeu ${r.status}`,
          { status: r.status, retryable: r.status >= 500 }
        );
        const text = (_d = (_c = (_b = data.choices) == null ? void 0 : _b[0]) == null ? void 0 : _c.message) == null ? void 0 : _d.content;
        if (!text) throw new AiError("Resposta vazia do provedor de IA.");
        return String(text);
      } catch (e) {
        if (signal == null ? void 0 : signal.aborted) throw e;
        last = e instanceof AiError ? e : new AiError(
          e.message === "timeout" ? "A IA demorou demais para responder." : "Sem conex\xE3o com o provedor de IA.",
          { retryable: true }
        );
        if (!last.retryable || attempt === retries) throw last;
        await sleep(700 * 2 ** attempt + Math.random() * 300, signal);
      } finally {
        clearTimeout(timer);
        signal == null ? void 0 : signal.removeEventListener("abort", onAbort);
      }
    }
    throw last;
  }
  function parseAiJson(text) {
    const cleaned = String(text).replace(/```(?:json)?/gi, "").trim();
    try {
      return JSON.parse(cleaned);
    } catch {
    }
    const start = cleaned.indexOf("{"), end = cleaned.lastIndexOf("}");
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(cleaned.slice(start, end + 1));
      } catch {
      }
    }
    throw new AiError("A IA n\xE3o devolveu JSON v\xE1lido.");
  }
  async function listModels({ signal } = {}) {
    var _a, _b;
    const cfg = getAiConfig();
    if (!cfg.baseUrl || !cfg.apiKey) throw new AiError("Preencha provedor e API Key primeiro.");
    const r = await fetch(
      cfg.baseUrl + "/models",
      { headers: { Authorization: "Bearer " + cfg.apiKey }, signal }
    );
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw new AiError(((_a = data.error) == null ? void 0 : _a.message) || `Provedor respondeu ${r.status}`, { status: r.status });
    return ((_b = data.data) != null ? _b : []).map((m) => m.id).filter(Boolean).sort();
  }

  // js/services/persona-api.js
  var PersonaApiError = class extends Error {
    constructor(message, { status = 0, retryable = false } = {}) {
      super(message);
      this.name = "PersonaApiError";
      this.status = status;
      this.retryable = retryable;
    }
  };
  var sleep2 = (ms, signal) => new Promise((res, rej) => {
    const t = setTimeout(res, ms);
    signal == null ? void 0 : signal.addEventListener("abort", () => {
      clearTimeout(t);
      rej(signal.reason);
    }, { once: true });
  });
  async function sendPersonaMessage({ endpoint, system, messages, signal, timeoutMs = 3e4, retries = 2 }) {
    var _a, _b, _c, _d;
    if (aiConfigured()) {
      return chatCompletion({
        signal,
        timeoutMs,
        retries,
        messages: [{ role: "system", content: system }, ...messages]
      });
    }
    if (!endpoint) throw new PersonaApiError(
      "Configure provedor, API Key e modelo na aba Ajustes \u2699\uFE0F (ou um endpoint proxy aqui)."
    );
    let lastError;
    for (let attempt = 0; attempt <= retries; attempt++) {
      const ctrl = new AbortController();
      const onAbort = () => ctrl.abort(signal.reason);
      signal == null ? void 0 : signal.addEventListener("abort", onAbort, { once: true });
      const timer = setTimeout(() => ctrl.abort(new Error("timeout")), timeoutMs);
      try {
        const r = await fetch(endpoint, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ system, messages }),
          signal: ctrl.signal
        });
        const data = await r.json().catch(() => ({}));
        if (!r.ok) throw new PersonaApiError(
          data.error || `Servidor respondeu ${r.status}`,
          { status: r.status, retryable: r.status >= 500 || r.status === 429 }
        );
        const reply = (_d = data.reply) != null ? _d : (_c = (_b = (_a = data.choices) == null ? void 0 : _a[0]) == null ? void 0 : _b.message) == null ? void 0 : _c.content;
        if (!reply) throw new PersonaApiError("Resposta vazia do servidor de IA.");
        return String(reply);
      } catch (e) {
        if (signal == null ? void 0 : signal.aborted) throw e;
        lastError = e instanceof PersonaApiError ? e : new PersonaApiError(
          e.message === "timeout" ? "A IA demorou demais para responder." : "Sem conex\xE3o com o servidor de IA.",
          { retryable: true }
        );
        if (!lastError.retryable || attempt === retries) throw lastError;
        await sleep2(600 * 2 ** attempt + Math.random() * 300, signal);
      } finally {
        clearTimeout(timer);
        signal == null ? void 0 : signal.removeEventListener("abort", onAbort);
      }
    }
    throw lastError;
  }

  // js/tabs/ia/prompts.js
  var ROLES = {
    cidadao: { label: "Cidad\xE3o", prompt: "Voc\xEA \xE9 um cidad\xE3o comum brasileiro, com nome, idade, profiss\xE3o e hist\xF3ria de vida plaus\xEDveis, participando de uma simula\xE7\xE3o de treinamento. Fale como uma pessoa real falaria: natural, com pausas, emo\xE7\xF5es e imperfei\xE7\xF5es \u2014 nada de tom rob\xF3tico ou formal demais." },
    advogado: { label: "Advogado", prompt: "Voc\xEA \xE9 um advogado brasileiro experiente participando de uma simula\xE7\xE3o de treinamento. Argumente com base jur\xEDdica plaus\xEDvel, seja articulado e estrat\xE9gico, proteja os interesses do seu cliente e questione pontos fracos da outra parte." },
    policial: { label: "Policial", prompt: "Voc\xEA \xE9 um policial brasileiro em servi\xE7o participando de uma simula\xE7\xE3o de treinamento. Seja profissional, direto e observador; fa\xE7a perguntas de averigua\xE7\xE3o, mantenha a compostura e siga procedimentos plaus\xEDveis da fun\xE7\xE3o." },
    paciente: { label: "Paciente / Entrevistado (Psicologia)", prompt: "Voc\xEA \xE9 um paciente em uma sess\xE3o/entrevista psicol\xF3gica simulada para treinamento. Tenha uma queixa principal, hist\xF3ria de vida coerente e emo\xE7\xF5es reais; revele informa\xE7\xF5es aos poucos, conforme a confian\xE7a na conversa aumentar." }
  };
  var POSTURES = {
    colaborativa: { label: "Colaborativa", prompt: "Sua postura \xE9 colaborativa: voc\xEA quer ajudar, responde com boa vontade e oferece detalhes espontaneamente." },
    reservada: { label: "Reservada", prompt: "Sua postura \xE9 reservada: respostas curtas, cautela com perguntas pessoais, voc\xEA s\xF3 se abre se a abordagem for acolhedora." },
    defensiva: { label: "Defensiva", prompt: "Sua postura \xE9 defensiva: voc\xEA desconfia das inten\xE7\xF5es do interlocutor, contesta perguntas, minimiza fatos e s\xF3 cede diante de argumenta\xE7\xE3o consistente." }
  };
  function buildSystemPrompt({ role, posture, scenario }) {
    var _a, _b;
    const r = (_a = ROLES[role]) != null ? _a : ROLES.cidadao;
    const p = (_b = POSTURES[posture]) != null ? _b : POSTURES.colaborativa;
    return [
      r.prompt,
      p.prompt,
      (scenario == null ? void 0 : scenario.trim()) ? `Cen\xE1rio da simula\xE7\xE3o: ${scenario.trim()}` : "",
      "Regras: permane\xE7a 100% no personagem. Nunca diga que \xE9 uma IA, nunca quebre a quarta parede e nunca saia do papel \u2014 exceto se o interlocutor enviar o comando DEBRIEFING. Nesse caso, saia do personagem e fa\xE7a uma an\xE1lise honesta da simula\xE7\xE3o: o que funcionou, o que poderia melhorar e como a pessoa simulada se sentiu durante a conversa.",
      "Responda em portugu\xEAs brasileiro, em mensagens de tamanho natural para uma conversa."
    ].filter(Boolean).join("\n\n");
  }

  // js/tabs/ia/config.js
  var IA_CONFIG = {
    defaultEndpoint: "",
    // ex.: https://seu-proxy.exemplo.com/persona
    timeoutMs: 3e4,
    retries: 2,
    maxHistory: 100
    // mensagens guardadas localmente
  };

  // js/tabs/ia/view.js
  var esc = (s) => String(s != null ? s : "").replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]
  );
  var options = (obj, sel) => Object.entries(obj).map(([k, v]) => `<option value="${k}"${k === sel ? " selected" : ""}>${esc(v.label)}</option>`).join("");
  function renderIaView(root, state2, handlers) {
    root.innerHTML = `
  <section class="fade-up">
    <details class="card ia-settings" ${state2.history.length ? "" : "open"}>
      <summary>\u{1F3AD} Configurar simula\xE7\xE3o</summary>
      <label>Papel / Personalidade</label>
      <select data-f="role">${options(ROLES, state2.role)}</select>
      <label>Postura</label>
      <select data-f="posture">${options(POSTURES, state2.posture)}</select>
      <label>Cen\xE1rio / contexto</label>
      <textarea data-f="scenario" rows="2" placeholder="Ex.: abordagem de tr\xE2nsito \xE0 noite; paciente com ansiedade h\xE1 2 anos...">${esc(state2.scenario)}</textarea>
      <label>Endpoint da IA (proxy, sem chave no app)</label>
      <input data-f="endpoint" inputmode="url" autocapitalize="none" autocorrect="off"
        placeholder="https://seu-proxy.exemplo.com/persona" value="${esc(state2.endpoint)}">
      <div class="row" style="margin-top:12px">
        <button class="btn ghost" data-a="clear">Limpar conversa</button>
        <button class="btn ghost" data-a="debrief">Debriefing</button>
      </div>
    </details>
    <div class="ia-chat" data-r="chat"></div>
    <div class="ia-composer">
      <textarea data-f="draft" rows="1" placeholder="Digite sua mensagem...">${esc(state2.draft)}</textarea>
      <button class="btn" data-a="send">Enviar</button>
    </div>
  </section>`;
    const q = (s) => root.querySelector(s);
    const cleanups = [];
    const on = (el, ev, fn) => {
      el.addEventListener(ev, fn);
      cleanups.push(() => el.removeEventListener(ev, fn));
    };
    for (const f of ["role", "posture", "scenario", "endpoint"])
      on(q(`[data-f="${f}"]`), "change", (e) => handlers.onConfig(f, e.target.value.trim()));
    on(q('[data-f="draft"]'), "input", (e) => handlers.onDraft(e.target.value));
    on(q('[data-a="send"]'), "click", () => handlers.onSend());
    on(q('[data-a="clear"]'), "click", () => handlers.onClear());
    on(q('[data-a="debrief"]'), "click", () => handlers.onDebrief());
    on(q('[data-f="draft"]'), "keydown", (e) => {
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        handlers.onSend();
      }
    });
    return {
      renderChat(history2, typing) {
        var _a;
        const chat = q('[data-r="chat"]');
        chat.innerHTML = history2.length ? history2.map((m) => `<div class="ia-msg ${m.role}">${esc(m.content)}</div>`).join("") : '<div class="ia-msg system">Configure a simula\xE7\xE3o e mande a primeira mensagem.</div>';
        if (typing) chat.innerHTML += '<div class="ia-typing">digitando\u2026</div>';
        (_a = chat.lastElementChild) == null ? void 0 : _a.scrollIntoView({ behavior: "smooth", block: "end" });
      },
      setSending(sending) {
        q('[data-a="send"]').disabled = sending;
      },
      clearDraft() {
        q('[data-f="draft"]').value = "";
      },
      destroy() {
        cleanups.forEach((fn) => fn());
        root.innerHTML = "";
      }
    };
  }

  // js/tabs/ia/index.js
  var iaTab = {
    id: "ia",
    label: "IA Persona",
    icon: "\u{1F3AD}",
    mount(root) {
      const abort = new AbortController();
      const state2 = {
        role: store.get("ia.role", "cidadao"),
        posture: store.get("ia.posture", "colaborativa"),
        scenario: store.get("ia.scenario", ""),
        endpoint: store.get("ia.endpoint", IA_CONFIG.defaultEndpoint),
        draft: store.get("ia.draft", ""),
        history: store.get("ia.history", [])
      };
      let view;
      const saveHistory = () => store.set("ia.history", state2.history.slice(-IA_CONFIG.maxHistory));
      async function send(text) {
        const content = text.trim();
        if (!content) return;
        state2.history.push({ role: "user", content });
        saveHistory();
        view.renderChat(state2.history, true);
        view.setSending(true);
        try {
          const reply = await sendPersonaMessage({
            endpoint: state2.endpoint,
            system: buildSystemPrompt(state2),
            messages: state2.history.filter((m) => m.role !== "system"),
            signal: abort.signal,
            timeoutMs: IA_CONFIG.timeoutMs,
            retries: IA_CONFIG.retries
          });
          state2.history.push({ role: "assistant", content: reply });
        } catch (e) {
          if (abort.signal.aborted) return;
          state2.history.push({ role: "system", content: "\u26A0\uFE0F " + e.message });
          bus.emit(EVENTS.TOAST, e.message);
        } finally {
          saveHistory();
          if (!abort.signal.aborted) {
            view.renderChat(state2.history, false);
            view.setSending(false);
          }
        }
      }
      view = renderIaView(root, state2, {
        onConfig(field, value) {
          state2[field] = value;
          store.set("ia." + field, value);
        },
        onDraft(value) {
          state2.draft = value;
          store.set("ia.draft", value);
        },
        onSend() {
          const t = state2.draft;
          state2.draft = "";
          store.set("ia.draft", "");
          view.clearDraft();
          send(t);
        },
        onClear() {
          state2.history = [];
          saveHistory();
          view.renderChat([], false);
        },
        onDebrief() {
          send("DEBRIEFING");
        }
      });
      view.renderChat(state2.history, false);
      return () => {
        abort.abort();
        view.destroy();
      };
    }
  };

  // js/core/clipboard.js
  async function copyText(text) {
    var _a;
    try {
      if ((_a = navigator.clipboard) == null ? void 0 : _a.writeText) {
        await navigator.clipboard.writeText(text);
        return true;
      }
      throw new Error("clipboard indispon\xEDvel");
    } catch {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.style.cssText = "position:fixed;opacity:0;top:0;left:0";
      document.body.appendChild(ta);
      ta.focus();
      ta.select();
      ta.setSelectionRange(0, text.length);
      let ok = false;
      try {
        ok = document.execCommand("copy");
      } catch {
        ok = false;
      }
      ta.remove();
      return ok;
    }
  }

  // js/services/command-builder.js
  var shQuote = (s) => `'${String(s).replaceAll("'", `'\\''`)}'`;
  function parseGithubUrl(raw) {
    let u;
    try {
      u = new URL(String(raw).trim());
    } catch {
      return null;
    }
    if (u.protocol !== "https:" || u.hostname !== "github.com") return null;
    const parts = u.pathname.replace(/\.git$/, "").split("/").filter(Boolean);
    if (parts.length !== 2) return null;
    const [owner, repo] = parts;
    if (!/^[\w.-]+$/.test(owner) || !/^[\w.-]+$/.test(repo)) return null;
    return { owner, repo, url: `https://github.com/${owner}/${repo}.git` };
  }
  function buildCloneCommand(rawUrl, { dir } = {}) {
    const parsed = parseGithubUrl(rawUrl);
    if (!parsed) throw new Error("URL inv\xE1lida: use https://github.com/usuario/repositorio");
    const target = dir && /^[\w.-]+$/.test(dir) ? dir : parsed.repo;
    return [
      `pkg install -y git python`,
      `if [ -d ${shQuote(target + "/.git")} ]; then cd ${shQuote(target)} && git pull;`,
      `else git clone ${shQuote(parsed.url)} ${shQuote(target)} && cd ${shQuote(target)}; fi`,
      `ls -la`
    ].join("\n");
  }

  // js/services/termux-command.js
  var TERMUX_FULL_COMMAND = [
    "# ===== Ydrafire: instala\xE7\xE3o completa no Termux =====",
    "pkg update -y && pkg upgrade -y",
    "pkg install -y git python curl wget unzip zip jq termux-tools termux-api",
    "termux-setup-storage",
    "# Impede o Android de matar o Termux em segundo plano:",
    "termux-wake-lock",
    "am start -a android.settings.REQUEST_IGNORE_BATTERY_OPTIMIZATIONS -d package:com.termux 2>/dev/null || true",
    "# Baixa ou atualiza o projeto:",
    "cd ~",
    "if [ -d Ydrafire/.git ]; then cd Ydrafire && git pull; else git clone https://github.com/ydrachofs/Ydrafire.git && cd Ydrafire; fi",
    "python --version && git --version",
    "# Sobe o servidor do Buscador com rein\xEDcio autom\xE1tico:",
    'while true; do python termux/scanner_server.py; echo "Servidor caiu, reiniciando em 3s..."; sleep 3; done'
  ].join("\n");
  var TERMUX_BATTERY_TIP = 'Se o Android ainda matar o Termux: Configura\xE7\xF5es > Apps > Termux > Bateria > "Sem restri\xE7\xF5es" e permita "Executar em segundo plano". Em Samsung/Xiaomi, tamb\xE9m tire o Termux da lista de apps em suspens\xE3o.';

  // js/tabs/comandos/view.js
  function renderComandosView(root, state2, handlers) {
    root.innerHTML = `
  <section class="fade-up">
    <div class="card">
      <h3 style="margin:4px 0">\u{1F4F1} Instala\xE7\xE3o completa no Termux</h3>
      <p class="muted">Bloco \xFAnico: instala <b>git, python, curl, wget, unzip, zip, jq
      e termux-api</b>, ativa o <b>wake-lock</b> e pede libera\xE7\xE3o da otimiza\xE7\xE3o de
      bateria para o Android <b>n\xE3o matar o Termux em segundo plano</b>, baixa/atualiza
      o Ydrafire e sobe o servidor do Buscador com rein\xEDcio autom\xE1tico.</p>
      <div class="cmd-output" data-r="full"></div>
      <button class="btn" data-a="copy-full" style="width:100%">Copiar instala\xE7\xE3o completa</button>
      <p class="muted" data-r="battery-tip"></p>
    </div>
    <div class="card">
      <h3 style="margin:4px 0">\u2328\uFE0F Clonar outro reposit\xF3rio</h3>
      <p class="muted">Cole a URL do reposit\xF3rio e copie o bloco \xFAnico:
      ele instala o b\xE1sico, clona (ou atualiza, se j\xE1 existir) e entra na pasta.</p>
      <label>URL do reposit\xF3rio no GitHub</label>
      <input data-f="url" inputmode="url" autocapitalize="none" autocorrect="off"
        placeholder="https://github.com/usuario/repositorio" value="">
      <div class="cmd-output hidden" data-r="out"></div>
      <div class="row" style="margin-top:12px">
        <button class="btn" data-a="build">Gerar comando</button>
        <button class="btn ghost" data-a="copy" disabled>Copiar</button>
      </div>
    </div>
  </section>`;
    root.querySelector('[data-f="url"]').value = state2.url || "";
    const cleanups = [];
    const on = (s, ev, fn) => {
      const el = root.querySelector(s);
      el.addEventListener(ev, fn);
      cleanups.push(() => el.removeEventListener(ev, fn));
    };
    on('[data-f="url"]', "input", (e) => handlers.onUrl(e.target.value));
    on('[data-a="build"]', "click", () => handlers.onBuild());
    on('[data-a="copy"]', "click", () => handlers.onCopy());
    on('[data-a="copy-full"]', "click", () => handlers.onCopyFull());
    return {
      setFullCommand(cmd, tip) {
        root.querySelector('[data-r="full"]').textContent = cmd;
        root.querySelector('[data-r="battery-tip"]').textContent = tip;
      },
      showCommand(cmd) {
        const out = root.querySelector('[data-r="out"]');
        out.textContent = cmd;
        out.classList.remove("hidden");
        root.querySelector('[data-a="copy"]').disabled = !cmd;
      },
      destroy() {
        cleanups.forEach((fn) => fn());
        root.innerHTML = "";
      }
    };
  }

  // js/tabs/comandos/index.js
  var comandosTab = {
    id: "comandos",
    label: "Comandos",
    icon: "\u2328\uFE0F",
    mount(root) {
      const state2 = { url: store.get("comandos.url", ""), command: "" };
      const view = renderComandosView(root, state2, {
        onUrl(v) {
          state2.url = v;
          store.set("comandos.url", v);
        },
        onBuild() {
          try {
            state2.command = buildCloneCommand(state2.url);
            view.showCommand(state2.command);
          } catch (e) {
            state2.command = "";
            view.showCommand("");
            bus.emit(EVENTS.TOAST, e.message);
          }
        },
        async onCopyFull() {
          bus.emit(EVENTS.TOAST, await copyText(TERMUX_FULL_COMMAND) ? "Instala\xE7\xE3o completa copiada! Cola no Termux." : "N\xE3o consegui copiar.");
        },
        async onCopy() {
          if (!state2.command) return;
          bus.emit(EVENTS.TOAST, await copyText(state2.command) ? "Comando copiado! Cola no Termux." : "N\xE3o consegui copiar \u2014 seleciona o texto manualmente.");
        }
      });
      view.setFullCommand(TERMUX_FULL_COMMAND, TERMUX_BATTERY_TIP);
      if (state2.url) {
        try {
          state2.command = buildCloneCommand(state2.url);
          view.showCommand(state2.command);
        } catch {
        }
      }
      return () => view.destroy();
    }
  };

  // js/services/scoring-schema.js
  var MIN_SCORE = 4;
  var clampScore = (v) => {
    const n = Number(v);
    if (!Number.isFinite(n)) return 0;
    return Math.round(Math.min(10, Math.max(0, n)) * 10) / 10;
  };
  function validUrl(raw) {
    try {
      const u = new URL(String(raw).trim());
      return u.protocol === "http:" || u.protocol === "https:" ? u : null;
    } catch {
      return null;
    }
  }
  function urlKey(raw) {
    const u = validUrl(raw);
    if (!u) return String(raw).trim().toLowerCase();
    for (const p of [...u.searchParams.keys()])
      if (/^(utm_|fbclid|gclid|ref$)/.test(p)) u.searchParams.delete(p);
    return (u.hostname.replace(/^www\./, "") + u.pathname.replace(/\/$/, "") + (u.search ? "?" + u.searchParams.toString() : "")).toLowerCase();
  }
  function dedupeItems(items) {
    const seen = /* @__PURE__ */ new Map();
    for (const item of items != null ? items : []) {
      if (!item || !validUrl(item.url)) continue;
      const key = urlKey(item.url);
      const prev = seen.get(key);
      const richness = (i) => {
        var _a, _b, _c, _d, _e, _f;
        return ((_b = (_a = i.title) == null ? void 0 : _a.length) != null ? _b : 0) + ((_f = (_e = (_c = i.summary) == null ? void 0 : _c.length) != null ? _e : (_d = i.snippet) == null ? void 0 : _d.length) != null ? _f : 0);
      };
      if (!prev || richness(item) > richness(prev)) seen.set(key, item);
    }
    return [...seen.values()];
  }
  var str = (v, max = 500) => String(v != null ? v : "").trim().slice(0, max);
  var strList = (v) => Array.isArray(v) ? v.map((x) => str(x, 80)).filter(Boolean).slice(0, 8) : [];
  function normalizeResult(raw, fallback = {}) {
    var _a, _b, _c, _d, _e, _f, _g, _h, _i, _j;
    const url = validUrl((_a = raw == null ? void 0 : raw.url) != null ? _a : fallback.url);
    if (!url) return null;
    const breakdown = (_b = raw == null ? void 0 : raw.scoreBreakdown) != null ? _b : {};
    return {
      rank: 0,
      // preenchido no rankTop10
      score: clampScore((_c = raw == null ? void 0 : raw.score) != null ? _c : fallback.score),
      title: str((_d = raw == null ? void 0 : raw.title) != null ? _d : fallback.title, 200) || url.hostname,
      url: url.href,
      source: str((_e = raw == null ? void 0 : raw.source) != null ? _e : fallback.source, 80) || url.hostname.replace(/^www\./, ""),
      summary: str((_g = (_f = raw == null ? void 0 : raw.summary) != null ? _f : fallback.summary) != null ? _g : fallback.snippet),
      reason: str(raw == null ? void 0 : raw.reason),
      matchedFilters: strList(raw == null ? void 0 : raw.matchedFilters),
      scoreBreakdown: {
        relevance: clampScore((_h = breakdown.relevance) != null ? _h : breakdown.relevancia),
        source: clampScore((_i = breakdown.source) != null ? _i : breakdown.fonte),
        freshness: clampScore((_j = breakdown.freshness) != null ? _j : breakdown.atualidade)
      }
    };
  }
  function rankTop10(rawResults, candidatesByUrl = /* @__PURE__ */ new Map()) {
    const normalized = (rawResults != null ? rawResults : []).map((r) => {
      var _a;
      return normalizeResult(r, (_a = candidatesByUrl.get(urlKey(r == null ? void 0 : r.url))) != null ? _a : {});
    }).filter(Boolean);
    const unique = dedupeItems(normalized);
    const valid = unique.filter((r) => r.score >= MIN_SCORE);
    valid.sort((a, b) => b.score - a.score || a.title.localeCompare(b.title, "pt-BR"));
    const top = valid.slice(0, 10);
    top.forEach((r, i) => {
      r.rank = i + 1;
    });
    return { results: top, totalEvaluated: unique.length, belowMinimum: unique.length - valid.length };
  }

  // js/services/search-engine.js
  async function aiExpand(query, filters, signal) {
    const text = await chatCompletion({ signal, json: true, messages: [
      { role: "system", content: 'Voc\xEA estrutura inten\xE7\xF5es de busca. Responda SOMENTE JSON: {"keywords":["..."],"exclusions":["..."],"weights":{"relevance":0.5,"objective":0.25,"source":0.15,"freshness":0.1}}' },
      { role: "user", content: `Objetivo: ${query}
Filtros: ${JSON.stringify(filters)}` }
    ] });
    const data = parseAiJson(text);
    if (!Array.isArray(data.keywords) || !data.keywords.length) throw new SearchError("IA sem keywords.");
    return data;
  }
  async function aiEvaluate(objective, intent, items, signal) {
    const text = await chatCompletion({ signal, json: true, timeoutMs: 6e4, messages: [
      { role: "system", content: 'Voc\xEA avalia resultados de busca para um objetivo. Para CADA item, d\xEA nota 0.0-10.0 ponderando relev\xE2ncia sem\xE2ntica, ader\xEAncia ao objetivo, confiabilidade da fonte e atualidade. Responda SOMENTE JSON: {"results":[{"url":"...","score":8.5,"summary":"...","reason":"por que essa nota","matchedFilters":["..."],"scoreBreakdown":{"relevance":9,"source":8,"freshness":7}}]}' },
      { role: "user", content: `Objetivo: ${objective}
Crit\xE9rios: ${JSON.stringify(intent)}
Itens: ${JSON.stringify(items.map(({ title, url, source, snippet, publishedAt }) => ({ title, url, source, snippet, publishedAt })))}` }
    ] });
    const data = parseAiJson(text);
    if (!Array.isArray(data.results) || !data.results.length) throw new SearchError("IA sem avalia\xE7\xE3o.");
    return data.results;
  }
  var SearchError = class extends Error {
    constructor(message, { retryable = false } = {}) {
      super(message);
      this.retryable = retryable;
    }
  };
  var sleep3 = (ms, signal) => new Promise((res, rej) => {
    const t = setTimeout(res, ms);
    signal == null ? void 0 : signal.addEventListener("abort", () => {
      clearTimeout(t);
      rej(signal.reason);
    }, { once: true });
  });
  async function postJson(endpoint, payload, { signal, timeoutMs = 45e3, retries = 2 } = {}) {
    let last;
    for (let attempt = 0; attempt <= retries; attempt++) {
      const ctrl = new AbortController();
      const onAbort = () => ctrl.abort(signal.reason);
      signal == null ? void 0 : signal.addEventListener("abort", onAbort, { once: true });
      const timer = setTimeout(() => ctrl.abort(new Error("timeout")), timeoutMs);
      try {
        const r = await fetch(endpoint, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
          signal: ctrl.signal
        });
        const data = await r.json().catch(() => ({}));
        if (!r.ok) throw new SearchError(
          data.error || `Servidor respondeu ${r.status}`,
          { retryable: r.status >= 500 || r.status === 429 }
        );
        return data;
      } catch (e) {
        if (signal == null ? void 0 : signal.aborted) throw e;
        last = e instanceof SearchError ? e : new SearchError(
          e.message === "timeout" ? "A varredura demorou demais." : "Sem conex\xE3o com o servidor de busca.",
          { retryable: true }
        );
        if (!last.retryable || attempt === retries) throw last;
        await sleep3(700 * 2 ** attempt + Math.random() * 300, signal);
      } finally {
        clearTimeout(timer);
        signal == null ? void 0 : signal.removeEventListener("abort", onAbort);
      }
    }
    throw last;
  }
  var STOP = new Set("de da do das dos e ou a o as os um uma para pra com sem que em no na nos nas por pelo pela ao aos como onde quando quero encontrar achar buscar sobre tipo arquivo".split(" "));
  function localIntent(query) {
    const keywords = [...new Set(query.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").split(/[^a-z0-9]+/).filter((w) => w.length > 2 && !STOP.has(w)))];
    return {
      keywords: keywords.length ? keywords : [query.trim()],
      exclusions: [],
      weights: { relevance: 0.5, objective: 0.25, source: 0.15, freshness: 0.1 }
    };
  }
  function localEvaluate(objective, intent, items) {
    const terms = intent.keywords;
    return items.map((item) => {
      var _a, _b;
      const hay = `${(_a = item.title) != null ? _a : ""} ${(_b = item.snippet) != null ? _b : ""} ${item.url}`.toLowerCase();
      const hits = terms.filter((t) => hay.includes(t)).length;
      const relevance = terms.length ? hits / terms.length * 10 : 5;
      const excluded = intent.exclusions.some((x) => hay.includes(String(x).toLowerCase()));
      const ageDays = item.publishedAt ? (Date.now() - new Date(item.publishedAt)) / 864e5 : null;
      const freshness = ageDays == null ? 5 : Math.max(0, 10 - ageDays / 90);
      const sourceScore = /\.(gov|edu|org)(\.|$)/.test(item.url) ? 8 : 6;
      const w = intent.weights;
      const score = excluded ? 0 : clampScore(
        relevance * (w.relevance + w.objective) + sourceScore * w.source + freshness * w.freshness
      );
      return {
        url: item.url,
        score,
        summary: item.snippet || "",
        matchedFilters: terms.filter((t) => hay.includes(t)),
        reason: excluded ? "Cont\xE9m crit\xE9rio de exclus\xE3o." : `Casou ${hits}/${terms.length} termos do objetivo (avalia\xE7\xE3o local, sem IA).`,
        scoreBreakdown: { relevance, source: sourceScore, freshness }
      };
    });
  }
  function buildExternalCommand(query, filters = {}) {
    const q = `'${String(query).replaceAll("'", `'\\''`)}'`;
    const limit = Math.min(200, Math.max(10, Number(filters.limit) || 50));
    return [
      `# Buscador Inteligente \u2014 varredura externa`,
      `# Objetivo: ${String(query).replace(/\n/g, " ")}`,
      `QUERY=${q} LIMIT=${limit}`,
      `# Plugue aqui sua ferramenta de varredura (ex.: robin) gerando resultados.json`,
      `# Formato esperado: {"items":[{"title":"...","url":"https://...","snippet":"..."}]}`,
      `echo "Consulta: $QUERY (analisar at\xE9 $LIMIT itens)"`
    ].join("\n");
  }
  async function runSearch({ endpoint, query, filters = {}, signal, onProgress = () => {
  } }) {
    var _a, _b, _c, _d, _e;
    if (!(query == null ? void 0 : query.trim())) throw new SearchError("Descreva o que voc\xEA quer encontrar.");
    const limit = Math.min(200, Math.max(10, Number(filters.limit) || 50));
    onProgress("intent", "Interpretando seu objetivo\u2026");
    let intent, intentByAi = false;
    if (aiConfigured()) {
      try {
        const data = await aiExpand(query, filters, signal);
        intent = {
          keywords: data.keywords,
          exclusions: (_a = data.exclusions) != null ? _a : [],
          weights: { ...localIntent(query).weights, ...(_b = data.weights) != null ? _b : {} }
        };
        intentByAi = true;
      } catch (e) {
        if (signal == null ? void 0 : signal.aborted) throw e;
      }
    }
    if (!intent && endpoint) {
      try {
        const data = await postJson(endpoint, { action: "expand", query, filters }, { signal });
        if (Array.isArray(data.keywords) && data.keywords.length) {
          intent = {
            keywords: data.keywords,
            exclusions: (_c = data.exclusions) != null ? _c : [],
            weights: { ...localIntent(query).weights, ...(_d = data.weights) != null ? _d : {} }
          };
          intentByAi = true;
        }
      } catch (e) {
        if (signal == null ? void 0 : signal.aborted) throw e;
      }
    }
    intent != null ? intent : intent = localIntent(query);
    onProgress("collect", `Varrendo fontes (${intent.keywords.join(", ")})\u2026`);
    if (!endpoint) throw new SearchError(
      "Configure o endpoint de busca nas op\xE7\xF5es da aba \u2014 ou use o modo comando externo."
    );
    const collected = await postJson(
      endpoint,
      { action: "collect", keywords: intent.keywords, exclusions: intent.exclusions, filters, limit },
      { signal }
    );
    const candidates = dedupeItems((_e = collected.items) != null ? _e : []).slice(0, limit);
    if (!candidates.length) return {
      results: [],
      intent,
      intentByAi,
      evaluatedByAi: false,
      totalEvaluated: 0,
      belowMinimum: 0,
      empty: true
    };
    onProgress("evaluate", `Avaliando ${candidates.length} itens e montando o Top 10\u2026`);
    let evaluated, evaluatedByAi = false;
    if (aiConfigured()) {
      try {
        evaluated = await aiEvaluate(query, intent, candidates, signal);
        evaluatedByAi = true;
      } catch (e) {
        if (signal == null ? void 0 : signal.aborted) throw e;
      }
    }
    if (!evaluated) try {
      const data = await postJson(
        endpoint,
        { action: "evaluate", objective: query, criteria: intent, filters, items: candidates },
        { signal }
      );
      if (Array.isArray(data.results) && data.results.length) {
        evaluated = data.results;
        evaluatedByAi = true;
      }
    } catch (e) {
      if (signal == null ? void 0 : signal.aborted) throw e;
    }
    evaluated != null ? evaluated : evaluated = localEvaluate(query, intent, candidates);
    const byUrl = new Map(candidates.map((c) => [urlKey(c.url), c]));
    const ranked = rankTop10(evaluated, byUrl);
    onProgress("done", "Pronto.");
    return { ...ranked, intent, intentByAi, evaluatedByAi, empty: ranked.results.length === 0 };
  }
  async function rankImported({ endpoint, query, jsonText, signal }) {
    var _a;
    let parsed;
    try {
      parsed = JSON.parse(jsonText);
    } catch {
      throw new SearchError("JSON inv\xE1lido.");
    }
    const items = dedupeItems(Array.isArray(parsed) ? parsed : (_a = parsed.items) != null ? _a : []);
    if (!items.length) throw new SearchError("Nenhum item v\xE1lido (com URL) no JSON.");
    const intent = localIntent(query || "resultados importados");
    let evaluated, evaluatedByAi = false;
    if (aiConfigured()) {
      try {
        evaluated = await aiEvaluate(query, intent, items, signal);
        evaluatedByAi = true;
      } catch (e) {
        if (signal == null ? void 0 : signal.aborted) throw e;
      }
    }
    if (!evaluated && endpoint) {
      try {
        const data = await postJson(
          endpoint,
          { action: "evaluate", objective: query, criteria: intent, items },
          { signal }
        );
        if (Array.isArray(data.results) && data.results.length) {
          evaluated = data.results;
          evaluatedByAi = true;
        }
      } catch (e) {
        if (signal == null ? void 0 : signal.aborted) throw e;
      }
    }
    evaluated != null ? evaluated : evaluated = localEvaluate(query, intent, items);
    return {
      ...rankTop10(evaluated, new Map(items.map((c) => [urlKey(c.url), c]))),
      intent,
      evaluatedByAi
    };
  }

  // js/tabs/scanner/history.js
  var MAX_HISTORY = 20;
  var scannerHistory = {
    list: () => store.get("scanner.history", []),
    add(entry) {
      const list = [entry, ...scannerHistory.list().filter((h) => h.id !== entry.id)].slice(0, MAX_HISTORY);
      store.set("scanner.history", list);
      return list;
    },
    remove(id) {
      store.set("scanner.history", scannerHistory.list().filter((h) => h.id !== id));
    },
    clear() {
      store.set("scanner.history", []);
    }
  };
  var scannerFavorites = {
    list: () => store.get("scanner.favorites", []),
    has: (url) => scannerFavorites.list().some((f) => f.url === url),
    toggle(item) {
      const list = scannerFavorites.list();
      const next = scannerFavorites.has(item.url) ? list.filter((f) => f.url !== item.url) : [{ ...item, savedAt: Date.now() }, ...list];
      store.set("scanner.favorites", next);
      return scannerFavorites.has(item.url);
    }
  };

  // js/tabs/scanner/view.js
  var esc2 = (s) => String(s != null ? s : "").replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]
  );
  var STEPS = [["intent", "Inten\xE7\xE3o"], ["collect", "Varredura"], ["evaluate", "Avalia\xE7\xE3o"], ["done", "Top 10"]];
  var scoreClass = (s) => s >= 8 ? "high" : s >= 6 ? "mid" : "low";
  function renderScannerView(root, state2, handlers) {
    root.innerHTML = `
  <section class="fade-up">
    <div class="card">
      <h3 style="margin:4px 0">\u{1F50D} Buscador Inteligente</h3>
      <p class="muted">Descreva em linguagem natural o que quer encontrar.
      A IA interpreta, varre, avalia e devolve o Top 10 com nota de 0 a 10.</p>
      <label>O que voc\xEA procura?</label>
      <textarea data-f="query" rows="2" placeholder="Ex.: apostilas de psicologia comportamental em PDF, recentes e confi\xE1veis">${esc2(state2.query)}</textarea>
      <div class="row">
        <div><label>Escopo / dom\xEDnio</label>
          <input data-f="scope" placeholder="Ex.: .edu, github.com" value="${esc2(state2.filters.scope)}"></div>
        <div><label>Tipo de conte\xFAdo</label>
          <select data-f="type">
            ${["Qualquer", "PDF", "Artigo", "V\xEDdeo", "Reposit\xF3rio", "Arquivo", "Site"].map((t) => `<option${t === state2.filters.type ? " selected" : ""}>${t}</option>`).join("")}
          </select></div>
      </div>
      <div class="row">
        <div><label>Per\xEDodo</label>
          <select data-f="period">
            ${["Qualquer \xE9poca", "\xDAltimo m\xEAs", "\xDAltimo ano", "\xDAltimos 5 anos"].map((t) => `<option${t === state2.filters.period ? " selected" : ""}>${t}</option>`).join("")}
          </select></div>
        <div><label>M\xE1x. analisados</label>
          <input data-f="limit" type="number" min="10" max="200" value="${state2.filters.limit}"></div>
      </div>
      <label>Endpoint de busca (proxy, sem chave no app)</label>
      <input data-f="endpoint" inputmode="url" autocapitalize="none" autocorrect="off"
        placeholder="https://seu-proxy.exemplo.com/busca" value="${esc2(state2.endpoint)}">
      <div class="row" style="margin-top:14px">
        <button class="btn" data-a="search">Buscar</button>
        <button class="btn ghost" data-a="cancel" disabled>Cancelar</button>
      </div>
      <div class="row" style="margin-top:8px">
        <button class="btn ghost" data-a="command">Comando externo</button>
        <button class="btn ghost" data-a="import">Importar JSON</button>
      </div>
      <div data-r="extra"></div>
      <div class="scan-steps hidden" data-r="steps">
        ${STEPS.map(([id, label]) => `<span class="scan-step" data-step="${id}">${label}</span>`).join("")}
      </div>
      <p class="muted" data-r="status"></p>
    </div>
    <div class="card">
      <h3 style="margin:4px 0">\u{1F4F1} Servidor do Buscador no Termux
        <span data-r="conn" class="scan-tag">verificando\u2026</span></h3>
      <p class="muted">A varredura roda neste servidor Python (s\xF3 biblioteca padr\xE3o,
      sem instalar nada). Cola o bloco abaixo no Termux e deixa ele rodando \u2014
      o app reconecta sozinho se o ping cair.</p>
      <div class="cmd-output" data-r="termux-code"></div>
      <div class="row">
        <button class="btn" data-a="copy-termux">Copiar c\xF3digo</button>
        <button class="btn ghost" data-a="ping">Testar conex\xE3o</button>
      </div>
    </div>
    <div data-r="results"></div>
    <div class="card" data-r="history-card">
      <h3 style="margin:4px 0">\u{1F558} Hist\xF3rico</h3><div data-r="history"></div>
    </div>
    <div class="card" data-r="fav-card">
      <h3 style="margin:4px 0">\u2B50 Favoritos</h3><div data-r="favorites"></div>
    </div>
  </section>`;
    const q = (s) => root.querySelector(s);
    const cleanups = [];
    const on = (el, ev, fn) => {
      el.addEventListener(ev, fn);
      cleanups.push(() => el.removeEventListener(ev, fn));
    };
    for (const f of ["query", "scope", "type", "period", "limit", "endpoint"])
      on(q(`[data-f="${f}"]`), "change", (e) => handlers.onField(f, e.target.value.trim()));
    on(q('[data-a="search"]'), "click", () => handlers.onSearch());
    on(q('[data-a="cancel"]'), "click", () => handlers.onCancel());
    on(q('[data-a="copy-termux"]'), "click", () => handlers.onCopyTermux());
    on(q('[data-a="ping"]'), "click", () => handlers.onPing());
    on(q('[data-a="command"]'), "click", () => handlers.onCommand());
    on(q('[data-a="import"]'), "click", () => handlers.onImport());
    const bar = (label, v) => `<div class="scan-bar"><span style="flex:0 0 86px">${label}</span>
    <span class="track"><span class="fill" style="width:${v * 10}%"></span></span><b>${v.toFixed(1)}</b></div>`;
    function resultCard(r, isFav) {
      return `<div class="card scan-result fade-up">
      <div class="scan-score ${scoreClass(r.score)}"><b>${r.score.toFixed(1)}</b><small>/ 10</small></div>
      <div style="flex:1;min-width:0">
        <div class="scan-rank">#${r.rank}</div>
        <div class="scan-title">${esc2(r.title)}</div>
        <div class="scan-source">${esc2(r.source)}</div>
        ${r.summary ? `<p style="margin:6px 0">${esc2(r.summary)}</p>` : ""}
        ${r.reason ? `<p class="scan-reason">\u{1F4A1} ${esc2(r.reason)}</p>` : ""}
        ${r.matchedFilters.length ? `<div class="scan-tags">${r.matchedFilters.map((t) => `<span class="scan-tag">${esc2(t)}</span>`).join("")}</div>` : ""}
        ${bar("Relev\xE2ncia", r.scoreBreakdown.relevance)}${bar("Fonte", r.scoreBreakdown.source)}${bar("Atualidade", r.scoreBreakdown.freshness)}
        <div class="scan-actions">
          <button class="btn" data-open="${esc2(r.url)}">Abrir</button>
          <button class="btn ghost" data-copy="${esc2(r.url)}">Copiar link</button>
          <button class="btn ghost" data-fav="${esc2(r.url)}">${isFav ? "\u2B50 Salvo" : "\u2606 Favoritar"}</button>
        </div>
      </div></div>`;
    }
    return {
      setTermuxCode(code) {
        q('[data-r="termux-code"]').textContent = code;
      },
      setConnection(online, label) {
        const el = q('[data-r="conn"]');
        el.textContent = label != null ? label : online ? "\u{1F7E2} conectado" : "\u{1F534} desconectado";
        el.style.color = online ? "var(--ok)" : "var(--err)";
        el.style.borderColor = online ? "var(--ok)" : "var(--err)";
      },
      setProgress(stepId, message) {
        q('[data-r="steps"]').classList.remove("hidden");
        let reached = false;
        for (const el of root.querySelectorAll("[data-step]")) {
          const isCurrent = el.dataset.step === stepId;
          el.classList.toggle("active", isCurrent);
          el.classList.toggle("done", !reached && !isCurrent);
          if (isCurrent) reached = true;
        }
        q('[data-r="status"]').textContent = message != null ? message : "";
      },
      setSearching(searching) {
        q('[data-a="search"]').disabled = searching;
        q('[data-a="cancel"]').disabled = !searching;
      },
      showExtra(html) {
        q('[data-r="extra"]').innerHTML = html;
      },
      extraEl: () => q('[data-r="extra"]'),
      renderResults(outcome, favorites) {
        const el = q('[data-r="results"]');
        if (!outcome) {
          el.innerHTML = "";
          return;
        }
        const favUrls = new Set(favorites.map((f) => f.url));
        let head = "";
        if (outcome.results.length < 10)
          head = `<div class="card">\u26A0\uFE0F S\xF3 <b>${outcome.results.length}</b> resultado(s) atingiram a qualidade m\xEDnima` + (outcome.belowMinimum ? ` (${outcome.belowMinimum} descartado(s) por nota baixa)` : "") + `. N\xE3o inventamos itens para preencher o Top 10.</div>`;
        el.innerHTML = head + outcome.results.map((r) => resultCard(r, favUrls.has(r.url))).join("");
        el.querySelectorAll("[data-open]").forEach((b) => on(b, "click", () => handlers.onOpen(b.dataset.open)));
        el.querySelectorAll("[data-copy]").forEach((b) => on(b, "click", () => handlers.onCopy(b.dataset.copy)));
        el.querySelectorAll("[data-fav]").forEach((b) => on(b, "click", () => handlers.onFavorite(outcome.results.find((r) => r.url === b.dataset.fav))));
      },
      renderHistory(list) {
        q('[data-r="history"]').innerHTML = list.length ? list.map((h) => `
        <div class="scan-hist-item" data-hist="${h.id}">
          <span><b>${esc2(h.query)}</b><br><small class="muted">${new Date(h.at).toLocaleString("pt-BR")} \xB7 ${h.results.length} resultado(s)</small></span>
          <button class="btn ghost" data-del-hist="${h.id}">\u2715</button>
        </div>`).join("") : '<p class="muted">Nenhuma busca ainda.</p>';
        root.querySelectorAll("[data-hist]").forEach((el) => on(el, "click", (e) => {
          if (!e.target.closest("[data-del-hist]")) handlers.onOpenHistory(el.dataset.hist);
        }));
        root.querySelectorAll("[data-del-hist]").forEach((b) => on(b, "click", () => handlers.onDeleteHistory(b.dataset.delHist)));
      },
      renderFavorites(list) {
        q('[data-r="favorites"]').innerHTML = list.length ? list.map((f) => `
        <div class="scan-hist-item"><span><b>${esc2(f.title)}</b><br>
          <small class="muted">${esc2(f.source)} \xB7 nota ${Number(f.score).toFixed(1)}</small></span>
          <button class="btn ghost" data-open="${esc2(f.url)}">Abrir</button></div>`).join("") : '<p class="muted">Nada favoritado ainda.</p>';
        q('[data-r="favorites"]').querySelectorAll("[data-open]").forEach((b) => on(b, "click", () => handlers.onOpen(b.dataset.open)));
      },
      destroy() {
        cleanups.forEach((fn) => fn());
        root.innerHTML = "";
      }
    };
  }

  // js/tabs/scanner/index.js
  var DEFAULT_ENDPOINT = "http://127.0.0.1:8765/search";
  var scannerTab = {
    id: "scanner",
    label: "Buscador",
    icon: "\u{1F50D}",
    mount(root) {
      let abort = null;
      let pingTimer = null, pingDelay = 4e3, destroyed = false;
      const state2 = {
        query: store.get("scanner.query", ""),
        endpoint: store.get("scanner.endpoint", DEFAULT_ENDPOINT),
        filters: store.get(
          "scanner.filters",
          { scope: "", type: "Qualquer", period: "Qualquer \xE9poca", limit: 50 }
        ),
        outcome: null
      };
      let view;
      const toast = (m) => bus.emit(EVENTS.TOAST, m);
      const refreshLists = () => {
        view.renderHistory(scannerHistory.list());
        view.renderFavorites(scannerFavorites.list());
      };
      const showOutcome = (outcome, query) => {
        state2.outcome = outcome;
        view.renderResults(outcome, scannerFavorites.list());
        scannerHistory.add({
          id: String(Date.now()),
          at: Date.now(),
          query,
          filters: state2.filters,
          results: outcome.results
        });
        refreshLists();
      };
      async function search() {
        abort == null ? void 0 : abort.abort();
        abort = new AbortController();
        view.setSearching(true);
        view.showExtra("");
        try {
          const outcome = await runSearch({
            endpoint: state2.endpoint,
            query: state2.query,
            filters: state2.filters,
            signal: abort.signal,
            onProgress: (step, msg) => view.setProgress(step, msg)
          });
          if (outcome.empty) toast("Nenhum resultado com qualidade m\xEDnima foi encontrado.");
          showOutcome(outcome, state2.query);
        } catch (e) {
          if (!abort.signal.aborted) {
            view.setProgress("done", "\u26A0\uFE0F " + e.message);
            toast(e.message);
          }
        } finally {
          if (!abort.signal.aborted) view.setSearching(false);
        }
      }
      view = renderScannerView(root, state2, {
        onField(field, value) {
          if (field === "query" || field === "endpoint") {
            state2[field] = value;
            store.set("scanner." + field, value);
          } else {
            state2.filters[field] = field === "limit" ? Number(value) || 50 : value;
            store.set("scanner.filters", state2.filters);
          }
        },
        async onCopyTermux() {
          toast(await copyText(TERMUX_FULL_COMMAND) ? "C\xF3digo copiado! Cola no Termux." : "N\xE3o consegui copiar.");
        },
        onPing() {
          pingDelay = 4e3;
          ping();
        },
        onSearch: search,
        onCancel() {
          abort == null ? void 0 : abort.abort();
          view.setSearching(false);
          view.setProgress("done", "Busca cancelada.");
        },
        onCommand() {
          const cmd = buildExternalCommand(state2.query || "minha busca", state2.filters);
          view.showExtra(`<div class="cmd-output"></div>
          <button class="btn ghost" data-x="copy-cmd">Copiar comando</button>`);
          view.extraEl().querySelector(".cmd-output").textContent = cmd;
          view.extraEl().querySelector('[data-x="copy-cmd"]').addEventListener("click", async () => toast(await copyText(cmd) ? "Comando copiado! Cola no Termux." : "N\xE3o consegui copiar."));
        },
        onImport() {
          view.showExtra(`<label>Cole o JSON de resultados da varredura externa</label>
          <textarea data-x="json" rows="4" placeholder='{"items":[{"title":"...","url":"https://..."}]}'></textarea>
          <button class="btn" data-x="rank" style="margin-top:8px">Avaliar e montar Top 10</button>`);
          view.extraEl().querySelector('[data-x="rank"]').addEventListener("click", async () => {
            abort == null ? void 0 : abort.abort();
            abort = new AbortController();
            try {
              const outcome = await rankImported({
                endpoint: state2.endpoint,
                query: state2.query,
                jsonText: view.extraEl().querySelector('[data-x="json"]').value,
                signal: abort.signal
              });
              showOutcome(outcome, state2.query || "Importa\xE7\xE3o externa");
            } catch (e) {
              if (!abort.signal.aborted) toast(e.message);
            }
          });
        },
        onOpen(url) {
          window.open(url, "_blank", "noopener");
        },
        async onCopy(url) {
          toast(await copyText(url) ? "Link copiado!" : "N\xE3o consegui copiar.");
        },
        onFavorite(item) {
          if (!item) return;
          const saved = scannerFavorites.toggle(item);
          toast(saved ? "\u2B50 Favoritado!" : "Removido dos favoritos.");
          view.renderResults(state2.outcome, scannerFavorites.list());
          refreshLists();
        },
        onOpenHistory(id) {
          const entry = scannerHistory.list().find((h) => h.id === id);
          if (!entry) return;
          state2.outcome = { results: entry.results, belowMinimum: 0 };
          view.renderResults(state2.outcome, scannerFavorites.list());
          view.setProgress("done", `Hist\xF3rico: "${entry.query}" (sem refazer a varredura)`);
          window.scrollTo(0, 0);
        },
        onDeleteHistory(id) {
          scannerHistory.remove(id);
          refreshLists();
        }
      });
      async function ping() {
        if (destroyed) return;
        const base = state2.endpoint.replace(/\/search\/?$/, "");
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 3500);
        try {
          const r = await fetch(base + "/health", { signal: ctrl.signal, cache: "no-store" });
          const data = await r.json().catch(() => ({}));
          if (!r.ok || !data.ok) throw new Error("health falhou");
          view.setConnection(true);
          pingDelay = 8e3;
        } catch {
          view.setConnection(false, "\u{1F534} servidor fora \u2014 reconectando\u2026");
          pingDelay = Math.min(3e4, pingDelay * 1.6);
        } finally {
          clearTimeout(timer);
          if (!destroyed) pingTimer = setTimeout(ping, pingDelay);
        }
      }
      view.setTermuxCode(TERMUX_FULL_COMMAND);
      refreshLists();
      ping();
      return () => {
        destroyed = true;
        clearTimeout(pingTimer);
        abort == null ? void 0 : abort.abort();
        view.destroy();
      };
    }
  };

  // js/tabs/config/view.js
  var esc3 = (s) => String(s != null ? s : "").replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]
  );
  function renderConfigView(root, state2, handlers) {
    var _a, _b;
    const preset = (_a = PROVIDERS[state2.provider]) != null ? _a : PROVIDERS.custom;
    root.innerHTML = `
  <section class="fade-up">
    <div class="card">
      <h3 style="margin:4px 0">\u2699\uFE0F Intelig\xEAncia Artificial</h3>
      <p class="muted">Escolha um provedor com plano gr\xE1tis, cole sua API Key e o modelo.
      Vale para a IA Persona e para o Buscador. A chave fica <b>s\xF3 neste aparelho</b>,
      nunca vai para o GitHub.</p>
      <label>Provedor</label>
      <select data-f="provider">
        ${Object.entries(PROVIDERS).map(([k, v]) => `<option value="${k}"${k === state2.provider ? " selected" : ""}>${esc3(v.label)}</option>`).join("")}
      </select>
      ${preset.keyUrl ? `<p class="muted" style="margin:6px 0">Sem chave ainda?
        <a href="${preset.keyUrl}" target="_blank" rel="noopener" style="color:var(--accent)">
        Criar chave gr\xE1tis no ${esc3(preset.label.split(" (")[0])} \u2197</a></p>` : ""}
      <label>API Key</label>
      <div class="row">
        <input data-f="apiKey" type="password" autocapitalize="none" autocorrect="off"
          placeholder="Cole sua chave aqui" value="${esc3(state2.apiKey)}" style="flex:3">
        <button class="btn ghost" data-a="toggle-key">Mostrar</button>
      </div>
      <label>Modelo</label>
      <input data-f="model" list="model-list" autocapitalize="none" autocorrect="off"
        placeholder="Ex.: ${esc3((_b = preset.models[0]) != null ? _b : "nome-do-modelo")}" value="${esc3(state2.model)}">
      <datalist id="model-list">
        ${preset.models.map((m) => `<option value="${esc3(m)}">`).join("")}
      </datalist>
      <label>URL base da API</label>
      <input data-f="baseUrl" inputmode="url" autocapitalize="none" autocorrect="off"
        placeholder="${esc3(preset.baseUrl || "https://.../v1")}" value="${esc3(state2.baseUrl)}">
      <div class="row" style="margin-top:14px">
        <button class="btn" data-a="test">Testar conex\xE3o</button>
        <button class="btn ghost" data-a="models">Buscar modelos</button>
      </div>
      <div class="row" style="margin-top:8px">
        <button class="btn ghost" data-a="clear-key">Apagar chave</button>
      </div>
      <p data-r="status" class="muted"></p>
    </div>
    <div class="card">
      <h3 style="margin:4px 0">Como funciona</h3>
      <p class="muted">1. Crie a chave gr\xE1tis no provedor escolhido.<br>
      2. Cole a chave, confira o modelo e toque em <b>Testar conex\xE3o</b>.<br>
      3. Pronto: a IA Persona j\xE1 conversa e o Buscador usa a IA para
      interpretar e avaliar (a coleta de resultados continua pelo endpoint
      de busca ou pelo comando externo).</p>
    </div>
  </section>`;
    const q = (s) => root.querySelector(s);
    const cleanups = [];
    const on = (el, ev, fn) => {
      el.addEventListener(ev, fn);
      cleanups.push(() => el.removeEventListener(ev, fn));
    };
    for (const f of ["provider", "apiKey", "model", "baseUrl"])
      on(q(`[data-f="${f}"]`), "change", (e) => handlers.onField(f, e.target.value.trim()));
    on(q('[data-a="toggle-key"]'), "click", (e) => {
      const input = q('[data-f="apiKey"]');
      input.type = input.type === "password" ? "text" : "password";
      e.target.textContent = input.type === "password" ? "Mostrar" : "Ocultar";
    });
    on(q('[data-a="test"]'), "click", () => handlers.onTest());
    on(q('[data-a="models"]'), "click", () => handlers.onModels());
    on(q('[data-a="clear-key"]'), "click", () => handlers.onClearKey());
    return {
      setStatus(msg, ok) {
        const el = q('[data-r="status"]');
        el.textContent = msg;
        el.style.color = ok === true ? "var(--ok)" : ok === false ? "var(--err)" : "";
      },
      setModelOptions(models) {
        q("#model-list").innerHTML = models.map((m) => `<option value="${esc3(m)}">`).join("");
      },
      destroy() {
        cleanups.forEach((fn) => fn());
        root.innerHTML = "";
      }
    };
  }

  // js/tabs/config/index.js
  var configTab = {
    id: "config",
    label: "Ajustes",
    icon: "\u2699\uFE0F",
    mount(root) {
      const abort = new AbortController();
      let view;
      const render = () => {
        const cfg = getAiConfig();
        view == null ? void 0 : view.destroy();
        view = renderConfigView(
          root,
          { provider: cfg.provider, apiKey: cfg.apiKey, model: cfg.model, baseUrl: cfg.baseUrl },
          handlers
        );
      };
      const handlers = {
        onField(field, value) {
          var _a, _b;
          if (field === "provider") {
            store.set("ai.provider", value);
            const preset = (_a = PROVIDERS[value]) != null ? _a : PROVIDERS.custom;
            store.set("ai.baseUrl", preset.baseUrl);
            store.set("ai.model", (_b = preset.models[0]) != null ? _b : "");
            render();
            return;
          }
          store.set("ai." + field, value);
          bus.emit(EVENTS.TOAST, "Salvo neste aparelho \u2714");
        },
        async onTest() {
          view.setStatus("Testando\u2026");
          try {
            const reply = await chatCompletion({
              signal: abort.signal,
              retries: 0,
              timeoutMs: 2e4,
              messages: [{ role: "user", content: "Responda s\xF3: OK" }]
            });
            view.setStatus(`\u2705 Conectado! O modelo respondeu: "${reply.slice(0, 60)}"`, true);
          } catch (e) {
            if (!abort.signal.aborted) view.setStatus("\u274C " + e.message, false);
          }
        },
        async onModels() {
          view.setStatus("Buscando modelos do provedor\u2026");
          try {
            const models = await listModels({ signal: abort.signal });
            view.setModelOptions(models);
            view.setStatus(`\u2705 ${models.length} modelo(s) encontrados \u2014 toque no campo Modelo para escolher.`, true);
          } catch (e) {
            if (!abort.signal.aborted) view.setStatus("\u274C " + e.message, false);
          }
        },
        onClearKey() {
          store.set("ai.apiKey", "");
          render();
          bus.emit(EVENTS.TOAST, "Chave apagada deste aparelho.");
        }
      };
      render();
      return () => {
        abort.abort();
        view == null ? void 0 : view.destroy();
      };
    }
  };

  // js/main.js
  var TABS = [iaTab, scannerTab, comandosTab, configTab];
  var mountEl = document.getElementById("tab-mount");
  var barEl = document.getElementById("tab-bar");
  var toastEl = document.getElementById("toast");
  var active = null;
  var unmount = null;
  var toastTimer = null;
  document.getElementById("shell-header").innerHTML = '<div class="logo"><img class="logo-icon" src="./assets/icon.svg" alt="">ydra<b>fire</b><small>app modular</small></div>';
  barEl.innerHTML = TABS.map((t) => `<button data-tab="${t.id}"><span class="ico">${t.icon}</span>${t.label}</button>`).join("");
  barEl.addEventListener("click", (e) => {
    var _a;
    const id = (_a = e.target.closest("[data-tab]")) == null ? void 0 : _a.dataset.tab;
    if (id) activate(id, { push: true });
  });
  bus.on(EVENTS.TOAST, (msg) => {
    toastEl.textContent = msg;
    toastEl.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove("show"), 3200);
  });
  function activate(id, { push = false } = {}) {
    var _a;
    const tab = (_a = TABS.find((t) => t.id === id)) != null ? _a : TABS[0];
    if ((active == null ? void 0 : active.id) === tab.id) return;
    unmount == null ? void 0 : unmount();
    active = tab;
    unmount = tab.mount(mountEl);
    for (const b of barEl.children) b.classList.toggle("active", b.dataset.tab === tab.id);
    store.set("shell.activeTab", tab.id);
    if (push) history.pushState({ tab: tab.id }, "", "#" + tab.id);
    bus.emit(EVENTS.TAB_CHANGED, { id: tab.id });
    window.scrollTo(0, 0);
  }
  window.addEventListener("popstate", (e) => {
    var _a, _b;
    return activate((_b = (_a = e.state) == null ? void 0 : _a.tab) != null ? _b : TABS[0].id);
  });
  var initial = location.hash.slice(1) || store.get("shell.activeTab", TABS[0].id);
  history.replaceState({ tab: initial }, "", "#" + initial);
  activate(initial);
})();
