/**
 * Ecotoxicology Aid — Main Application Controller
 * Coordinates localStorage experiments, portable .json save files,
 * split-pane forms & lists, live Plotly charts, and tables.
 */
(function (global) {
  "use strict";

  const Ecotox = global.Ecotox;
  const M = Ecotox.Math;
  const S = Ecotox.Storage;
  const C = Ecotox.Charts;
  const MP = Ecotox.Matplotlib;
  const D = Ecotox.Docs;

  // ---------- Application State ----------
  const state = {
    workspace: null,
    activeTab: "od",
    odTableTab: "summary",
    ccTableTab: "summary",
    ccInputMode: "chamber",
    odSelectedWavelength: null,
    odControlConc: null,
    ccControlConc: null,
    lemnaControlConc: null,
    daphniaControlConc: null,
    daphniaTimepoint: "48h",
    vibrioControlConc: null,
    vibrioContactMin: null,
    docsTopic: "all",
    docsSearch: "",
    dilChartOpen: false,
    lastOdAnalysis: null,
    lastCcAnalysis: null,
    lastLemnaAnalysis: null,
    lastDaphniaAnalysis: null,
    lastVibrioAnalysis: null,
    views: {
      od: { selectedConcs: new Set(), filterMode: "highlight", showErrorBars: true, showFitLines: false, logX: false, icTarget: 50, style: { ...C.DEFAULT_CHART_STYLE } },
      cc: { selectedConcs: new Set(), filterMode: "highlight", showErrorBars: true, showFitLines: false, logX: false, icTarget: 50, style: { ...C.DEFAULT_CHART_STYLE } },
      lemna: { selectedConcs: new Set(), filterMode: "highlight", showErrorBars: true, showFitLines: false, logX: false, icTarget: 50, style: { ...C.DEFAULT_CHART_STYLE } },
      daphnia: { selectedConcs: new Set(), filterMode: "highlight", useAbbott: true, logX: false, targetPct: 50, style: { ...C.DEFAULT_CHART_STYLE } },
      vibrio: { selectedConcs: new Set(), filterMode: "highlight", showErrorBars: true, logX: false, targetPct: 50, datasetMode: "auto", style: { ...C.DEFAULT_CHART_STYLE } },
      dilutions: { style: { ...C.DEFAULT_CHART_STYLE } },
    },
    variableStyles: {},
    perChartStyles: {},
    studio: {
      chartId: null,
      tabKey: null,
      previewTab: "preview",
      draftStyle: { ...C.DEFAULT_CHART_STYLE },
      mplOpts: MP ? { ...MP.DEFAULT_MPL_OPTIONS } : {},
    },
  };

  function resetViewSelections() {
    state.views.od.selectedConcs.clear();
    state.views.cc.selectedConcs.clear();
    state.views.lemna.selectedConcs.clear();
    state.views.daphnia.selectedConcs.clear();
    state.views.vibrio.selectedConcs.clear();
  }

  function renderConcChips(containerId, concs, controlConc, unit, view) {
    const el = $(containerId);
    if (!el) return;
    if (!concs || concs.length === 0) {
      el.innerHTML = `<span class="form-hint">No concentrations yet</span>`;
      return;
    }
    // Prune any selected concentrations no longer present
    for (const c of Array.from(view.selectedConcs)) {
      if (!concs.includes(c)) view.selectedConcs.delete(c);
    }
    const hasSel = view.selectedConcs.size > 0;
    const chipsHtml = concs
      .map((c) => {
        const color = C.getConcColor(c, concs, view.style?.palette, view.style?.seriesColors, state.variableStyles);
        const isSel = view.selectedConcs.has(c);
        const isCtrl = Number(c) === Number(controlConc);
        const cls = [
          "conc-chip",
          isSel ? "active" : hasSel ? "dimmed" : "",
          isCtrl ? "is-ctrl" : "",
        ]
          .filter(Boolean)
          .join(" ");
        return `<button type="button" class="${cls}" style="--chip-color:${color}" data-chip-conc="${c}" title="Click to ${view.filterMode === "isolate" ? "isolate" : "highlight"} ${c} ${escapeHtml(unit)} across all graphs">
          <span class="conc-chip-dot" style="background:${color}"></span>
          <span>${c}${isCtrl ? ' <span class="ctrl-star" title="Control">★</span>' : ""}</span>
        </button>`;
      })
      .join("");
    const resetBtn = hasSel
      ? `<button type="button" class="conc-chip conc-chip-reset" data-chip-reset="1" title="Show all concentrations normally">Reset</button>`
      : "";
    el.innerHTML = chipsHtml + resetBtn;
  }

  function toggleConcSelection(tabKey, concVal, renderFn) {
    const view = state.views[tabKey];
    const num = Number(concVal);
    if (!Number.isFinite(num)) return;
    if (view.selectedConcs.has(num)) view.selectedConcs.delete(num);
    else view.selectedConcs.add(num);
    renderFn();
  }

  // ---------- Helpers ----------
  function $(id) {
    return document.getElementById(id);
  }

  function escapeHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function renderEntryToggleHtml(type, id, ignored) {
    const checked = ignored ? "" : "checked";
    const label = ignored
      ? "Ignored — toggle on to include in calculations and graphs"
      : "Included — toggle off to ignore in calculations and graphs";
    return `<label class="entry-toggle" title="${label}">
      <input type="checkbox" ${checked} data-ignore-type="${type}" data-ignore-id="${escapeHtml(id)}" aria-label="${label}" />
      <span class="entry-toggle-track"></span>
    </label>`;
  }

  function formatEntryBadge(arr) {
    const list = Array.isArray(arr) ? arr : [];
    const active = list.filter((e) => !e.ignored).length;
    return active < list.length ? `${active}/${list.length}` : String(list.length);
  }

  function preserveIgnored(arr, editId, entry) {
    if (!editId || !Array.isArray(arr)) return entry;
    const existing = arr.find((e) => e.id === editId);
    if (existing && existing.ignored) entry.ignored = true;
    return entry;
  }

  function todayIso() {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
  }

  function nowTimeHm() {
    const d = new Date();
    return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  }

  function getActiveExp() {
    if (!state.workspace || !Array.isArray(state.workspace.experiments) || state.workspace.experiments.length === 0) {
      return null;
    }
    const { experiments, activeExperimentId } = state.workspace;
    return experiments.find((e) => e.id === activeExperimentId) || experiments[0];
  }

  function syncChartSettingsFromExp(exp) {
    const cs = exp && exp.chartSettings ? exp.chartSettings : {};
    state.variableStyles =
      cs.variableStyles && typeof cs.variableStyles === "object"
        ? JSON.parse(JSON.stringify(cs.variableStyles))
        : {};
    state.perChartStyles =
      cs.perChartStyles && typeof cs.perChartStyles === "object"
        ? JSON.parse(JSON.stringify(cs.perChartStyles))
        : {};
  }

  function saveChartSettingsToExp() {
    const exp = getActiveExp();
    if (!exp) return;
    exp.chartSettings = {
      variableStyles: JSON.parse(JSON.stringify(state.variableStyles || {})),
      perChartStyles: JSON.parse(JSON.stringify(state.perChartStyles || {})),
    };
  }

  const fileBindings = new Map();
  const autoSaveTimers = new Map();
  const autoSaveQueues = new Map();

  function renderAutoSaveStatus() {
    const btn = $("btn-autosave-status");
    const lbl = $("autosave-label");
    if (!btn || !lbl) return;
    const exp = getActiveExp();
    if (!exp) {
      btn.hidden = true;
      return;
    }

    btn.hidden = false;
    btn.classList.remove("is-active", "is-saving", "is-prompt", "is-paused", "is-error");

    const b = fileBindings.get(exp.id);
    if (b && b.handle) {
      const name = b.fileName || b.handle.name || "save.json";
      if (b.status === "saving") {
        btn.classList.add("is-saving");
        lbl.textContent = `Saving ${name}...`;
        btn.title = `Writing changes to ${name}...`;
      } else if (b.status === "error") {
        btn.classList.add("is-error");
        lbl.textContent = `Save Failed (${name})`;
        btn.title = `${b.lastError || "Disk write failed"}. Click to retry saving to ${name}.`;
      } else if (!b.autoSave) {
        btn.classList.add("is-paused");
        lbl.textContent = `Auto-Save Off (${name})`;
        btn.title = `Auto-save is paused for ${name}. Click to turn ON and save now.`;
      } else if (b.perm !== "granted") {
        btn.classList.add("is-prompt");
        lbl.textContent = `Resume Auto-Save (${name})`;
        btn.title = `Click to grant write permission and resume auto-saving to ${name}.`;
      } else {
        btn.classList.add("is-active");
        lbl.textContent = b.lastSavedAt ? `Auto-Saved · ${name}` : `Auto-Save: ${name}`;
        btn.title = `Auto-saving all edits directly to ${name}${b.lastSavedAt ? ` (last saved at ${b.lastSavedAt})` : ""}. Click to pause.`;
      }
      return;
    }

    if (S.supportsFileHandles()) {
      lbl.textContent = "Auto-Save: Link .json";
      btn.title = "Link or create a .json file on disk to auto-save changes automatically";
    } else {
      lbl.textContent = "Local Auto-Save";
      btn.title = "Changes auto-save in browser storage. Open via localhost/HTTPS in Chrome/Edge to auto-save directly to disk .json files.";
    }
  }

  async function hydrateFileBinding(expId) {
    if (!expId) {
      renderAutoSaveStatus();
      return;
    }
    if (fileBindings.has(expId)) {
      const existing = fileBindings.get(expId);
      if (existing.handle) {
        existing.perm = await S.queryHandlePermission(existing.handle, "readwrite");
      }
      renderAutoSaveStatus();
      return;
    }
    const rec = await S.loadFileHandleRecord(expId);
    if (rec && rec.handle) {
      const perm = await S.queryHandlePermission(rec.handle, "readwrite");
      fileBindings.set(expId, {
        expId,
        handle: rec.handle,
        fileName: rec.fileName || rec.handle.name || "save.json",
        formatType: rec.formatType === "workspace" ? "workspace" : "experiment",
        autoSave: rec.autoSave !== false,
        perm,
        status: "idle",
        lastSavedAt: null,
        lastError: "",
      });
    }
    renderAutoSaveStatus();
  }

  async function writeBindingNow(expId) {
    const exp = state.workspace?.experiments?.find((e) => e.id === expId);
    const b = fileBindings.get(expId);
    if (!exp || !b || !b.handle || !b.autoSave) return false;

    const prevQueue = autoSaveQueues.get(expId) || Promise.resolve();
    const job = prevQueue
      .catch(() => {})
      .then(async () => {
        b.perm = await S.queryHandlePermission(b.handle, "readwrite");
        if (b.perm !== "granted") {
          renderAutoSaveStatus();
          return false;
        }
        const payload =
          b.formatType === "workspace"
            ? JSON.stringify(state.workspace, null, 2)
            : S.serializeExperimentSave(exp);
        b.status = "saving";
        renderAutoSaveStatus();
        try {
          await S.writeContentToHandle(b.handle, payload);
          b.status = "saved";
          b.lastError = "";
          b.lastSavedAt = nowTimeHm();
          renderAutoSaveStatus();
          return true;
        } catch (err) {
          b.status = "error";
          b.lastError = err?.message || "Write failed";
          renderAutoSaveStatus();
          return false;
        }
      });
    autoSaveQueues.set(expId, job);
    return job;
  }

  function scheduleAutoSaveToFile(expId) {
    if (!expId) return;
    const b = fileBindings.get(expId);
    if (!b || !b.handle || !b.autoSave) return;
    const existingTimer = autoSaveTimers.get(expId);
    if (existingTimer) clearTimeout(existingTimer);
    const timer = setTimeout(() => {
      autoSaveTimers.delete(expId);
      writeBindingNow(expId);
    }, 420);
    autoSaveTimers.set(expId, timer);
  }

  function flushAutoSave(expId) {
    if (!expId) return;
    const t = autoSaveTimers.get(expId);
    if (t) {
      clearTimeout(t);
      autoSaveTimers.delete(expId);
      writeBindingNow(expId);
    }
  }

  async function linkSaveFileForExp(exp) {
    if (!exp) return false;
    if (!S.supportsFileHandles()) {
      toast("Direct file auto-save needs Chrome/Edge on localhost or HTTPS. Saving download instead.");
      return false;
    }
    try {
      const handle = await global.showSaveFilePicker({
        suggestedName: `${slugify(exp.name)}.json`,
        types: [
          {
            description: "Ecotoxicology Aid Save (.json)",
            accept: { "application/json": [".json"] },
          },
        ],
      });
      if (!handle) return false;
      let perm = await S.queryHandlePermission(handle, "readwrite");
      if (perm !== "granted") perm = await S.requestHandlePermission(handle, "readwrite");
      const binding = {
        expId: exp.id,
        handle,
        fileName: handle.name || `${slugify(exp.name)}.json`,
        formatType: "experiment",
        autoSave: true,
        perm,
        status: "idle",
        lastSavedAt: null,
        lastError: "",
      };
      fileBindings.set(exp.id, binding);
      await S.saveFileHandleRecord(exp.id, binding);
      const ok = await writeBindingNow(exp.id);
      renderAutoSaveStatus();
      if (ok) toast(`Auto-save linked → "${binding.fileName}"`);
      return ok;
    } catch (err) {
      if (err && err.name === "AbortError") return "aborted";
      return false;
    }
  }

  function persist() {
    const exp = getActiveExp();
    if (exp) {
      saveChartSettingsToExp();
      exp.updatedAt = new Date().toISOString();
      state.workspace.activeExperimentId = exp.id;
    } else {
      state.workspace.activeExperimentId = null;
    }
    state.workspace.activeTab = state.activeTab;
    S.saveWorkspace(state.workspace);
    if (exp) {
      scheduleAutoSaveToFile(exp.id);
    }
  }

  function toast(message, undoFn = null) {
    const stack = $("toast-stack");
    const el = document.createElement("div");
    el.className = "toast";
    const msgSpan = document.createElement("span");
    msgSpan.textContent = message;
    el.appendChild(msgSpan);

    let dismissed = false;
    function dismiss() {
      if (dismissed) return;
      dismissed = true;
      el.style.opacity = "0";
      el.style.transition = "opacity 0.2s";
      setTimeout(() => el.remove(), 220);
    }

    if (typeof undoFn === "function") {
      const undoBtn = document.createElement("button");
      undoBtn.type = "button";
      undoBtn.className = "toast-undo-btn";
      undoBtn.textContent = "Undo";
      undoBtn.addEventListener("click", () => {
        undoFn();
        dismiss();
      });
      el.appendChild(undoBtn);
    }

    stack.appendChild(el);
    setTimeout(dismiss, typeof undoFn === "function" ? 6000 : 2600);
  }

  const armTimers = new WeakMap();

  function disarmButton(btn) {
    if (!btn) return;
    const t = armTimers.get(btn);
    if (t) {
      clearTimeout(t);
      armTimers.delete(btn);
    }
    if (btn.dataset.origLabel) {
      btn.textContent = btn.dataset.origLabel;
      delete btn.dataset.origLabel;
    }
    btn.classList.remove("armed");
    delete btn.dataset.armed;
  }

  function handleArmedClick(btn, confirmLabel, onConfirm) {
    if (!btn || btn.disabled) return;
    if (btn.dataset.armed === "1") {
      disarmButton(btn);
      onConfirm();
      return;
    }
    btn.dataset.origLabel = btn.textContent;
    btn.dataset.armed = "1";
    btn.classList.add("armed");
    btn.textContent = confirmLabel || "Confirm?";
    const timer = setTimeout(() => disarmButton(btn), 4000);
    armTimers.set(btn, timer);
  }

  function formatInhClass(val) {
    if (val === null || val === undefined || !Number.isFinite(val)) return "";
    if (val >= 50) return "num-high-inh";
    if (val < 0) return "num-neg-inh";
    return "";
  }

  function formatIc50Card(ic50, unit, targetPct = 50) {
    const t = ic50?.targetPct ?? targetPct ?? 50;
    if (!ic50) return { main: "—", sub: `${t}% inhibition threshold` };
    if (ic50.status === "interpolated" && Number.isFinite(ic50.value)) {
      return {
        main: `${ic50.value.toFixed(3)} ${unit}`,
        sub: `Bracket: ${ic50.bracket[0]} – ${ic50.bracket[1]} ${unit}`,
      };
    }
    if (ic50.status === "below_50") {
      return {
        main: "> max",
        sub: `Max inh. ${ic50.maxInhibition.toFixed(1)}% (< ${t}%)`,
      };
    }
    return { main: "N/A", sub: "Non-monotonic curve" };
  }

  function slugify(str) {
    return (
      String(str || "export")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "_")
        .replace(/^_+|_+$/g, "") || "export"
    );
  }

  // ---------- Theme Handling ----------
  function applyTheme(theme) {
    document.documentElement.setAttribute("data-theme", theme);
    $("btn-theme-toggle").textContent = theme === "dark" ? "☾" : "☀";
    S.saveTheme(theme);
  }

  // ---------- Workspace Visibility & Header ----------
  function renderExperimentHeader() {
    const exp = getActiveExp();
    const sel = $("experiment-select");
    const hasExp = Boolean(exp);

    $("btn-edit-exp").disabled = !hasExp;
    $("btn-save-exp").disabled = !hasExp;
    $("btn-export-html").disabled = !hasExp;
    $("btn-export-json").disabled = state.workspace.experiments.length === 0;
    sel.disabled = !hasExp;

    $("empty-workspace-screen").hidden = hasExp;
    $("main-tabbar").hidden = !hasExp;

    renderAutoSaveStatus();

    if (!hasExp) {
      sel.innerHTML = `<option value="">— No experiment open —</option>`;
      $("exp-meta-pills").innerHTML = "";
      $("badge-od").textContent = "0";
      $("badge-cellcount").textContent = "0";
      $("badge-lemna").textContent = "0";
      $("badge-daphnia").textContent = "0";
      $("badge-vibrio").textContent = "0";
      $("badge-dilutions").textContent = "0";
      document.querySelectorAll(".tab-panel").forEach((p) => p.classList.remove("active"));
      return;
    }

    sel.innerHTML = state.workspace.experiments
      .map((e) => `<option value="${escapeHtml(e.id)}" ${e.id === exp.id ? "selected" : ""}>${escapeHtml(e.name)}</option>`)
      .join("");

    // Ensure active tab panel is visible
    document.querySelectorAll(".tab-btn").forEach((btn) => {
      const isAct = btn.dataset.tab === state.activeTab;
      btn.classList.toggle("active", isAct);
      btn.setAttribute("aria-selected", String(isAct));
    });
    document.querySelectorAll(".tab-panel").forEach((panel) => {
      panel.classList.toggle("active", panel.id === `panel-${state.activeTab}`);
    });

    // Update unit labels across forms
    const unit = exp.meta.concUnit || "mg/L";
    document.querySelectorAll(".unit-label").forEach((el) => {
      el.textContent = unit;
    });

    // Update metadata pills
    const pills = [];
    if (exp.meta.pollutant) pills.push(`<span class="meta-pill">Substance: <strong>${escapeHtml(exp.meta.pollutant)}</strong></span>`);
    if (exp.meta.organism) pills.push(`<span class="meta-pill">Organism: <strong>${escapeHtml(exp.meta.organism)}</strong></span>`);
    pills.push(`<span class="meta-pill">Unit: <strong>${escapeHtml(unit)}</strong></span>`);
    $("exp-meta-pills").innerHTML = pills.join("");

    // Update tab count badges
    $("badge-od").textContent = formatEntryBadge(exp.odEntries);
    $("badge-cellcount").textContent = formatEntryBadge(exp.cellCountEntries);
    $("badge-lemna").textContent = formatEntryBadge(exp.lemnaEntries);
    $("badge-daphnia").textContent = formatEntryBadge(exp.daphniaEntries);
    $("badge-vibrio").textContent = formatEntryBadge(exp.vibrioEntries);
    $("badge-dilutions").textContent = formatEntryBadge(exp.dilutions);
  }

  // ==========================================================================
  // TAB 1: OD MEASUREMENTS
  // ==========================================================================

  function populateOdFiltersAndControls(exp) {
    const wavelengths = Array.from(new Set(exp.odEntries.map((e) => Number(e.wavelength)))).sort((a, b) => a - b);
    const wlSel = $("od-ctrl-wavelength");
    if (wavelengths.length === 0) {
      const defWl = exp.meta.defaultWavelength || 680;
      wlSel.innerHTML = `<option value="${defWl}">${defWl} nm</option>`;
      state.odSelectedWavelength = defWl;
    } else {
      if (!wavelengths.includes(Number(state.odSelectedWavelength))) {
        state.odSelectedWavelength = wavelengths.includes(exp.meta.defaultWavelength)
          ? exp.meta.defaultWavelength
          : wavelengths[0];
      }
      wlSel.innerHTML = wavelengths
        .map((w) => `<option value="${w}" ${w === Number(state.odSelectedWavelength) ? "selected" : ""}>${w} nm</option>`)
        .join("");
    }

    const activeWl = Number(state.odSelectedWavelength);
    const wlEntries = exp.odEntries.filter((e) => !e.ignored && Number(e.wavelength) === activeWl);
    const concs = Array.from(new Set(wlEntries.map((e) => Number(e.concentration)))).sort((a, b) => a - b);

    const ctrlSel = $("od-ctrl-conc");
    const defaultCtrl = Number(exp.meta.controlConc);
    if (concs.length === 0) {
      ctrlSel.innerHTML = `<option value="${defaultCtrl}">${defaultCtrl}</option>`;
      state.odControlConc = defaultCtrl;
    } else {
      if (state.odControlConc === null || !concs.includes(Number(state.odControlConc))) {
        state.odControlConc = concs.includes(defaultCtrl) ? defaultCtrl : concs[0];
      }
      ctrlSel.innerHTML = concs
        .map((c) => `<option value="${c}" ${c === Number(state.odControlConc) ? "selected" : ""}>${c}</option>`)
        .join("");
    }

    const allConcs = Array.from(new Set(exp.odEntries.map((e) => Number(e.concentration)))).sort((a, b) => a - b);
    const filterSel = $("od-filter-conc");
    const prevFilter = filterSel.value || "all";
    filterSel.innerHTML =
      `<option value="all">All conc.</option>` +
      allConcs.map((c) => `<option value="${c}">${c} ${escapeHtml(exp.meta.concUnit)}</option>`).join("");
    if ([...filterSel.options].some((o) => o.value === prevFilter)) {
      filterSel.value = prevFilter;
    }
  }

  function renderOdEntriesList(exp) {
    if (!exp) return;
    const search = ($("od-filter-search").value || "").trim().toLowerCase();
    const concFilter = $("od-filter-conc").value;
    const editId = $("od-edit-id").value;
    const ctrlConc = Number(state.odControlConc ?? exp.meta.controlConc ?? 0);
    const unit = exp.meta.concUnit || "";

    const filtered = exp.odEntries
      .filter((e) => {
        if (concFilter !== "all" && Number(e.concentration) !== Number(concFilter)) return false;
        if (search) {
          const hay = `${e.date} ${e.time} ${e.concentration} ${e.value} ${e.wavelength} ${e.label || ""}`.toLowerCase();
          if (!hay.includes(search)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        const ta = M.parseTimestampMs(a.date, a.time);
        const tb = M.parseTimestampMs(b.date, b.time);
        return tb - ta || Number(a.concentration) - Number(b.concentration);
      });

    $("od-list-count").textContent = filtered.length;
    const container = $("od-entries-list");
    if (filtered.length === 0) {
      container.innerHTML = `<div class="empty-list">No OD measurements match.<br/>Enter a reading above or use <strong>+ Batch Entry</strong>.</div>`;
      return;
    }

    container.innerHTML = filtered
      .map((e) => {
        const isCtrl = Number(e.concentration) === ctrlConc;
        const isEditing = e.id === editId;
        const isIgnored = Boolean(e.ignored);
        return `
          <div class="entry-item ${isEditing ? "editing" : ""} ${isIgnored ? "ignored" : ""}">
            <div class="entry-main">
              <div class="entry-top">
                <span class="entry-val">${M.formatNum(Number(e.value), 3)}</span>
                <span class="entry-conc-tag ${isCtrl ? "control" : ""}">${e.concentration} ${escapeHtml(unit)}${isCtrl ? " · Ctrl" : ""}</span>
                ${e.label ? `<span class="form-hint">${escapeHtml(e.label)}</span>` : ""}
                ${isIgnored ? `<span class="entry-ignored-tag">Ignored</span>` : ""}
              </div>
              <div class="entry-sub">${escapeHtml(e.date)} ${escapeHtml(e.time)} · ${e.wavelength} nm</div>
            </div>
            <div class="entry-actions">
              ${renderEntryToggleHtml("od", e.id, isIgnored)}
              <button type="button" class="btn btn-xs btn-ghost" data-od-edit="${escapeHtml(e.id)}" title="Edit or remove measurement">Edit</button>
            </div>
          </div>
        `;
      })
      .join("");
  }

  function renderOdTable(analysis, unit) {
    const container = $("od-table-container");
    const tab = state.odTableTab;

    if (!analysis || analysis.averaged.length === 0) {
      container.innerHTML = `<div style="padding: 18px; text-align: center; color: var(--text-muted);">No OD data to tabulate yet.</div>`;
      return;
    }

    if (tab === "summary") {
      const rowsHtml = analysis.summary
        .map(
          (r) => `
          <tr data-conc-row="${r.concentration}" class="${state.views.od.selectedConcs.has(r.concentration) ? "row-highlighted" : ""}" title="Click to highlight in graphs">
            <td>${r.concentration} ${escapeHtml(unit)}${r.isControl ? " ★ Ctrl" : ""}</td>
            <td>${M.formatNum(r.mu, 5)}</td>
            <td>${r.r2 !== null ? M.formatNum(r.r2, 4) : "—"}</td>
            <td>${r.doublingTime !== null ? `${M.formatNum(r.doublingTime, 1)} h` : "—"}</td>
            <td class="${formatInhClass(r.inhibition)}">${r.inhibition !== null ? `${M.formatNum(r.inhibition, 2)}%` : "—"}</td>
            <td>${r.pointsCount}</td>
          </tr>`
        )
        .join("");

      container.innerHTML = `
        <table class="sci-table">
          <thead>
            <tr>
              <th>Concentration</th>
              <th>μ (h⁻¹)</th>
              <th>R² (log fit)</th>
              <th>Doubling Time</th>
              <th>Inhibition (%)</th>
              <th>Timepoints</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>`;
    } else if (tab === "averaged") {
      const rowsHtml = analysis.averaged
        .map(
          (r) => `
          <tr>
            <td>${escapeHtml(r.date)}</td>
            <td>${escapeHtml(r.time)}</td>
            <td>${M.formatNum(r.elapsedHours, 2)}</td>
            <td>${r.concentration} ${escapeHtml(unit)}</td>
            <td>${M.formatNum(r.meanVal, 4)}</td>
            <td>${M.formatNum(r.stdVal, 5)}</td>
            <td>${r.n}</td>
          </tr>`
        )
        .join("");

      container.innerHTML = `
        <table class="sci-table">
          <thead>
            <tr>
              <th>Date</th>
              <th>Time</th>
              <th>Elapsed (h)</th>
              <th>Concentration</th>
              <th>Mean OD</th>
              <th>SD (n-1)</th>
              <th>n</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>`;
    } else {
      const rowsHtml = analysis.kinetics
        .map(
          (r) => `
          <tr>
            <td>${escapeHtml(r.date)} ${escapeHtml(r.time)}</td>
            <td>${M.formatNum(r.elapsedHours, 2)}</td>
            <td>${r.concentration} ${escapeHtml(unit)}</td>
            <td>${M.formatNum(r.meanVal, 4)}</td>
            <td>${M.formatNum(r.stdVal, 5)}</td>
            <td>${r.intervalMu !== null ? M.formatNum(r.intervalMu, 5) : "—"}</td>
            <td class="${formatInhClass(r.intervalInhibition)}">${r.intervalInhibition !== null ? `${M.formatNum(r.intervalInhibition, 2)}%` : "—"}</td>
          </tr>`
        )
        .join("");

      container.innerHTML = `
        <table class="sci-table">
          <thead>
            <tr>
              <th>Timestamp</th>
              <th>Elapsed (h)</th>
              <th>Concentration</th>
              <th>Mean OD</th>
              <th>SD</th>
              <th>Interval μ (h⁻¹)</th>
              <th>Interval Inh. (%)</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>`;
    }
  }

  function renderOdTab() {
    const exp = getActiveExp();
    if (!exp) return;

    populateOdFiltersAndControls(exp);
    renderOdEntriesList(exp);

    const activeWl = Number(state.odSelectedWavelength);
    const controlConc = Number(state.odControlConc ?? exp.meta.controlConc ?? 0);
    const tStart = $("od-t-start").value;
    const tEnd = $("od-t-end").value;
    const unit = exp.meta.concUnit || "";

    const view = state.views.od;
    const wlRecords = exp.odEntries.filter((e) => !e.ignored && Number(e.wavelength) === activeWl);
    const analysis = M.analyzeTimeSeries(wlRecords, {
      controlConc,
      tStartHours: tStart,
      tEndHours: tEnd,
      icTarget: view.icTarget,
    });
    state.lastOdAnalysis = analysis;

    renderConcChips("od-conc-chips", analysis.concentrations, controlConc, unit, view);

    const ctrlRow = analysis.summary.find((r) => r.isControl);
    $("od-kpi-ctrl-mu").textContent = ctrlRow && ctrlRow.mu !== null ? M.formatNum(ctrlRow.mu, 4) : "—";
    $("od-kpi-ctrl-r2").textContent =
      ctrlRow && ctrlRow.r2 !== null ? `R² = ${ctrlRow.r2.toFixed(4)} (${ctrlRow.pointsCount} pts)` : "Need ≥ 2 timepoints";

    const inhRows = analysis.summary.filter((r) => r.inhibition !== null && !r.isControl);
    if (inhRows.length > 0) {
      const maxRow = inhRows.reduce((best, cur) => (cur.inhibition > best.inhibition ? cur : best), inhRows[0]);
      $("od-kpi-max-inh").textContent = `${maxRow.inhibition.toFixed(1)}%`;
      $("od-kpi-max-inh-conc").textContent = `At ${maxRow.concentration} ${unit}`;
    } else {
      $("od-kpi-max-inh").textContent = "—";
      $("od-kpi-max-inh-conc").textContent = "Highest observed";
    }

    $("od-kpi-ic50-label").textContent = `Est. IC${view.icTarget} (Linear)`;
    const ic50Disp = formatIc50Card(analysis.ic50, unit, view.icTarget);
    $("od-kpi-ic50").textContent = ic50Disp.main;
    $("od-kpi-ic50-sub").textContent = ic50Disp.sub;

    $("od-kpi-coverage").textContent = `${wlRecords.length} pts`;
    $("od-kpi-coverage-sub").textContent = `${analysis.timepointsCount} timepoints · ${analysis.concentrations.length} conc.`;

    if (state.activeTab === "od") {
      C.renderTimeSeriesSuite({
        ids: {
          growth: "od-chart-growth",
          semilog: "od-chart-semilog",
          mu: "od-chart-mu",
          dose: "od-chart-dose",
        },
        analysis,
        concUnit: unit,
        yAxisLabel: `OD (${activeWl} nm)`,
        growthTitle: `Growth Curves (OD${activeWl} ± SD)`,
        semiLogYLabel: "ln(OD)",
        filePrefix: `${slugify(exp.name)}_od${activeWl}`,
        singleTimepointBarTitle: `OD${activeWl} Snapshot (Mean ± SD)`,
        viewOptions: {
          highlightedConcs: view.selectedConcs,
          filterMode: view.filterMode,
          controlConc,
          showErrorBars: view.showErrorBars,
          showFitLines: view.showFitLines,
          logX: view.logX,
          icTarget: view.icTarget,
          tStartHours: tStart,
          tEndHours: tEnd,
          style: view.style,
          perChartStyles: state.perChartStyles,
          variableStyles: state.variableStyles,
        },
      });
      refreshChartOverrideBadges();
    }

    renderOdTable(analysis, unit);
  }

  function resetOdForm(keepSticky = true) {
    const exp = getActiveExp();
    $("od-edit-id").value = "";
    $("od-form-title").textContent = "New OD Measurement";
    $("od-submit-btn").textContent = "Add Measurement";
    $("od-cancel-edit").hidden = true;
    $("od-delete-wrap").hidden = true;
    $("od-delete-wrap").open = false;
    disarmButton($("od-delete-btn"));
    $("od-value").value = "";
    $("od-label").value = "";
    if (!keepSticky) {
      $("od-date").value = todayIso();
      $("od-time").value = nowTimeHm();
      $("od-conc").value = "";
      $("od-wavelength").value = exp ? exp.meta.defaultWavelength || 680 : 680;
    }
  }

  // ==========================================================================
  // TAB 2: CELL COUNT
  // ==========================================================================

  function updateCellCountModeUI() {
    const isChamber = state.ccInputMode === "chamber";
    document.querySelectorAll("#cc-mode-toggle button").forEach((b) => {
      b.classList.toggle("active", b.dataset.mode === state.ccInputMode);
    });
    document.querySelectorAll(".cc-chamber-field").forEach((el) => {
      el.hidden = !isChamber;
    });
    document.querySelectorAll(".cc-direct-field").forEach((el) => {
      el.hidden = isChamber;
    });
    updateCellCountPreview();
  }

  function updateCellCountPreview() {
    const previewEl = $("cc-preview-val");
    if (state.ccInputMode === "chamber") {
      const cells = M.parseSumExpression($("cc-cells-expr").value);
      const squares = Number($("cc-squares").value);
      const dil = Number($("cc-dilution").value);
      const cf = Number($("cc-chamber-factor").value);
      const vol = Number($("cc-volume-ul").value);
      const { cellsPerMl } = M.calculateCellCount({
        cellsCounted: cells,
        smallSquares: squares,
        dilutionFactor: dil,
        volumeUl: vol,
        chamberFactor: cf,
      });
      if (Number.isFinite(cellsPerMl)) {
        previewEl.textContent = `${M.formatSci(cellsPerMl, 3)} cells/mL (n=${cells})`;
      } else {
        previewEl.textContent = "— cells/mL";
      }
    } else {
      const direct = Number($("cc-direct-val").value);
      previewEl.textContent = Number.isFinite(direct) && direct >= 0 ? `${M.formatSci(direct, 3)} cells/mL` : "— cells/mL";
    }
  }

  function populateCcControls(exp) {
    const activeCc = exp.cellCountEntries.filter((e) => !e.ignored);
    const concs = Array.from(new Set(activeCc.map((e) => Number(e.concentration)))).sort((a, b) => a - b);
    const allConcs = Array.from(new Set(exp.cellCountEntries.map((e) => Number(e.concentration)))).sort((a, b) => a - b);
    const ctrlSel = $("cc-ctrl-conc");
    const defaultCtrl = Number(exp.meta.controlConc);
    if (concs.length === 0) {
      ctrlSel.innerHTML = `<option value="${defaultCtrl}">${defaultCtrl}</option>`;
      state.ccControlConc = defaultCtrl;
    } else {
      if (state.ccControlConc === null || !concs.includes(Number(state.ccControlConc))) {
        state.ccControlConc = concs.includes(defaultCtrl) ? defaultCtrl : concs[0];
      }
      ctrlSel.innerHTML = concs
        .map((c) => `<option value="${c}" ${c === Number(state.ccControlConc) ? "selected" : ""}>${c}</option>`)
        .join("");
    }

    const filterSel = $("cc-filter-conc");
    const prevFilter = filterSel.value || "all";
    filterSel.innerHTML =
      `<option value="all">All conc.</option>` +
      allConcs.map((c) => `<option value="${c}">${c} ${escapeHtml(exp.meta.concUnit)}</option>`).join("");
    if ([...filterSel.options].some((o) => o.value === prevFilter)) {
      filterSel.value = prevFilter;
    }

    const inocSel = $("inoc-source");
    const prevSource = inocSel.value || "custom";
    const opts = [`<option value="custom">Custom value</option>`];
    if (activeCc.length > 0) {
      const avgAll = M.mean(activeCc.map((e) => Number(e.cellsPerMl)).filter(Number.isFinite));
      opts.push(`<option value="avg_all">Avg of all entries (${M.formatSci(avgAll, 3)})</option>`);
      activeCc.forEach((e) => {
        const label = e.sampleId || `${e.concentration} ${exp.meta.concUnit}`;
        opts.push(`<option value="${escapeHtml(e.id)}">${escapeHtml(label)} · ${escapeHtml(e.date)} (${M.formatSci(e.cellsPerMl, 2)})</option>`);
      });
    }
    inocSel.innerHTML = opts.join("");
    if ([...inocSel.options].some((o) => o.value === prevSource)) {
      inocSel.value = prevSource;
    }
  }

  function renderInoculationResult() {
    const res = M.calculateInoculation($("inoc-c1").value, $("inoc-c2").value, $("inoc-v2").value);
    const out = $("inoc-result");
    if (!res) {
      out.innerHTML = `<span class="form-hint">Enter valid positive stock concentration, target concentration, and final volume.</span>`;
      return;
    }
    if (!res.feasible) {
      out.innerHTML = `<span class="warn">Stock density (C₁) is lower than target (C₂) — cannot dilute up to target!</span>`;
      return;
    }
    out.innerHTML = `
      <span>Stock needed (V₁): <strong>${res.stockVolumeMl.toFixed(3)} mL</strong> (${res.stockVolumeUl.toFixed(1)} µL)</span>
      <span>+ Medium to add: <strong>${res.mediumVolumeMl.toFixed(3)} mL</strong></span>
      <span class="form-hint">Dilution 1 : ${res.dilutionRatio.toFixed(2)}</span>
    `;
  }

  function renderCcEntriesList(exp) {
    if (!exp) return;
    const search = ($("cc-filter-search").value || "").trim().toLowerCase();
    const concFilter = $("cc-filter-conc").value;
    const editId = $("cc-edit-id").value;
    const ctrlConc = Number(state.ccControlConc ?? exp.meta.controlConc ?? 0);
    const unit = exp.meta.concUnit || "";

    const filtered = exp.cellCountEntries
      .filter((e) => {
        if (concFilter !== "all" && Number(e.concentration) !== Number(concFilter)) return false;
        if (search) {
          const hay = `${e.date} ${e.time} ${e.concentration} ${e.sampleId || ""} ${e.cellsCountedExpr || ""}`.toLowerCase();
          if (!hay.includes(search)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        const ta = M.parseTimestampMs(a.date, a.time);
        const tb = M.parseTimestampMs(b.date, b.time);
        return tb - ta || Number(a.concentration) - Number(b.concentration);
      });

    $("cc-list-count").textContent = filtered.length;
    const container = $("cc-entries-list");
    if (filtered.length === 0) {
      container.innerHTML = `<div class="empty-list">No cell count entries yet.<br/>Use Chamber or Direct mode above to log counts.</div>`;
      return;
    }

    container.innerHTML = filtered
      .map((e) => {
        const isCtrl = Number(e.concentration) === ctrlConc;
        const isEditing = e.id === editId;
        const isIgnored = Boolean(e.ignored);
        const detail =
          e.inputMode === "chamber"
            ? `${e.cellsCounted} cells / ${e.smallSquares} sq · DF ${e.dilutionFactor}`
            : `Direct input`;
        return `
          <div class="entry-item ${isEditing ? "editing" : ""} ${isIgnored ? "ignored" : ""}">
            <div class="entry-main">
              <div class="entry-top">
                <span class="entry-val">${M.formatSci(Number(e.cellsPerMl), 3)} /mL</span>
                <span class="entry-conc-tag ${isCtrl ? "control" : ""}">${e.concentration} ${escapeHtml(unit)}${isCtrl ? " · Ctrl" : ""}</span>
                ${e.sampleId ? `<span class="form-hint">${escapeHtml(e.sampleId)}</span>` : ""}
                ${isIgnored ? `<span class="entry-ignored-tag">Ignored</span>` : ""}
              </div>
              <div class="entry-sub">${escapeHtml(e.date)} ${escapeHtml(e.time)} · ${escapeHtml(detail)}</div>
            </div>
            <div class="entry-actions">
              ${renderEntryToggleHtml("cc", e.id, isIgnored)}
              <button type="button" class="btn btn-xs btn-ghost" data-cc-edit="${escapeHtml(e.id)}" title="Edit or remove cell count">Edit</button>
            </div>
          </div>
        `;
      })
      .join("");
  }

  function renderCcTable(analysis, unit) {
    const container = $("cc-table-container");
    const tab = state.ccTableTab;

    if (!analysis || analysis.averaged.length === 0) {
      container.innerHTML = `<div style="padding: 18px; text-align: center; color: var(--text-muted);">No cell count data to tabulate yet.</div>`;
      return;
    }

    if (tab === "summary") {
      const rowsHtml = analysis.summary
        .map(
          (r) => `
          <tr data-conc-row="${r.concentration}" class="${state.views.cc.selectedConcs.has(r.concentration) ? "row-highlighted" : ""}" title="Click to highlight in graphs">
            <td>${r.concentration} ${escapeHtml(unit)}${r.isControl ? " ★ Ctrl" : ""}</td>
            <td>${M.formatNum(r.mu, 5)}</td>
            <td>${r.r2 !== null ? M.formatNum(r.r2, 4) : "—"}</td>
            <td>${r.doublingTime !== null ? `${M.formatNum(r.doublingTime, 1)} h` : "—"}</td>
            <td class="${formatInhClass(r.inhibition)}">${r.inhibition !== null ? `${M.formatNum(r.inhibition, 2)}%` : "—"}</td>
            <td>${r.pointsCount}</td>
          </tr>`
        )
        .join("");

      container.innerHTML = `
        <table class="sci-table">
          <thead>
            <tr>
              <th>Concentration</th>
              <th>μ (h⁻¹)</th>
              <th>R² (log fit)</th>
              <th>Doubling Time</th>
              <th>Inhibition (%)</th>
              <th>Timepoints</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>`;
    } else if (tab === "averaged") {
      const rowsHtml = analysis.averaged
        .map(
          (r) => `
          <tr>
            <td>${escapeHtml(r.date)}</td>
            <td>${escapeHtml(r.time)}</td>
            <td>${M.formatNum(r.elapsedHours, 2)}</td>
            <td>${r.concentration} ${escapeHtml(unit)}</td>
            <td>${M.formatSci(r.meanVal, 3)}</td>
            <td>${M.formatSci(r.stdVal, 2)}</td>
            <td>${r.n}</td>
          </tr>`
        )
        .join("");

      container.innerHTML = `
        <table class="sci-table">
          <thead>
            <tr>
              <th>Date</th>
              <th>Time</th>
              <th>Elapsed (h)</th>
              <th>Concentration</th>
              <th>Mean (cells/mL)</th>
              <th>SD</th>
              <th>n</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>`;
    } else {
      const rowsHtml = analysis.kinetics
        .map(
          (r) => `
          <tr>
            <td>${escapeHtml(r.date)} ${escapeHtml(r.time)}</td>
            <td>${M.formatNum(r.elapsedHours, 2)}</td>
            <td>${r.concentration} ${escapeHtml(unit)}</td>
            <td>${M.formatSci(r.meanVal, 3)}</td>
            <td>${r.intervalMu !== null ? M.formatNum(r.intervalMu, 5) : "—"}</td>
            <td class="${formatInhClass(r.intervalInhibition)}">${r.intervalInhibition !== null ? `${M.formatNum(r.intervalInhibition, 2)}%` : "—"}</td>
          </tr>`
        )
        .join("");

      container.innerHTML = `
        <table class="sci-table">
          <thead>
            <tr>
              <th>Timestamp</th>
              <th>Elapsed (h)</th>
              <th>Concentration</th>
              <th>Mean (cells/mL)</th>
              <th>Interval μ (h⁻¹)</th>
              <th>Interval Inh. (%)</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>`;
    }
  }

  function renderCellCountTab() {
    const exp = getActiveExp();
    if (!exp) return;

    populateCcControls(exp);
    renderCcEntriesList(exp);
    renderInoculationResult();

    const controlConc = Number(state.ccControlConc ?? exp.meta.controlConc ?? 0);
    const tStart = $("cc-t-start").value;
    const tEnd = $("cc-t-end").value;
    const unit = exp.meta.concUnit || "";

    const activeCc = exp.cellCountEntries.filter((e) => !e.ignored);
    const tsRecords = activeCc.map((e) => ({
      date: e.date,
      time: e.time,
      concentration: e.concentration,
      value: e.cellsPerMl,
    }));

    const view = state.views.cc;
    const analysis = M.analyzeTimeSeries(tsRecords, {
      controlConc,
      tStartHours: tStart,
      tEndHours: tEnd,
      icTarget: view.icTarget,
    });
    state.lastCcAnalysis = analysis;

    renderConcChips("cc-conc-chips", analysis.concentrations, controlConc, unit, view);

    const ctrlAvgRows = analysis.averaged.filter((r) => r.concentration === controlConc);
    const latestCtrl = ctrlAvgRows.length > 0 ? ctrlAvgRows[ctrlAvgRows.length - 1] : null;
    $("cc-kpi-latest").textContent = latestCtrl ? M.formatSci(latestCtrl.meanVal, 3) : "—";

    const ctrlSummary = analysis.summary.find((r) => r.isControl);
    $("cc-kpi-ctrl-mu").textContent = ctrlSummary && ctrlSummary.mu !== null ? M.formatNum(ctrlSummary.mu, 4) : "—";
    $("cc-kpi-ctrl-r2").textContent =
      ctrlSummary && ctrlSummary.r2 !== null ? `R² = ${ctrlSummary.r2.toFixed(4)}` : "Requires ≥ 2 timepoints";

    $("cc-kpi-ic50-label").textContent = `Est. IC${view.icTarget} (Linear)`;
    const ic50Disp = formatIc50Card(analysis.ic50, unit, view.icTarget);
    $("cc-kpi-ic50").textContent = ic50Disp.main;
    $("cc-kpi-ic50-sub").textContent = ic50Disp.sub;

    $("cc-kpi-coverage").textContent = `${activeCc.length} counts`;
    $("cc-kpi-coverage-sub").textContent = `${analysis.timepointsCount} timepoints · ${analysis.concentrations.length} conc.`;

    if (state.activeTab === "cellcount") {
      C.renderTimeSeriesSuite({
        ids: {
          growth: "cc-chart-growth",
          semilog: "cc-chart-semilog",
          mu: "cc-chart-mu",
          dose: "cc-chart-dose",
        },
        analysis,
        concUnit: unit,
        yAxisLabel: "Cells / mL",
        growthTitle: "Cell Density Growth Curves (Mean ± SD)",
        semiLogYLabel: "ln(Cells/mL)",
        filePrefix: `${slugify(exp.name)}_cellcount`,
        singleTimepointBarTitle: "Measured Cell Density (cells/mL ± SD)",
        viewOptions: {
          highlightedConcs: view.selectedConcs,
          filterMode: view.filterMode,
          controlConc,
          showErrorBars: view.showErrorBars,
          showFitLines: view.showFitLines,
          logX: view.logX,
          icTarget: view.icTarget,
          tStartHours: tStart,
          tEndHours: tEnd,
          style: view.style,
          perChartStyles: state.perChartStyles,
          variableStyles: state.variableStyles,
        },
      });
      refreshChartOverrideBadges();
    }

    renderCcTable(analysis, unit);
  }

  function resetCcForm(keepSticky = true) {
    $("cc-edit-id").value = "";
    $("cc-form-title").textContent = "New Cell Count";
    $("cc-submit-btn").textContent = "Add Cell Count";
    $("cc-cancel-edit").hidden = true;
    $("cc-delete-wrap").hidden = true;
    $("cc-delete-wrap").open = false;
    disarmButton($("cc-delete-btn"));
    $("cc-cells-expr").value = "";
    $("cc-direct-val").value = "";
    $("cc-sample-id").value = "";
    if (!keepSticky) {
      $("cc-date").value = todayIso();
      $("cc-time").value = nowTimeHm();
      $("cc-conc").value = "0";
      $("cc-squares").value = "64";
      $("cc-dilution").value = "1";
      $("cc-volume-ul").value = "1000";
    }
    updateCellCountPreview();
  }

  // ==========================================================================
  // TAB 3: LEMNA MINOR
  // ==========================================================================

  function renderLemnaTab() {
    const exp = getActiveExp();
    if (!exp) return;

    const unit = exp.meta.concUnit || "";
    const activeLemna = exp.lemnaEntries.filter((e) => !e.ignored);
    const concs = Array.from(new Set(activeLemna.map((e) => Number(e.dilution)))).sort((a, b) => a - b);
    const ctrlSel = $("lemna-ctrl-conc");
    const defaultCtrl = Number(exp.meta.controlConc);

    if (concs.length === 0) {
      ctrlSel.innerHTML = `<option value="${defaultCtrl}">${defaultCtrl}</option>`;
      state.lemnaControlConc = defaultCtrl;
    } else {
      if (state.lemnaControlConc === null || !concs.includes(Number(state.lemnaControlConc))) {
        state.lemnaControlConc = concs.includes(defaultCtrl) ? defaultCtrl : concs[0];
      }
      ctrlSel.innerHTML = concs
        .map((c) => `<option value="${c}" ${c === Number(state.lemnaControlConc) ? "selected" : ""}>${c}</option>`)
        .join("");
    }

    const view = state.views.lemna;
    const controlConc = Number(state.lemnaControlConc ?? defaultCtrl);
    const analysis = M.analyzeLemna(activeLemna, controlConc, view.icTarget);
    state.lastLemnaAnalysis = analysis;

    renderConcChips("lemna-conc-chips", concs, controlConc, unit, view);

    const editId = $("lemna-edit-id").value;
    $("lemna-list-count").textContent = exp.lemnaEntries.length;
    const listEl = $("lemna-entries-list");
    if (exp.lemnaEntries.length === 0) {
      listEl.innerHTML = `<div class="empty-list">No Lemna minor samples yet.<br/>Enter Day 0 and Final frond counts above.</div>`;
    } else {
      const rowById = new Map(analysis.rows.map((r) => [r.id, r]));
      const allSorted = [...exp.lemnaEntries].sort((a, b) => Number(a.dilution) - Number(b.dilution));
      listEl.innerHTML = allSorted
        .map((e) => {
          const r = rowById.get(e.id) || M.analyzeLemna([e], controlConc, view.icTarget).rows[0];
          const isEditing = e.id === editId;
          const isIgnored = Boolean(e.ignored);
          const repB = r.n0B !== null ? ` | B: ${r.n0B}→${r.ntB}` : "";
          return `
            <div class="entry-item ${isEditing ? "editing" : ""} ${isIgnored ? "ignored" : ""}">
              <div class="entry-main">
                <div class="entry-top">
                  <span class="entry-conc-tag ${r.isControl ? "control" : ""}">${r.dilution} ${escapeHtml(unit)}${r.isControl ? " · Ctrl" : ""}</span>
                  <span class="entry-val">μ=${M.formatNum(r.mu, 4)}</span>
                  ${!isIgnored && r.inhibition !== null ? `<span class="form-hint ${formatInhClass(r.inhibition)}">${r.inhibition.toFixed(1)}%</span>` : ""}
                  ${isIgnored ? `<span class="entry-ignored-tag">Ignored</span>` : ""}
                </div>
                <div class="entry-sub">A: ${r.n0A}→${r.ntA}${repB} · t=${r.tHours}h${r.notes ? ` · ${escapeHtml(r.notes)}` : ""}</div>
              </div>
              <div class="entry-actions">
                ${renderEntryToggleHtml("lemna", e.id, isIgnored)}
                <button type="button" class="btn btn-xs btn-ghost" data-lemna-edit="${escapeHtml(e.id)}" title="Edit or remove sample">Edit</button>
              </div>
            </div>
          `;
        })
        .join("");
    }

    const ctrlRow = analysis.rows.find((r) => r.isControl);
    $("lemna-kpi-ctrl-mu").textContent = ctrlRow && ctrlRow.mu !== null ? M.formatNum(ctrlRow.mu, 5) : "—";
    if (ctrlRow && ctrlRow.doublingTimeDays !== null) {
      const validOk = analysis.validity && analysis.validity.tdOk && analysis.validity.muOk;
      const pill = `<span class="valid-pill ${validOk ? "ok" : "fail"}">${validOk ? "OECD 221 PASS" : "Check Validity"}</span>`;
      $("lemna-kpi-ctrl-td").innerHTML = `Td = ${ctrlRow.doublingTimeDays.toFixed(2)} d (${ctrlRow.muPerDay.toFixed(3)} d⁻¹) ${pill}`;
    } else {
      $("lemna-kpi-ctrl-td").textContent = "Doubling time (valid: Td < 2.5 d, μ ≥ 0.275 d⁻¹)";
    }

    const inhRows = analysis.rows.filter((r) => r.inhibition !== null && !r.isControl);
    if (inhRows.length > 0) {
      const maxRow = inhRows.reduce((best, cur) => (cur.inhibition > best.inhibition ? cur : best), inhRows[0]);
      $("lemna-kpi-max-inh").textContent = `${maxRow.inhibition.toFixed(1)}%`;
      $("lemna-kpi-max-inh-conc").textContent = `At ${maxRow.dilution} ${unit}`;
    } else {
      $("lemna-kpi-max-inh").textContent = "—";
      $("lemna-kpi-max-inh-conc").textContent = "Highest observed";
    }

    $("lemna-kpi-ic50-label").textContent = `Est. IC${view.icTarget} (Linear)`;
    const ic50Disp = formatIc50Card(analysis.ic50, unit, view.icTarget);
    $("lemna-kpi-ic50").textContent = ic50Disp.main;
    $("lemna-kpi-ic50-sub").textContent = ic50Disp.sub;
    $("lemna-kpi-count").textContent = analysis.rows.length;

    if (state.activeTab === "lemna") {
      C.renderLemnaCharts(analysis, unit, {
        highlightedConcs: view.selectedConcs,
        filterMode: view.filterMode,
        controlConc,
        showErrorBars: view.showErrorBars,
        logX: view.logX,
        icTarget: view.icTarget,
        style: view.style,
        perChartStyles: state.perChartStyles,
        variableStyles: state.variableStyles,
      });
      refreshChartOverrideBadges();
    }

    const tbl = $("lemna-table-container");
    if (analysis.rows.length === 0) {
      tbl.innerHTML = `<div style="padding: 18px; text-align: center; color: var(--text-muted);">No Lemna samples to tabulate yet.</div>`;
    } else {
      const body = analysis.rows
        .map(
          (r) => `
          <tr data-conc-row="${r.dilution}" class="${view.selectedConcs.has(r.dilution) ? "row-highlighted" : ""}" title="Click to highlight in graphs">
            <td>${r.dilution} ${escapeHtml(unit)}${r.isControl ? " ★ Ctrl" : ""}</td>
            <td>${r.tHours}</td>
            <td>${r.n0A} / ${r.ntA}</td>
            <td>${r.n0B !== null ? `${r.n0B} / ${r.ntB}` : "—"}</td>
            <td>${M.formatNum(r.avgN0, 1)}</td>
            <td>${M.formatNum(r.avgNt, 1)}</td>
            <td>${M.formatNum(r.mu, 5)}</td>
            <td>${r.muPerDay !== null ? M.formatNum(r.muPerDay, 3) : "—"}</td>
            <td class="${formatInhClass(r.inhibition)}">${r.inhibition !== null ? `${M.formatNum(r.inhibition, 2)}%` : "—"}</td>
            <td>${r.notes ? escapeHtml(r.notes) : "—"}</td>
          </tr>`
        )
        .join("");

      tbl.innerHTML = `
        <table class="sci-table">
          <thead>
            <tr>
              <th>Dilution</th>
              <th>t (h)</th>
              <th>Rep A (N₀/Nₜ)</th>
              <th>Rep B (N₀/Nₜ)</th>
              <th>AVG N₀</th>
              <th>AVG Nₜ</th>
              <th>μ (h⁻¹)</th>
              <th>μ (d⁻¹)</th>
              <th>Hemmung (%)</th>
              <th>Phytotoxicity Notes</th>
            </tr>
          </thead>
          <tbody>${body}</tbody>
        </table>`;
    }
  }

  function resetLemnaForm() {
    $("lemna-edit-id").value = "";
    $("lemna-form-title").textContent = "New Lemna Sample";
    $("lemna-submit-btn").textContent = "Add Lemna Sample";
    $("lemna-cancel-edit").hidden = true;
    $("lemna-delete-wrap").hidden = true;
    $("lemna-delete-wrap").open = false;
    disarmButton($("lemna-delete-btn"));
    $("lemna-conc").value = "";
    $("lemna-n0-a").value = "";
    $("lemna-nt-a").value = "";
    $("lemna-n0-b").value = "";
    $("lemna-nt-b").value = "";
    $("lemna-notes").value = "";
  }

  // ==========================================================================
  // TAB 4: DAPHNIA MAGNA & PROBIT ANALYSIS (OECD 202 / DIN 38412 L30)
  // ==========================================================================

  function renderDaphniaTab() {
    const exp = getActiveExp();
    if (!exp) return;
    if (!Array.isArray(exp.daphniaEntries)) exp.daphniaEntries = [];
    const unit = exp.meta.concUnit || "mg/L";
    const view = state.views.daphnia;

    const activeDaphnia = exp.daphniaEntries.filter((e) => !e.ignored);
    const uniqueConcs = Array.from(new Set(activeDaphnia.map((e) => Number(e.concentration)).filter(Number.isFinite))).sort((a, b) => a - b);
    const ctrlSel = $("daphnia-ctrl-conc");
    const defaultCtrl = Number(exp.meta.controlConc ?? 0);
    if (state.daphniaControlConc === null || !uniqueConcs.includes(state.daphniaControlConc)) {
      state.daphniaControlConc = uniqueConcs.includes(defaultCtrl) ? defaultCtrl : uniqueConcs[0] ?? defaultCtrl;
    }
    ctrlSel.innerHTML =
      uniqueConcs.length > 0
        ? uniqueConcs.map((c) => `<option value="${c}" ${c === state.daphniaControlConc ? "selected" : ""}>${c}</option>`).join("")
        : `<option value="${defaultCtrl}">${defaultCtrl}</option>`;

    const controlConc = state.daphniaControlConc;
    const analysis = M.analyzeDaphnia(activeDaphnia, {
      controlConc,
      timepoint: state.daphniaTimepoint,
      targetPct: view.targetPct,
      useAbbott: view.useAbbott,
    });
    state.lastDaphniaAnalysis = analysis;

    renderConcChips("daphnia-conc-chips", uniqueConcs, controlConc, unit, view);

    // Entries list
    $("daphnia-list-count").textContent = exp.daphniaEntries.length;
    const listEl = $("daphnia-entries-list");
    const editId = $("daphnia-edit-id").value;
    if (exp.daphniaEntries.length === 0) {
      listEl.innerHTML = `<div class="empty-list">No Daphnia observations yet.<br/>Enter neonate counts (e.g. 20 animals = 4×5) and 24 h / 48 h immobilization above.</div>`;
    } else {
      const sortedEntries = [...exp.daphniaEntries].sort((a, b) => Number(a.concentration) - Number(b.concentration));
      listEl.innerHTML = sortedEntries
        .map((e) => {
          const isCtrl = Number(e.concentration) === controlConc;
          const isIgnored = Boolean(e.ignored);
          const p24 = e.immob24 !== null && e.immob24 !== "" && e.immob24 !== undefined ? `24h: ${e.immob24}/${e.totalAnimals}` : "24h: —";
          const p48 = e.immob48 !== null && e.immob48 !== "" && e.immob48 !== undefined ? `48h: ${e.immob48}/${e.totalAnimals}` : "48h: —";
          return `
            <div class="entry-item ${e.id === editId ? "editing" : ""} ${isIgnored ? "ignored" : ""}">
              <div class="entry-main">
                <div class="entry-top">
                  <span class="entry-conc-tag ${isCtrl ? "control" : ""}">${e.concentration} ${escapeHtml(unit)}${isCtrl ? " · Ctrl" : ""}</span>
                  <span class="entry-val">N=${e.totalAnimals}</span>
                  ${isIgnored ? `<span class="entry-ignored-tag">Ignored</span>` : ""}
                </div>
                <div class="entry-sub">${p24} · ${p48}${e.notes ? ` · ${escapeHtml(e.notes)}` : ""}</div>
              </div>
              <div class="entry-actions">
                ${renderEntryToggleHtml("daphnia", e.id, isIgnored)}
                <button type="button" class="btn btn-xs btn-ghost" data-daphnia-edit="${escapeHtml(e.id)}" title="Edit or remove entry">Edit</button>
              </div>
            </div>`;
        })
        .join("");
    }

    // KPI Cards
    $("daphnia-kpi-ec-label").textContent = `Est. EC${view.targetPct} (${state.daphniaTimepoint})`;
    if (analysis.primaryEC) {
      $("daphnia-kpi-ec").textContent = `${analysis.primaryEC.value.toFixed(4)} ${unit}`;
      $("daphnia-kpi-ec-sub").textContent = `${analysis.primaryEC.method} · ${analysis.primaryEC.detail}`;
    } else {
      $("daphnia-kpi-ec").textContent = "—";
      $("daphnia-kpi-ec-sub").textContent = "Need partial responses or 0%→100% bracket";
    }

    if (analysis.probit) {
      $("daphnia-kpi-probit").textContent = `b = ${analysis.probit.slope.toFixed(2)} · R² = ${analysis.probit.r2 !== null ? analysis.probit.r2.toFixed(3) : "—"}`;
      const gmTxt = analysis.geomMeanEC50 ? `Geom. Mean: ${analysis.geomMeanEC50.value.toFixed(4)} ${unit}` : `EC50=${analysis.probit.ec50 ? analysis.probit.ec50.toFixed(4) : "—"} ${unit}`;
      $("daphnia-kpi-probit-sub").textContent = gmTxt;
    } else if (analysis.geomMeanEC50) {
      $("daphnia-kpi-probit").textContent = `${analysis.geomMeanEC50.value.toFixed(4)} ${unit}`;
      $("daphnia-kpi-probit-sub").textContent = `Geom. Mean √(${analysis.geomMeanEC50.a} × ${analysis.geomMeanEC50.b})`;
    } else {
      $("daphnia-kpi-probit").textContent = "—";
      $("daphnia-kpi-probit-sub").textContent = "Y = a + b·ln(C) · √(a·b)";
    }

    const activeCtrlPct = state.daphniaTimepoint === "24h" ? analysis.controlPct24 : analysis.controlPct48;
    if (analysis.validity.okActive !== null) {
      $("daphnia-kpi-valid").innerHTML = `<span class="valid-pill ${analysis.validity.okActive ? "ok" : "fail"}">${analysis.validity.okActive ? "VALID (PASS)" : "INVALID (>10%)"}</span>`;
      $("daphnia-kpi-valid-sub").textContent = `Control (${state.daphniaTimepoint}): ${activeCtrlPct.toFixed(1)}% immob.`;
    } else {
      $("daphnia-kpi-valid").textContent = "—";
      $("daphnia-kpi-valid-sub").textContent = "Add control row to validate";
    }

    $("daphnia-kpi-gd").textContent = analysis.noec !== null ? `NOEC ${analysis.noec} ${unit}` : "—";
    $("daphnia-kpi-gd-sub").textContent = `GD (>90% mobile): ${analysis.gdValue !== null ? analysis.gdValue : "—"} · LOEC: ${analysis.loec !== null ? analysis.loec : "—"}`;

    if (state.activeTab === "daphnia") {
      C.renderDaphniaCharts(analysis, unit, {
        highlightConcs: Array.from(view.selectedConcs),
        isolate: view.filterMode === "isolate",
        logX: view.logX,
        style: view.style,
        perChartStyles: state.perChartStyles,
        variableStyles: state.variableStyles,
      });
      refreshChartOverrideBadges();
    }

    // Table
    const tbl = $("daphnia-table-container");
    if (analysis.rows.length === 0) {
      tbl.innerHTML = `<div style="padding: 18px; text-align: center; color: var(--text-muted);">No Daphnia observations to tabulate yet.</div>`;
    } else {
      const body = analysis.rows
        .map(
          (r) => `
          <tr data-conc-row="${r.concentration}" class="${view.selectedConcs.has(r.concentration) ? "row-highlighted" : ""}" title="Click to highlight in graphs">
            <td>${r.concentration} ${escapeHtml(unit)}${r.isControl ? " ★ Ctrl" : ""}</td>
            <td>${r.totalAnimals} (${r.replicates} rep)</td>
            <td>${r.immob24 !== null ? `${r.immob24} (${r.pct24.toFixed(1)}%)` : "—"}</td>
            <td>${r.immob48 !== null ? `${r.immob48} (${r.pct48.toFixed(1)}%)` : "—"}</td>
            <td class="${formatInhClass(r.activePct)}">${r.activePct !== null ? `${r.activePct.toFixed(1)}%` : "—"}</td>
            <td>${r.lnConc !== null ? r.lnConc.toFixed(3) : "—"}</td>
            <td>${r.probit !== null ? r.probit.toFixed(4) : "—"}</td>
            <td>${r.notes ? escapeHtml(r.notes) : "—"}</td>
          </tr>`
        )
        .join("");

      tbl.innerHTML = `
        <table class="sci-table">
          <thead>
            <tr>
              <th>Concentration</th>
              <th>Total (N)</th>
              <th>24 h Immob.</th>
              <th>48 h Immob.</th>
              <th>Active ${state.daphniaTimepoint} (%)</th>
              <th>ln(C)</th>
              <th>Probit (Y)</th>
              <th>Notes</th>
            </tr>
          </thead>
          <tbody>${body}</tbody>
        </table>`;
    }
  }

  function resetDaphniaForm() {
    $("daphnia-edit-id").value = "";
    $("daphnia-form-title").textContent = "New Daphnia Observation";
    $("daphnia-submit-btn").textContent = "Add Observation";
    $("daphnia-cancel-edit").hidden = true;
    $("daphnia-delete-wrap").hidden = true;
    $("daphnia-delete-wrap").open = false;
    disarmButton($("daphnia-delete-btn"));
    $("daphnia-conc").value = "";
    $("daphnia-immob-24").value = "";
    $("daphnia-immob-48").value = "";
    $("daphnia-notes").value = "";
  }

  // ==========================================================================
  // TAB 5: VIBRIO FISCHERI BIOLUMINESCENCE (DIN EN ISO 11348-2 L52)
  // ==========================================================================

  function resolveVibrioSampleUnit(entries, fallbackUnit) {
    const nonCtrlSamples = (entries || []).filter((e) => e && e.sampleType !== "reference" && e.sampleType !== "control");
    const hasLegacyRaw = nonCtrlSamples.some(
      (e) => e.concUnit !== "mg/L ZnSO₄·7H₂O" && !Number.isFinite(Number(e.znMl))
    );
    if (hasLegacyRaw && !nonCtrlSamples.some((e) => Number.isFinite(Number(e.znMl)))) {
      return fallbackUnit || "mg/L";
    }
    return "mg/L ZnSO₄·7H₂O";
  }

  function formatVibrioEntryRatio(e) {
    if (!Number.isFinite(Number(e.znMl))) return "";
    const vZn = Number(e.znMl);
    const vTot = Number.isFinite(Number(e.totalMl))
      ? Number(e.totalMl)
      : Number.isFinite(Number(e.naclMl))
      ? vZn + Number(e.naclMl)
      : null;
    if (vTot === null || vTot <= 0) return "";
    return ` · ${vZn} in ${Number(vTot.toFixed(4))} mL (${(Number(e.znRatio) || 0).toFixed(4)} mL/mL)`;
  }

  function renderVibrioTab() {
    const exp = getActiveExp();
    if (!exp) return;
    if (!Array.isArray(exp.vibrioEntries)) exp.vibrioEntries = [];
    const activeVibrioAll = exp.vibrioEntries.filter((e) => !e.ignored);
    const unit = resolveVibrioSampleUnit(activeVibrioAll.length > 0 ? activeVibrioAll : exp.vibrioEntries, exp.meta.concUnit || "mg/L");
    const chipShortUnit = unit === "mg/L ZnSO₄·7H₂O" ? "mg/L" : unit;
    const view = state.views.vibrio;

    if (!$("vibrio-edit-id").value) {
      toggleVibrioTypeUI($("vibrio-type").value || "sample");
    }

    const activeVibrio = exp.vibrioEntries.filter((e) => !e.ignored);
    const expandedActive = M.expandVibrioEntries(activeVibrio);
    const contactTimes = Array.from(new Set(expandedActive.map((e) => Number(e.contactMin) || 30))).sort((a, b) => a - b);
    const contactSel = $("vibrio-filter-contact");
    if (state.vibrioContactMin === null || !contactTimes.includes(state.vibrioContactMin)) {
      state.vibrioContactMin = contactTimes.includes(30) ? 30 : contactTimes[0] ?? 30;
    }
    contactSel.innerHTML =
      contactTimes.length > 0
        ? contactTimes.map((t) => `<option value="${t}" ${t === state.vibrioContactMin ? "selected" : ""}>${t} min</option>`).join("")
        : `<option value="15">15 min</option><option value="30" selected>30 min</option>`;

    exp.vibrioRefConfig = S.normalizeVibrioRefConfig(exp.vibrioRefConfig);
    syncVibrioRefForm(exp);

    const activeForTime = expandedActive.filter((e) => (Number(e.contactMin) || 30) === state.vibrioContactMin);
    const uniqueConcs = Array.from(
      new Set(activeForTime.filter((e) => e.sampleType !== "reference").map((e) => Number(e.concentration)).filter(Number.isFinite))
    ).sort((a, b) => a - b);

    const ctrlSel = $("vibrio-ctrl-conc");
    const defaultCtrl = Number(exp.meta.controlConc ?? 0);
    if (state.vibrioControlConc === null || !uniqueConcs.includes(state.vibrioControlConc)) {
      state.vibrioControlConc = uniqueConcs.includes(defaultCtrl) ? defaultCtrl : uniqueConcs[0] ?? defaultCtrl;
    }
    ctrlSel.innerHTML =
      uniqueConcs.length > 0
        ? uniqueConcs.map((c) => `<option value="${c}" ${c === state.vibrioControlConc ? "selected" : ""}>${c}</option>`).join("")
        : `<option value="${defaultCtrl}">${defaultCtrl}</option>`;

    const controlConc = state.vibrioControlConc;
    const analysis = M.analyzeVibrio(activeVibrio, {
      controlConc,
      contactMin: state.vibrioContactMin,
      targetPct: view.targetPct,
    });
    state.lastVibrioAnalysis = analysis;

    const hasNonCtrlSample = analysis.rows.some((r) => !r.isControl);
    const effectiveMode =
      view.datasetMode === "reference" || view.datasetMode === "both"
        ? view.datasetMode
        : view.datasetMode === "sample"
        ? "sample"
        : !hasNonCtrlSample && analysis.refRows.length > 0
        ? "reference"
        : "sample";
    $("vibrio-dataset-mode")?.querySelectorAll("button[data-vibrio-dataset]").forEach((b) => {
      b.classList.toggle("active", b.dataset.vibrioDataset === effectiveMode);
    });

    const refConcs = analysis.refRows.map((r) => r.concentration);
    const chipConcs =
      effectiveMode === "reference"
        ? refConcs
        : effectiveMode === "both"
        ? Array.from(new Set([...uniqueConcs, ...refConcs])).sort((a, b) => a - b)
        : uniqueConcs;
    const chipUnit = effectiveMode === "reference" ? "mg/L" : chipShortUnit;
    renderConcChips("vibrio-conc-chips", chipConcs, effectiveMode === "reference" ? null : controlConc, chipUnit, view);

    // Entries list
    $("vibrio-list-count").textContent = exp.vibrioEntries.length;
    const listEl = $("vibrio-entries-list");
    const editId = $("vibrio-edit-id").value;
    if (exp.vibrioEntries.length === 0) {
      listEl.innerHTML = `<div class="empty-list">No Vibrio readings yet.<br/>Add 2% NaCl controls (I₀, I₁₅, I₃₀) and sample wells above.</div>`;
    } else {
      const typeOrder = (t) => (t === "control" ? 0 : t === "sample" || !t ? 1 : 2);
      const sorted = [...exp.vibrioEntries].sort(
        (a, b) => typeOrder(a.sampleType) - typeOrder(b.sampleType) || Number(a.concentration) - Number(b.concentration)
      );
      listEl.innerHTML = sorted
        .map((e) => {
          const isCtrl = e.sampleType === "control" || (e.sampleType !== "reference" && Number(e.concentration) === controlConc);
          const isRef = e.sampleType === "reference";
          const isIgnored = Boolean(e.ignored);
          const entryUnit = e.concUnit || (Number.isFinite(Number(e.znMl)) ? "mg/L ZnSO₄·7H₂O" : unit);
          const tag = isRef
            ? `ZnSO₄·7H₂O Ref · ${M.formatNum(Number(e.concentration), 2)} mg/L`
            : isCtrl && Number(e.concentration) === 0
            ? `0 mg/L · 2% NaCl Control`
            : `${M.formatNum(Number(e.concentration), Number.isFinite(Number(e.znMl)) ? 2 : 4)} ${escapeHtml(entryUnit)}${isCtrl ? " · 2% NaCl" : ""}`;
          const ratioDetail = formatVibrioEntryRatio(e);
          const expanded = M.expandVibrioEntries([e]);
          const times = expanded.map((x) => x.contactMin);
          const timeBadge =
            times.length > 1
              ? `${times.join(" & ")} min`
              : times.length === 1
              ? `${times[0]} min`
              : `${Number(e.contactMin || 30)} min`;
          const lumParts = [`I₀=${e.i0}`];
          const e15 = expanded.find((x) => x.contactMin === 15);
          const e30 = expanded.find((x) => x.contactMin === 30);
          const eOther = expanded.find((x) => x.contactMin !== 15 && x.contactMin !== 30);
          if (e15) lumParts.push(`I₁₅=${e15.it}`);
          if (e30) lumParts.push(`I₃₀=${e30.it}`);
          if (eOther) lumParts.push(`I${eOther.contactMin}=${eOther.it}`);
          return `
            <div class="entry-item ${e.id === editId ? "editing" : ""} ${isIgnored ? "ignored" : ""}">
              <div class="entry-main">
                <div class="entry-top">
                  <span class="entry-conc-tag ${isCtrl ? "control" : ""}">${tag}</span>
                  <span class="entry-val">${timeBadge}</span>
                  ${isIgnored ? `<span class="entry-ignored-tag">Ignored</span>` : ""}
                </div>
                <div class="entry-sub">${lumParts.join(" · ")}${ratioDetail}${e.well ? ` · ${escapeHtml(e.well)}` : ""}</div>
              </div>
              <div class="entry-actions">
                ${renderEntryToggleHtml("vibrio", e.id, isIgnored)}
                <button type="button" class="btn btn-xs btn-ghost" data-vibrio-edit="${escapeHtml(e.id)}" title="Edit or remove reading">Edit</button>
              </div>
            </div>`;
        })
        .join("");
    }

    // KPI Cards
    if (analysis.fkt !== null) {
      const pill = `<span class="valid-pill ${analysis.fktValid ? "ok" : "fail"}">${analysis.fktValid ? "ISO VALID" : "OUT OF RANGE"}</span>`;
      $("vibrio-kpi-fkt").textContent = analysis.fkt.toFixed(4);
      $("vibrio-kpi-fkt-sub").innerHTML = `Valid 0.6–1.8 ${pill}`;
    } else {
      $("vibrio-kpi-fkt").textContent = "—";
      $("vibrio-kpi-fkt-sub").textContent = "Add 2% NaCl control to compute f_kt";
    }

    const useRefKpi = effectiveMode === "reference";
    const activeKpiUnit = useRefKpi ? "mg/L ZnSO₄·7H₂O" : unit;
    const inhRows = (useRefKpi ? analysis.refRows : analysis.rows).filter((r) => !r.isControl && r.inhibition !== null);
    if (inhRows.length > 0) {
      const maxRow = inhRows.reduce((b, c) => (c.inhibition > b.inhibition ? c : b), inhRows[0]);
      $("vibrio-kpi-max-inh").textContent = `${maxRow.inhibition.toFixed(1)}%`;
      $("vibrio-kpi-max-inh-sub").innerHTML = `At ${M.formatNum(maxRow.concentration, useRefKpi ? 2 : 4)} ${escapeHtml(activeKpiUnit)} · ${maxRow.toxic ? '<span class="valid-pill fail">TOXIC (&gt;20%)</span>' : '<span class="valid-pill ok">NON-TOXIC</span>'}`;
    } else {
      $("vibrio-kpi-max-inh").textContent = "—";
      $("vibrio-kpi-max-inh-sub").textContent = ">20% = toxic";
    }

    $("vibrio-kpi-ec-label").textContent = useRefKpi
      ? `ZnSO₄·7H₂O EC${view.targetPct}`
      : `Est. EC${view.targetPct} (Linear)`;
    const ecDisp = formatIc50Card(useRefKpi ? analysis.refEcTarget : analysis.ecTarget, activeKpiUnit, view.targetPct);
    $("vibrio-kpi-ec").textContent = ecDisp.main;
    $("vibrio-kpi-ec-sub").textContent = ecDisp.sub;

    const refAvg = analysis.referenceRows.length > 0
      ? M.mean(analysis.referenceRows.map((r) => r.inhibition).filter((v) => v !== null))
      : null;
    const lidVal = useRefKpi ? analysis.refLid : analysis.lid;
    $("vibrio-kpi-lid").textContent = lidVal !== null ? `${M.formatNum(Number(lidVal), useRefKpi ? 2 : 4)} ${activeKpiUnit}` : "—";
    if (analysis.refEc50 && analysis.refEc50.status === "interpolated") {
      $("vibrio-kpi-lid-sub").textContent = `ZnSO₄ Ref EC50: ${analysis.refEc50.value.toFixed(2)} mg/L`;
    } else {
      $("vibrio-kpi-lid-sub").textContent = refAvg !== null ? `ZnSO₄ Ref inh: ${refAvg.toFixed(1)}%` : "Highest conc. ≤20% inh.";
    }

    if (state.activeTab === "vibrio") {
      C.renderVibrioCharts(analysis, unit, {
        highlightConcs: Array.from(view.selectedConcs),
        isolate: view.filterMode === "isolate",
        logX: view.logX,
        showErrorBars: view.showErrorBars,
        datasetMode: effectiveMode,
        style: view.style,
        perChartStyles: state.perChartStyles,
        variableStyles: state.variableStyles,
      });
      refreshChartOverrideBadges();
    }

    // Table
    const tbl = $("vibrio-table-container");
    if (analysis.rows.length === 0 && analysis.refRows.length === 0) {
      tbl.innerHTML = `<div style="padding: 18px; text-align: center; color: var(--text-muted);">No Vibrio luminescence readings to tabulate yet.</div>`;
    } else {
      const sampleRowsHtml = analysis.rows
        .map((r) => {
          const ratioMeta =
            r.znMl !== null && r.totalMl !== null
              ? ` <span class="form-hint">(${r.znMl} in ${Number(r.totalMl.toFixed(4))} mL · ${(r.znRatio ?? 0).toFixed(4)} mL/mL)</span>`
              : "";
          const rowUnit = r.concUnit || unit;
          const concTxt =
            r.znMl !== null ? `<strong>${M.formatNum(r.concentration, 2)} ${escapeHtml(rowUnit)}</strong>` : `${r.concentration} ${escapeHtml(rowUnit)}`;
          return `
          <tr data-conc-row="${r.concentration}" class="${view.selectedConcs.has(r.concentration) ? "row-highlighted" : ""}" title="Click to highlight in graphs">
            <td>${concTxt}${ratioMeta}${r.isControl ? " ★ 2% NaCl Ctrl" : ""}</td>
            <td>${r.n}</td>
            <td>${M.formatNum(r.meanI0, 1)}</td>
            <td>${r.meanIct !== null ? M.formatNum(r.meanIct, 1) : "—"}</td>
            <td>${M.formatNum(r.meanIt, 1)}</td>
            <td class="${formatInhClass(r.inhibition)}">${r.inhibition !== null ? `${r.inhibition.toFixed(2)}%` : "—"}</td>
            <td>${r.isControl ? "Control" : r.toxic ? '<span class="valid-pill fail">Toxic (&gt;20%)</span>' : '<span class="valid-pill ok">≤20%</span>'}</td>
          </tr>`;
        })
        .join("");

      const refRowsHtml = analysis.refRows
        .map((r) => {
          const ratioMeta =
            r.znMl !== null && r.totalMl !== null
              ? ` <span class="form-hint">(${r.znMl} in ${Number(r.totalMl.toFixed(4))} mL · ${(r.znRatio ?? 0).toFixed(4)} mL/mL)</span>`
              : "";
          return `
          <tr data-conc-row="${r.concentration}" class="${view.selectedConcs.has(r.concentration) ? "row-highlighted" : ""}" title="Click to highlight ZnSO₄·7H₂O concentration">
            <td>ZnSO₄·7H₂O Ref: <strong>${M.formatNum(r.concentration, 2)} mg/L</strong>${ratioMeta}</td>
            <td>${r.n}</td>
            <td>${M.formatNum(r.meanI0, 1)}</td>
            <td>${r.meanIct !== null ? M.formatNum(r.meanIct, 1) : "—"}</td>
            <td>${M.formatNum(r.meanIt, 1)}</td>
            <td class="${formatInhClass(r.inhibition)}">${r.inhibition !== null ? `${r.inhibition.toFixed(2)}%` : "—"}</td>
            <td>${r.toxic ? '<span class="valid-pill fail">Ref Toxic (&gt;20%)</span>' : '<span class="valid-pill ok">Ref ≤20%</span>'}</td>
          </tr>`;
        })
        .join("");

      tbl.innerHTML = `
        <table class="sci-table">
          <thead>
            <tr>
              <th>Concentration / Group</th>
              <th>n</th>
              <th>Mean I₀</th>
              <th>Expected Ict (I₀·f_kt)</th>
              <th>Measured It</th>
              <th>Hemmung (%)</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>${sampleRowsHtml}${refRowsHtml}</tbody>
        </table>`;
    }
  }

  function toggleVibrioTypeUI(sampleType, useLegacyConc = false) {
    const isCtrl = sampleType === "control";
    const showLegacy = Boolean(useLegacyConc) && !isCtrl;
    if ($("vibrio-conc-field")) $("vibrio-conc-field").hidden = !showLegacy;
    if ($("vibrio-conc")) $("vibrio-conc").required = showLegacy;
    if ($("vibrio-ref-fields")) $("vibrio-ref-fields").hidden = isCtrl || showLegacy;
    if (!isCtrl && !showLegacy) updateVibrioRefPreview();
  }

  function syncVibrioRefForm(exp) {
    if (!exp) return;
    const cfg = S.normalizeVibrioRefConfig(exp.vibrioRefConfig);
    exp.vibrioRefConfig = cfg;
    $("vibrio-ref-stock-mode")?.querySelectorAll("button[data-ref-mode]").forEach((b) => {
      b.classList.toggle("active", b.dataset.refMode === cfg.inputMode);
    });
    const isEin = cfg.inputMode !== "direct";
    if ($("vibrio-ref-einwaage-row")) $("vibrio-ref-einwaage-row").hidden = !isEin;
    if ($("vibrio-ref-direct-row")) $("vibrio-ref-direct-row").hidden = isEin;
    if ($("vibrio-ref-mass") && document.activeElement !== $("vibrio-ref-mass")) $("vibrio-ref-mass").value = String(cfg.massMg);
    if ($("vibrio-ref-vol") && document.activeElement !== $("vibrio-ref-vol")) $("vibrio-ref-vol").value = String(cfg.volMl);
    if ($("vibrio-ref-direct") && document.activeElement !== $("vibrio-ref-direct")) $("vibrio-ref-direct").value = String(cfg.directMgL);
    updateVibrioRefPreview();
  }

  function getCurrentVibrioRefStockMgL() {
    const exp = getActiveExp();
    const cfg = exp ? S.normalizeVibrioRefConfig(exp.vibrioRefConfig) : S.normalizeVibrioRefConfig();
    return M.computeVibrioRefStockMgL(cfg);
  }

  function getVibrioEntryTotalMl(e) {
    if (!e || !Number.isFinite(Number(e.znMl))) return null;
    if (Number.isFinite(Number(e.totalMl)) && Number(e.totalMl) > 0) return Number(e.totalMl);
    if (Number.isFinite(Number(e.naclMl))) return Number(e.znMl) + Number(e.naclMl);
    return null;
  }

  function updateVibrioRefPreview() {
    const exp = getActiveExp();
    const stockMgL = getCurrentVibrioRefStockMgL();
    if ($("vibrio-ref-stock-preview")) {
      $("vibrio-ref-stock-preview").textContent = `Stock: ${stockMgL.toFixed(2)} mg/L ZnSO₄·7H₂O`;
    }

    const recalcBtn = $("btn-vibrio-recalc-ref");
    if (recalcBtn && exp) {
      const outdatedCount = (exp.vibrioEntries || []).filter((e) => {
        if (!Number.isFinite(Number(e.znMl))) return false;
        const totalMl = getVibrioEntryTotalMl(e);
        if (!totalMl) return false;
        const next = M.computeVibrioTotalDilution(stockMgL, Number(e.znMl), totalMl);
        return next && Math.abs(next.concMgL - Number(e.concentration)) > 1e-4;
      }).length;
      recalcBtn.hidden = outdatedCount === 0;
      if (outdatedCount > 0) recalcBtn.textContent = `Apply to ${outdatedCount} reading${outdatedCount === 1 ? "" : "s"}`;
    }

    const znMl = Number($("vibrio-zn-ml")?.value);
    const totalMl = Number($("vibrio-total-ml")?.value);
    const calc = M.computeVibrioTotalDilution(stockMgL, znMl, totalMl);
    if (calc) {
      if ($("vibrio-ref-ratio-label")) {
        $("vibrio-ref-ratio-label").textContent = `Ratio: ${calc.ratio.toFixed(4)} mL/mL (${znMl} in ${totalMl} mL · ${calc.naclMl} mL NaCl)`;
      }
      if ($("vibrio-ref-conc-preview")) {
        $("vibrio-ref-conc-preview").textContent = `${calc.concMgL.toFixed(2)} mg/L ZnSO₄·7H₂O`;
      }
    } else {
      if ($("vibrio-ref-ratio-label")) {
        $("vibrio-ref-ratio-label").textContent =
          Number.isFinite(znMl) && Number.isFinite(totalMl) && totalMl > 0 && znMl > totalMl
            ? "Zn mL cannot exceed Total mL"
            : "Enter Zn & Total volumes (mL)";
      }
      if ($("vibrio-ref-conc-preview")) $("vibrio-ref-conc-preview").textContent = "— mg/L ZnSO₄·7H₂O";
    }
  }

  function resetVibrioForm(keepType = false) {
    const prevType = keepType ? $("vibrio-type").value : "sample";
    $("vibrio-edit-id").value = "";
    $("vibrio-legacy-contact").value = "";
    $("vibrio-form-title").textContent = "New Vibrio Reading";
    $("vibrio-submit-btn").textContent = "Add Luminescence Reading";
    $("vibrio-cancel-edit").hidden = true;
    $("vibrio-delete-wrap").hidden = true;
    $("vibrio-delete-wrap").open = false;
    disarmButton($("vibrio-delete-btn"));
    $("vibrio-type").value = prevType || "sample";
    $("vibrio-conc").value = "";
    $("vibrio-zn-ml").value = "1";
    $("vibrio-total-ml").value = "1";
    $("vibrio-well").value = "";
    $("vibrio-i0").value = "";
    $("vibrio-i15").value = "";
    $("vibrio-i30").value = "";
    if ($("vibrio-legacy-it")) $("vibrio-legacy-it").value = "";
    if ($("vibrio-legacy-it-wrap")) $("vibrio-legacy-it-wrap").hidden = true;
    toggleVibrioTypeUI($("vibrio-type").value);
  }

  // ==========================================================================
  // DOCUMENTATION HUB & PROTOCOL DILUTION PRESETS
  // ==========================================================================

  function renderDocsHub() {
    if (!D || !D.renderDocsList) return;
    D.renderDocsList($("docs-cards-container"), state.docsTopic, state.docsSearch);
  }

  function applyDilutionPreset(presetKey) {
    const exp = getActiveExp();
    if (!exp) return;
    const presets = {
      daphnia: {
        label: "Daphnia 20 mL (0–2)",
        rows: [
          { concentration: 0, mediumMl: 20.0, toxicantMl: 0, mediumName: "ASTM Medium", toxicantName: "Test Stock" },
          { concentration: 0.25, mediumMl: 19.975, toxicantMl: 0.025, mediumName: "ASTM Medium", toxicantName: "Test Stock" },
          { concentration: 0.5, mediumMl: 19.95, toxicantMl: 0.05, mediumName: "ASTM Medium", toxicantName: "Test Stock" },
          { concentration: 1, mediumMl: 19.9, toxicantMl: 0.1, mediumName: "ASTM Medium", toxicantName: "Test Stock" },
          { concentration: 2, mediumMl: 19.8, toxicantMl: 0.2, mediumName: "ASTM Medium", toxicantName: "Test Stock" },
        ],
      },
      algae_geom: {
        label: "Algae Geometric ≤3.2× (ISO 8692)",
        rows: [
          { concentration: 0, mediumMl: 10.0, toxicantMl: 0, mediumName: "BBM", toxicantName: "Stock (10 mg/L)" },
          { concentration: 1.0, mediumMl: 9.0, toxicantMl: 1.0, mediumName: "BBM", toxicantName: "Stock (10 mg/L)" },
          { concentration: 1.8, mediumMl: 8.2, toxicantMl: 1.8, mediumName: "BBM", toxicantName: "Stock (10 mg/L)" },
          { concentration: 3.2, mediumMl: 6.8, toxicantMl: 3.2, mediumName: "BBM", toxicantName: "Stock (10 mg/L)" },
          { concentration: 5.6, mediumMl: 4.4, toxicantMl: 5.6, mediumName: "BBM", toxicantName: "Stock (10 mg/L)" },
          { concentration: 10.0, mediumMl: 0.0, toxicantMl: 10.0, mediumName: "BBM", toxicantName: "Stock (10 mg/L)" },
        ],
      },
      algae_range: {
        label: "Algae Range-Finding (0.01–100)",
        rows: [
          { concentration: 0, mediumMl: 10.0, toxicantMl: 0, mediumName: "BBM", toxicantName: "Stock (100 mg/L)" },
          { concentration: 0.01, mediumMl: 9.999, toxicantMl: 0.001, mediumName: "BBM", toxicantName: "Stock (100 mg/L)" },
          { concentration: 0.1, mediumMl: 9.99, toxicantMl: 0.01, mediumName: "BBM", toxicantName: "Stock (100 mg/L)" },
          { concentration: 1, mediumMl: 9.9, toxicantMl: 0.1, mediumName: "BBM", toxicantName: "Stock (100 mg/L)" },
          { concentration: 10, mediumMl: 9.0, toxicantMl: 1.0, mediumName: "BBM", toxicantName: "Stock (100 mg/L)" },
          { concentration: 100, mediumMl: 0.0, toxicantMl: 10.0, mediumName: "BBM", toxicantName: "Stock (100 mg/L)" },
        ],
      },
      algae_noec: {
        label: "Algae Wastewater NOEC (1:1.25–1:12)",
        rows: [
          { concentration: 0, mediumMl: 10.0, toxicantMl: 0, mediumName: "BBM", toxicantName: "Wastewater" },
          { concentration: 8.33, mediumMl: 9.167, toxicantMl: 0.833, mediumName: "BBM", toxicantName: "Wastewater (1:12)" },
          { concentration: 12.5, mediumMl: 8.75, toxicantMl: 1.25, mediumName: "BBM", toxicantName: "Wastewater (1:8)" },
          { concentration: 16.67, mediumMl: 8.333, toxicantMl: 1.667, mediumName: "BBM", toxicantName: "Wastewater (1:6)" },
          { concentration: 25, mediumMl: 7.5, toxicantMl: 2.5, mediumName: "BBM", toxicantName: "Wastewater (1:4)" },
          { concentration: 33.33, mediumMl: 6.667, toxicantMl: 3.333, mediumName: "BBM", toxicantName: "Wastewater (1:3)" },
          { concentration: 50, mediumMl: 5.0, toxicantMl: 5.0, mediumName: "BBM", toxicantName: "Wastewater (1:2)" },
          { concentration: 80, mediumMl: 2.0, toxicantMl: 8.0, mediumName: "BBM", toxicantName: "Wastewater (1:1.25)" },
        ],
      },
      vibrio_serial: {
        label: "Vibrio 1:2 Serial (2% NaCl)",
        rows: [
          { concentration: 0, mediumMl: 1.0, toxicantMl: 0, mediumName: "2% NaCl", toxicantName: "Salted Sample" },
          { concentration: 6.25, mediumMl: 0.9375, toxicantMl: 0.0625, mediumName: "2% NaCl", toxicantName: "Salted Sample" },
          { concentration: 12.5, mediumMl: 0.875, toxicantMl: 0.125, mediumName: "2% NaCl", toxicantName: "Salted Sample" },
          { concentration: 25, mediumMl: 0.75, toxicantMl: 0.25, mediumName: "2% NaCl", toxicantName: "Salted Sample" },
          { concentration: 50, mediumMl: 0.5, toxicantMl: 0.5, mediumName: "2% NaCl", toxicantName: "Salted Sample" },
          { concentration: 100, mediumMl: 0.0, toxicantMl: 1.0, mediumName: "2% NaCl", toxicantName: "Salted Sample" },
        ],
      },
    };
    const chosen = presets[presetKey] || presets.daphnia;
    const prev = [...exp.dilutions];
    exp.dilutions = chosen.rows.map((r) => ({ id: S.uid("dil"), ...r }));
    resetDilForm();
    persist();
    renderExperimentHeader();
    renderDilutionsTab();
    toast(`Loaded "${chosen.label}" preset`, () => {
      exp.dilutions = prev;
      persist();
      renderExperimentHeader();
      renderDilutionsTab();
    });
  }

  // ==========================================================================
  // TAB 6: DOCS, DILUTIONS & NOTES
  // ==========================================================================

  function updateDilutionMediumAuto() {
    const total = Number($("dil-total").value);
    const tox = Number($("dil-tox-vol").value);
    if (Number.isFinite(total) && Number.isFinite(tox)) {
      $("dil-med-vol").value = Math.max(0, total - tox).toFixed(4).replace(/\.?0+$/, "");
    } else {
      $("dil-med-vol").value = "";
    }
  }

  function renderDilutionsTab() {
    const exp = getActiveExp();
    if (!exp) return;

    const unit = exp.meta.concUnit || "";
    const sortedAll = [...exp.dilutions].sort((a, b) => Number(a.concentration) - Number(b.concentration));
    const sorted = sortedAll.filter((d) => !d.ignored);

    $("dil-list-count").textContent = sortedAll.length;
    const listEl = $("dil-entries-list");
    if (sortedAll.length === 0) {
      listEl.innerHTML = `<div class="empty-list">No dilution steps defined.<br/>Add rows above or load a protocol preset.</div>`;
    } else {
      const editId = $("dil-edit-id").value;
      listEl.innerHTML = sortedAll
        .map((d) => {
          const isIgnored = Boolean(d.ignored);
          return `
          <div class="entry-item ${d.id === editId ? "editing" : ""} ${isIgnored ? "ignored" : ""}">
            <div class="entry-main">
              <div class="entry-top">
                <span class="entry-conc-tag">${d.concentration} ${escapeHtml(unit)}</span>
                <span class="entry-val">${Number(d.mediumMl).toFixed(3)} + ${Number(d.toxicantMl).toFixed(3)} mL</span>
                ${isIgnored ? `<span class="entry-ignored-tag">Ignored</span>` : ""}
              </div>
              <div class="entry-sub">${escapeHtml(d.mediumName || "Medium")} / ${escapeHtml(d.toxicantName || "Toxicant")} · Total ${(Number(d.mediumMl) + Number(d.toxicantMl)).toFixed(2)} mL</div>
            </div>
            <div class="entry-actions">
              ${renderEntryToggleHtml("dil", d.id, isIgnored)}
              <button type="button" class="btn btn-xs btn-ghost" data-dil-edit="${escapeHtml(d.id)}" title="Edit or remove step">Edit</button>
            </div>
          </div>`;
        })
        .join("");
    }

    const tbl = $("dil-table-container");
    if (sorted.length === 0) {
      tbl.innerHTML = `<div style="padding: 18px; text-align: center; color: var(--text-muted);">No pipetting plan yet.</div>`;
    } else {
      const medLabel = sorted[0]?.mediumName || "Medium";
      const toxLabel = sorted[0]?.toxicantName || "Toxicant";
      const body = sorted
        .map((d) => {
          const tot = Number(d.mediumMl) + Number(d.toxicantMl);
          return `
            <tr>
              <td>${d.concentration} ${escapeHtml(unit)}</td>
              <td>${Number(d.mediumMl).toFixed(4).replace(/\.?0+$/, "")}</td>
              <td>${Number(d.toxicantMl).toFixed(4).replace(/\.?0+$/, "")}</td>
              <td>${(Number(d.toxicantMl) * 1000).toFixed(1)}</td>
              <td>${tot.toFixed(3).replace(/\.?0+$/, "")}</td>
            </tr>`;
        })
        .join("");
      tbl.innerHTML = `
        <table class="sci-table">
          <thead>
            <tr>
              <th>Concentration</th>
              <th>${escapeHtml(medLabel)} (mL)</th>
              <th>${escapeHtml(toxLabel)} (mL)</th>
              <th>${escapeHtml(toxLabel)} (µL)</th>
              <th>Total (mL)</th>
            </tr>
          </thead>
          <tbody>${body}</tbody>
        </table>`;
    }

    $("exp-notes-textarea").value = exp.notes || "";

    if (state.activeTab === "dilutions") {
      if (state.dilChartOpen) {
        $("dilution-chart-wrap").hidden = false;
        C.renderDilutionChart(sorted, unit, { style: state.views.dilutions.style, perChartStyles: state.perChartStyles, variableStyles: state.variableStyles });
        refreshChartOverrideBadges();
      }
      renderDocsHub();
    }
  }

  function resetDilForm() {
    $("dil-edit-id").value = "";
    $("dil-form-title").textContent = "Add Dilution Step";
    $("dil-submit-btn").textContent = "Add Dilution Row";
    $("dil-cancel-edit").hidden = true;
    $("dil-delete-wrap").hidden = true;
    $("dil-delete-wrap").open = false;
    disarmButton($("dil-delete-btn"));
    $("dil-conc").value = "";
    $("dil-tox-vol").value = "";
    $("dil-med-vol").value = "";
  }

  // ==========================================================================
  // MASTER RENDER, TAB SWITCHING & SAVE FILE LOADING
  // ==========================================================================

  function renderAll() {
    renderExperimentHeader();
    if (!getActiveExp()) return;
    renderOdTab();
    renderCellCountTab();
    renderLemnaTab();
    renderDaphniaTab();
    renderVibrioTab();
    renderDilutionsTab();
  }

  let expandedChartCard = null;

  function resizeChartCardPlot(card) {
    if (!card) return;
    const box = card.querySelector(".chart-box");
    if (box && global.Plotly && box.data) {
      requestAnimationFrame(() => {
        try {
          global.Plotly.Plots.resize(box);
        } catch {
          // ignore if chart empty
        }
      });
    }
  }

  function collapseExpandedChart() {
    if (!expandedChartCard) return;
    const card = expandedChartCard;
    expandedChartCard = null;
    card.classList.remove("is-expanded");
    const btn = card.querySelector(".chart-expand-btn");
    if (btn) {
      btn.textContent = "⤢ Fullsize";
      btn.setAttribute("aria-expanded", "false");
      btn.title = "Expand graph to fullsize";
    }
    $("chart-fullscreen-backdrop").classList.remove("open");
    document.body.style.overflow = "";
    resizeChartCardPlot(card);
  }

  function toggleChartFullsize(card) {
    if (!card) return;
    if (expandedChartCard === card) {
      collapseExpandedChart();
      return;
    }
    if (expandedChartCard) {
      collapseExpandedChart();
    }
    expandedChartCard = card;
    card.classList.add("is-expanded");
    const btn = card.querySelector(".chart-expand-btn");
    if (btn) {
      btn.textContent = "✕ Close";
      btn.setAttribute("aria-expanded", "true");
      btn.title = "Exit fullsize (Esc)";
    }
    $("chart-fullscreen-backdrop").classList.add("open");
    document.body.style.overflow = "hidden";
    resizeChartCardPlot(card);
  }

  function inferTabFromChartId(chartId) {
    if (!chartId) return "od";
    if (chartId.startsWith("od-")) return "od";
    if (chartId.startsWith("cc-")) return "cc";
    if (chartId.startsWith("lemna-")) return "lemna";
    if (chartId.startsWith("daphnia-")) return "daphnia";
    if (chartId.startsWith("vibrio-")) return "vibrio";
    if (chartId.startsWith("dilution-")) return "dilutions";
    return "od";
  }

  function renderTabByKey(tabKey) {
    if (tabKey === "od") renderOdTab();
    else if (tabKey === "cc") renderCellCountTab();
    else if (tabKey === "lemna") renderLemnaTab();
    else if (tabKey === "daphnia") renderDaphniaTab();
    else if (tabKey === "vibrio") renderVibrioTab();
    else if (tabKey === "dilutions") renderDilutionsTab();
  }

  function specHasErrorBars(rawSpec) {
    return Boolean(
      rawSpec &&
        Array.isArray(rawSpec.traces) &&
        rawSpec.traces.some((tr) => tr && tr.error_y && Array.isArray(tr.error_y.array))
    );
  }

  function getTabSdDefault(tabKey) {
    return state.views[tabKey]?.showErrorBars !== false;
  }

  function getEffectiveSdForChart(chartId, tabKey) {
    const ov = state.perChartStyles[chartId];
    if (ov && typeof ov.showErrorBars === "boolean") return ov.showErrorBars;
    return getTabSdDefault(tabKey);
  }

  function hasNonDefaultChartOverride(ov) {
    if (!ov || typeof ov !== "object") return false;
    const norm = C.normalizeStyleOptions(ov);
    return (
      norm.palette !== "default" ||
      Boolean(norm.primaryColor) ||
      norm.lineStyle !== "solid" ||
      Math.abs(norm.lineWidth - 2.2) > 0.01 ||
      norm.pointStyle !== "auto" ||
      Math.abs(norm.pointSize - 7) > 0.01 ||
      typeof norm.showErrorBars === "boolean" ||
      Object.keys(norm.seriesColors || {}).length > 0 ||
      Object.keys(norm.seriesStyles || {}).length > 0
    );
  }

  function refreshChartOverrideBadges() {
    document.querySelectorAll(".chart-studio-btn[data-studio-chart]").forEach((btn) => {
      const ov = state.perChartStyles[btn.dataset.studioChart];
      const hasOv = hasNonDefaultChartOverride(ov);
      btn.classList.toggle("has-override", hasOv);
      btn.textContent = hasOv ? "⚙ Style ★ / Matplotlib" : "⚙ Style / Matplotlib";
    });

    document.querySelectorAll(".chart-sd-btn[data-sd-chart]").forEach((btn) => {
      const chartId = btn.dataset.sdChart;
      const entry = C.getRenderedSpec(chartId);
      const supported = Boolean(entry && specHasErrorBars(entry.rawSpec));
      btn.hidden = !supported;
      if (!supported) return;

      const tabKey = inferTabFromChartId(chartId);
      const tabDef = getTabSdDefault(tabKey);
      const ov = state.perChartStyles[chartId];
      const hasExplicit = Boolean(ov && typeof ov.showErrorBars === "boolean");
      const effective = hasExplicit ? ov.showErrorBars : tabDef;

      btn.classList.toggle("active", effective);
      btn.classList.toggle("is-override", hasExplicit);
      btn.setAttribute("aria-pressed", String(effective));
      btn.textContent = effective ? "± SD" : "± SD Off";
      btn.title = hasExplicit
        ? `± SD error bars ${effective ? "ON" : "OFF"} (this graph override — tab default: ${tabDef ? "ON" : "OFF"}). Click to toggle.`
        : `± SD error bars ${effective ? "ON" : "OFF"} (tab default). Click to toggle for this graph only.`;
    });
  }

  function toggleChartSd(chartId) {
    if (!chartId) return;
    const tabKey = inferTabFromChartId(chartId);
    const tabDef = getTabSdDefault(tabKey);
    const curEffective = getEffectiveSdForChart(chartId, tabKey);
    const nextVal = !curEffective;
    const nextOverride = nextVal === tabDef ? null : nextVal;
    const curOv = C.normalizeStyleOptions(state.perChartStyles[chartId] || {});
    curOv.showErrorBars = nextOverride;

    if (hasNonDefaultChartOverride(curOv)) {
      state.perChartStyles[chartId] = curOv;
    } else {
      delete state.perChartStyles[chartId];
    }

    if (state.studio.chartId === chartId && state.studio.draftStyle) {
      state.studio.draftStyle.showErrorBars = nextOverride;
      if ($("studio-show-sd")) {
        $("studio-show-sd").value =
          nextOverride === true ? "show" : nextOverride === false ? "hide" : "inherit";
      }
      renderStudioPreview();
    }

    persist();
    renderTabByKey(tabKey);
  }

  function getTraceDisplayColor(tr, idx, paletteKey) {
    const pal = C.getPaletteColors(paletteKey);
    const c = tr.line?.color || (Array.isArray(tr.marker?.color) ? tr.marker.color[0] : tr.marker?.color);
    if (typeof c === "string" && c.startsWith("#")) return c;
    return pal[idx % pal.length];
  }

  function extractStudioVariables(rawSpec, paletteKey) {
    const dataTraces = (rawSpec.traces || []).filter((tr) => {
      const name = String(tr.name || "");
      if (tr.hoverinfo === "skip" && name === "Highlighted") return false;
      if (tr.meta?.isFit || name.includes(" fit (") || name.startsWith("OLS Fit:")) return false;
      if (name.startsWith("Est. ") || name.startsWith("Probit EC50")) return false;
      return tr.type === "scatter" || tr.type === "bar";
    });

    const items = [];
    const seen = new Set();
    const barCount = dataTraces.filter((t) => t.type === "bar").length;

    dataTraces.forEach((tr, idx) => {
      if (tr.type === "bar" && barCount === 1 && Array.isArray(tr.meta?.concs)) {
        const pal = C.getPaletteColors(paletteKey);
        tr.meta.concs.forEach((c, ci) => {
          const vKey = String(c);
          if (seen.has(vKey)) return;
          seen.add(vKey);
          const lbl = Array.isArray(tr.x) && tr.x[ci] ? String(tr.x[ci]) : vKey;
          const rawC = Array.isArray(tr.marker?.color) ? tr.marker.color[ci] : tr.marker?.color;
          const defColor = typeof rawC === "string" && /^#[0-9a-fA-F]{6}$/.test(rawC) ? rawC : pal[ci % pal.length];
          items.push({ varKey: vKey, concKey: vKey, label: lbl, defaultColor: defColor });
        });
        return;
      }

      const name = String(tr.name || `Series ${idx + 1}`);
      const concKey = tr.meta && tr.meta.conc !== undefined ? String(tr.meta.conc) : "";
      const metaVarKey = tr.meta && tr.meta.varKey ? String(tr.meta.varKey) : "";
      const varKey = concKey || metaVarKey || name;
      if (seen.has(varKey)) return;
      seen.add(varKey);
      items.push({
        varKey,
        concKey,
        label: name,
        defaultColor: getTraceDisplayColor(tr, idx, paletteKey),
      });
    });

    return items;
  }

  function populateStudioSeriesPickers(rawSpec, effectiveStyle) {
    const container = $("studio-series-colors");
    const wrap = $("studio-series-colors-wrap");
    if (!container || !wrap || !rawSpec) return;

    const items = extractStudioVariables(rawSpec, effectiveStyle.palette);
    if (items.length === 0) {
      wrap.hidden = true;
      container.innerHTML = "";
      return;
    }

    const lineOpts = [
      ["", "Line: Default"],
      ["solid", "Solid (—)"],
      ["dash", "Dashed (- -)"],
      ["dot", "Dotted (···)"],
      ["dashdot", "Dash-Dot (-·-)"],
      ["none", "No Line"],
    ];
    const pointOpts = [
      ["", "Pt: Default"],
      ["auto", "Auto"],
      ["circle", "Circle ●"],
      ["square", "Square ■"],
      ["diamond", "Diamond ◆"],
      ["triangle-up", "Tri Up ▲"],
      ["triangle-down", "Tri Dn ▼"],
      ["cross", "Cross +"],
      ["x", "X ✕"],
      ["star", "Star ★"],
      ["circle-open", "Open ○"],
      ["none", "No Pt"],
    ];

    wrap.hidden = false;
    container.innerHTML = items
      .map((it) => {
        const vs = state.variableStyles[it.varKey] || (it.concKey && state.variableStyles[it.concKey]) || {};
        const curColor =
          vs.color ||
          effectiveStyle.seriesStyles?.[it.varKey]?.color ||
          effectiveStyle.seriesColors?.[it.varKey] ||
          it.defaultColor;
        const safeHex = /^#[0-9a-fA-F]{6}$/.test(curColor) ? curColor : "#0d9488";
        const curLine = vs.lineStyle || "";
        const curPoint = vs.pointStyle || "";
        const lineHtml = lineOpts
          .map(([val, text]) => `<option value="${val}" ${val === curLine ? "selected" : ""}>${text}</option>`)
          .join("");
        const pointHtml = pointOpts
          .map(([val, text]) => `<option value="${val}" ${val === curPoint ? "selected" : ""}>${text}</option>`)
          .join("");
        return `
          <div class="series-var-row" title="${escapeHtml(it.label)}">
            <input type="color" data-var-prop="color" data-var-key="${escapeHtml(it.varKey)}" data-conc-key="${escapeHtml(it.concKey)}" value="${safeHex}" aria-label="Color for ${escapeHtml(it.label)}" />
            <span class="series-var-label">${escapeHtml(it.label)}</span>
            <select class="series-var-select" data-var-prop="lineStyle" data-var-key="${escapeHtml(it.varKey)}" data-conc-key="${escapeHtml(it.concKey)}" aria-label="Line style for ${escapeHtml(it.label)}">${lineHtml}</select>
            <select class="series-var-select" data-var-prop="pointStyle" data-var-key="${escapeHtml(it.varKey)}" data-conc-key="${escapeHtml(it.concKey)}" aria-label="Point style for ${escapeHtml(it.label)}">${pointHtml}</select>
          </div>
        `;
      })
      .join("");
  }

  function syncStudioFormFromState(effectiveStyle) {
    const mpl = state.studio.mplOpts;
    const lw = Number(effectiveStyle.lineWidth ?? 2.2);
    const ps = Number(effectiveStyle.pointSize ?? 7);
    $("studio-palette").value = effectiveStyle.palette || "default";
    $("studio-line-style").value = effectiveStyle.lineStyle || "solid";
    $("studio-line-width").value = String(Math.min(8, Math.max(0.5, lw)));
    $("studio-line-width-num").value = String(Number(lw.toFixed(2)));
    $("studio-point-style").value = effectiveStyle.pointStyle || "auto";
    $("studio-point-size").value = String(Math.min(18, Math.max(2, ps)));
    $("studio-point-size-num").value = String(Number(ps.toFixed(2)));

    if (effectiveStyle.primaryColor) {
      $("studio-primary-color").value = effectiveStyle.primaryColor;
      $("studio-primary-color-hex").textContent = effectiveStyle.primaryColor;
    } else {
      $("studio-primary-color").value = "#0d9488";
      $("studio-primary-color-hex").textContent = "Auto";
    }

    $("studio-mpl-theme").value = mpl.theme || "classic";
    $("studio-mpl-figsize").value = mpl.figsize || "8x5";
    $("studio-mpl-dpi").value = String(mpl.dpi || 300);
    $("studio-mpl-legend").value = mpl.legendLoc || "best";
    $("studio-mpl-grid").checked = mpl.showGrid !== false;
    $("studio-title-input").value = mpl.title || "";
    $("studio-xlabel-input").value = mpl.xLabel || "";
    $("studio-ylabel-input").value = mpl.yLabel || "";
    if ($("studio-show-sd")) {
      $("studio-show-sd").value =
        effectiveStyle.showErrorBars === true
          ? "show"
          : effectiveStyle.showErrorBars === false
          ? "hide"
          : "inherit";
    }
  }

  function getStudioMergedStyle() {
    return C.mergeStyleOptions(state.studio.draftStyle, {}, state.variableStyles);
  }

  function renderStudioPreview() {
    const chartId = state.studio.chartId;
    if (!chartId || !MP) return;
    const entry = C.getRenderedSpec(chartId);
    if (!entry || !entry.rawSpec) return;

    const style = getStudioMergedStyle();
    const mplOpts = MP.normalizeMplOptions(state.studio.mplOpts);
    const previewSpec = MP.buildMatplotlibPreviewSpec(entry.rawSpec, style, mplOpts);
    const pyCode = MP.generatePythonScript(entry.rawSpec, style, mplOpts, entry.filePrefix || chartId);

    $("studio-code-preview").textContent = pyCode;

    const showPlot = state.studio.previewTab !== "python";
    $("studio-plot-wrap").hidden = !showPlot;
    $("studio-code-wrap").hidden = showPlot;

    if (showPlot && previewSpec && global.Plotly) {
      const plotEl = $("studio-plot-preview");
      requestAnimationFrame(() => {
        global.Plotly.react(plotEl, previewSpec.traces, previewSpec.layout, {
          responsive: true,
          displaylogo: false,
        });
      });
    }
  }

  function openChartStudio(chartId) {
    if (!chartId || !MP) return;
    const entry = C.getRenderedSpec(chartId);
    if (!entry || !entry.rawSpec) {
      toast("No plotted data in this graph yet — add entries first.");
      return;
    }
    const tabKey = inferTabFromChartId(chartId);
    const baseStyle = C.DEFAULT_CHART_STYLE;
    const override = state.perChartStyles[chartId] || {};
    const graphOnly = C.mergeStyleOptions(baseStyle, override);
    const effective = C.mergeStyleOptions(baseStyle, override, state.variableStyles);

    state.studio.chartId = chartId;
    state.studio.tabKey = tabKey;
    state.studio.previewTab = "preview";
    state.studio.draftStyle = graphOnly;
    state.studio.mplOpts = { ...MP.DEFAULT_MPL_OPTIONS };

    $("chart-studio-title").textContent = entry.rawSpec.title || "Graph Style & Matplotlib Studio";
    $("chart-studio-chart-id").textContent = `${tabKey.toUpperCase()} · ${chartId}`;
    $("studio-sync-live").checked = true;

    document.querySelectorAll("#studio-preview-tabs button").forEach((b) => {
      b.classList.toggle("active", b.dataset.studioView === "preview");
    });

    if ($("studio-sd-field")) {
      $("studio-sd-field").hidden = !specHasErrorBars(entry.rawSpec);
    }
    syncStudioFormFromState(effective);
    populateStudioSeriesPickers(entry.rawSpec, effective);
    openModal("chart-studio-modal");
    renderStudioPreview();
  }

  function initChartFullsizeButtons() {
    document.querySelectorAll(".chart-card").forEach((card) => {
      if (card.querySelector(".chart-card-bar")) return;
      const box = card.querySelector(".chart-box");
      const boxId = box ? box.id : "";
      const bar = document.createElement("div");
      bar.className = "chart-card-bar";

      if (boxId) {
        const sdBtn = document.createElement("button");
        sdBtn.type = "button";
        sdBtn.className = "btn btn-xs btn-ghost chart-sd-btn";
        sdBtn.dataset.sdChart = boxId;
        sdBtn.hidden = true;
        sdBtn.textContent = "± SD";
        sdBtn.setAttribute("aria-pressed", "true");
        sdBtn.addEventListener("click", () => toggleChartSd(boxId));
        bar.appendChild(sdBtn);
      }

      if (boxId && MP) {
        const studioBtn = document.createElement("button");
        studioBtn.type = "button";
        studioBtn.className = "btn btn-xs btn-ghost chart-studio-btn";
        studioBtn.dataset.studioChart = boxId;
        studioBtn.textContent = "⚙ Style / Matplotlib";
        studioBtn.title = "Customize colors/line/point & open Matplotlib export pop-up";
        studioBtn.addEventListener("click", () => openChartStudio(boxId));
        bar.appendChild(studioBtn);
      }

      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "btn btn-xs btn-ghost chart-expand-btn";
      btn.textContent = "⤢ Fullsize";
      btn.title = "Expand graph to fullsize";
      btn.setAttribute("aria-expanded", "false");
      btn.addEventListener("click", () => toggleChartFullsize(card));
      bar.appendChild(btn);
      card.insertBefore(bar, card.firstChild);
    });
  }

  function switchTab(tabName) {
    collapseExpandedChart();
    state.activeTab = tabName;
    if (!getActiveExp()) return;

    document.querySelectorAll(".tab-btn").forEach((btn) => {
      const isAct = btn.dataset.tab === tabName;
      btn.classList.toggle("active", isAct);
      btn.setAttribute("aria-selected", String(isAct));
    });
    document.querySelectorAll(".tab-panel").forEach((panel) => {
      panel.classList.toggle("active", panel.id === `panel-${tabName}`);
    });

    persist();

    requestAnimationFrame(() => {
      if (tabName === "od") renderOdTab();
      else if (tabName === "cellcount") renderCellCountTab();
      else if (tabName === "lemna") renderLemnaTab();
      else if (tabName === "daphnia") renderDaphniaTab();
      else if (tabName === "vibrio") renderVibrioTab();
      else if (tabName === "dilutions") renderDilutionsTab();
    });
  }

  async function openSaveFileFromBlob(file, fileHandle = null, knownPerm = null) {
    if (!file) return;
    try {
      const text = await file.text();
      const result = S.parseSaveFile(text);
      let openedId = null;
      let loadedCount = 0;
      let openedAsCopy = false;

      const prevActive = getActiveExp();
      if (prevActive) flushAutoSave(prevActive.id);

      for (const imp of result.experiments) {
        const existingIdx = state.workspace.experiments.findIndex((e) => e.id === imp.id);
        if (existingIdx >= 0) {
          const replace = confirm(
            `"${imp.name}" is already in your workspace.\n\nClick OK to reload/overwrite it from this save file, or Cancel to open it as a separate copy.`
          );
          if (replace) {
            state.workspace.experiments[existingIdx] = imp;
            openedId = imp.id;
          } else {
            imp.id = S.uid("exp");
            imp.name = `${imp.name} (Copy)`;
            state.workspace.experiments.push(imp);
            openedId = imp.id;
            openedAsCopy = true;
          }
        } else {
          state.workspace.experiments.push(imp);
          if (imp.id === result.preferredActiveId || openedId === null) {
            openedId = imp.id;
          }
        }
        loadedCount++;
      }

      if (loadedCount > 0 && openedId) {
        const isJsonFile = fileHandle && !/\.html?$/i.test(file.name || fileHandle.name || "");
        if (isJsonFile && !openedAsCopy) {
          const perm = knownPerm || (await S.queryHandlePermission(fileHandle, "readwrite"));
          const targets = result.type === "workspace" ? result.experiments.map((e) => e.id) : [openedId];
          for (const targetId of targets) {
            const binding = {
              expId: targetId,
              handle: fileHandle,
              fileName: file.name || fileHandle.name || "save.json",
              formatType: result.type === "workspace" ? "workspace" : "experiment",
              autoSave: true,
              perm,
              status: "saved",
              lastSavedAt: null,
              lastError: "",
            };
            fileBindings.set(targetId, binding);
            await S.saveFileHandleRecord(targetId, binding);
          }
        }

        state.workspace.activeExperimentId = openedId;
        syncChartSettingsFromExp(getActiveExp());
        state.odSelectedWavelength = null;
        state.odControlConc = null;
        state.ccControlConc = null;
        state.lemnaControlConc = null;
        state.daphniaControlConc = null;
        state.vibrioControlConc = null;
        state.vibrioContactMin = null;
        resetOdForm(false);
        resetCcForm(false);
        resetLemnaForm();
        resetDaphniaForm();
        resetVibrioForm();
        resetDilForm();
        persist();
        renderAll();
        if (!isJsonFile) hydrateFileBinding(openedId);

        const active = getActiveExp();
        const b = fileBindings.get(openedId);
        if (b && b.handle) {
          if (b.perm === "granted") {
            toast(`Opened "${active.name}" · Auto-save ON (${b.fileName})`);
          } else {
            toast(`Opened "${active.name}" · Click "Resume Auto-Save" to write back to ${b.fileName}`);
          }
        } else {
          toast(loadedCount === 1 ? `Opened "${active.name}"` : `Opened ${loadedCount} experiments`);
        }
      }
    } catch (err) {
      alert(`Could not open save file: ${err.message}`);
    }
  }

  // ==========================================================================
  // MODALS: EXPERIMENT CRUD & OD BATCH ENTRY
  // ==========================================================================

  function openModal(id) {
    $(id).classList.add("open");
  }

  function closeModal(id) {
    $(id).classList.remove("open");
  }

  function refreshDangerZoneCounts(exp) {
    if (!exp) return;
    const setBtn = (id, label, count) => {
      const btn = $(id);
      if (!btn) return;
      disarmButton(btn);
      btn.textContent = `${label} (${count})`;
      btn.disabled = count === 0;
    };
    setBtn("btn-od-clear", "Clear OD", exp.odEntries.length);
    setBtn("btn-cc-clear", "Clear Cell Counts", exp.cellCountEntries.length);
    setBtn("btn-lemna-clear", "Clear Lemna", exp.lemnaEntries.length);
    setBtn("btn-daphnia-clear", "Clear Daphnia", (exp.daphniaEntries || []).length);
    setBtn("btn-vibrio-clear", "Clear Vibrio", (exp.vibrioEntries || []).length);
    setBtn("btn-dil-clear", "Clear Dilutions", exp.dilutions.length);
  }

  function openExperimentModal(mode) {
    const exp = getActiveExp();
    if (mode === "edit" && !exp) return;

    $("exp-modal-mode").value = mode;
    const dangerZone = $("exp-danger-zone");
    dangerZone.open = false;
    ["btn-od-clear", "btn-cc-clear", "btn-lemna-clear", "btn-daphnia-clear", "btn-vibrio-clear", "btn-dil-clear", "btn-delete-exp"].forEach((id) => disarmButton($(id)));

    if (mode === "create") {
      $("exp-modal-title").textContent = "Create New Experiment";
      $("exp-modal-submit").textContent = "Create Experiment";
      $("exp-edit-danger-actions").hidden = true;
      dangerZone.hidden = true;
      $("exp-name-input").value = "";
      $("exp-pollutant-input").value = "";
      $("exp-organism-input").value = "Algae";
      $("exp-unit-input").value = "mg/L";
      $("exp-control-input").value = "0";
      $("exp-wl-input").value = "680";
    } else {
      $("exp-modal-title").textContent = "Experiment Settings";
      $("exp-modal-submit").textContent = "Save Changes";
      $("exp-edit-danger-actions").hidden = false;
      dangerZone.hidden = false;
      $("exp-name-input").value = exp.name;
      $("exp-pollutant-input").value = exp.meta.pollutant || "";
      $("exp-organism-input").value = exp.meta.organism || "";
      $("exp-unit-input").value = exp.meta.concUnit || "mg/L";
      $("exp-control-input").value = exp.meta.controlConc ?? 0;
      $("exp-wl-input").value = exp.meta.defaultWavelength ?? 680;
      refreshDangerZoneCounts(exp);
    }
    openModal("exp-modal");
    setTimeout(() => $("exp-name-input").focus(), 40);
  }

  function addBatchRow(concVal = "") {
    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td><input type="number" step="any" class="input input-mono batch-conc" value="${escapeHtml(concVal)}" placeholder="0" /></td>
      <td><input type="number" step="any" min="0" class="input input-mono batch-r1" placeholder="OD rep 1" /></td>
      <td><input type="number" step="any" min="0" class="input input-mono batch-r2" placeholder="OD rep 2" /></td>
      <td><input type="number" step="any" min="0" class="input input-mono batch-r3" placeholder="optional" /></td>
      <td><button type="button" class="btn btn-xs btn-ghost batch-rm-row">✕</button></td>
    `;
    tr.querySelector(".batch-rm-row").addEventListener("click", () => tr.remove());
    $("batch-rows-body").appendChild(tr);
  }

  function openBatchModal() {
    const exp = getActiveExp();
    if (!exp) return;

    $("batch-date").value = $("od-date").value || todayIso();
    $("batch-time").value = $("od-time").value || nowTimeHm();
    $("batch-wl").value = $("od-wavelength").value || exp.meta.defaultWavelength || 680;

    const existingConcs = Array.from(new Set(exp.odEntries.map((e) => Number(e.concentration)))).sort((a, b) => a - b);
    const seedConcs = existingConcs.length > 0 ? existingConcs : [0, 0.25, 0.5, 1, 2];

    const tbody = $("batch-rows-body");
    tbody.innerHTML = "";
    seedConcs.forEach((c) => addBatchRow(c));
    openModal("batch-modal");
  }

  // ==========================================================================
  // EVENT LISTENERS
  // ==========================================================================

  function bindEvents() {
    // Tabs
    document.querySelectorAll(".tab-btn").forEach((btn) => {
      btn.addEventListener("click", () => switchTab(btn.dataset.tab));
    });

    // Theme Toggle
    $("btn-theme-toggle").addEventListener("click", () => {
      const next = document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark";
      applyTheme(next);
      if (getActiveExp()) switchTab(state.activeTab);
    });

    // Experiment Dropdown
    $("experiment-select").addEventListener("change", (ev) => {
      if (!ev.target.value) return;
      const prevExp = getActiveExp();
      if (prevExp) flushAutoSave(prevExp.id);
      state.workspace.activeExperimentId = ev.target.value;
      syncChartSettingsFromExp(getActiveExp());
      state.odSelectedWavelength = null;
      state.odControlConc = null;
      state.ccControlConc = null;
      state.lemnaControlConc = null;
        state.daphniaControlConc = null;
        state.vibrioControlConc = null;
        state.vibrioContactMin = null;
      resetViewSelections();
      resetOdForm(false);
      resetCcForm(false);
      resetLemnaForm();
      resetDaphniaForm();
      resetVibrioForm();
      resetDilForm();
      persist();
      renderAll();
      hydrateFileBinding(getActiveExp()?.id);
      toast(`Switched to "${getActiveExp().name}"`);
    });

    // Empty state + Topbar New / Open / Save / Backup buttons
    $("btn-new-exp").addEventListener("click", () => openExperimentModal("create"));
    $("btn-empty-new").addEventListener("click", () => openExperimentModal("create"));
    $("btn-edit-exp").addEventListener("click", () => openExperimentModal("edit"));

    async function triggerOpenFile() {
      if (S.supportsFileHandles()) {
        try {
          const [handle] = await global.showOpenFilePicker({
            multiple: false,
            types: [
              {
                description: "Ecotoxicology Save Files (.json, .html)",
                accept: {
                  "application/json": [".json"],
                  "text/html": [".html", ".htm"],
                },
              },
            ],
          });
          if (!handle) return;
          const isJson = !/\.html?$/i.test(handle.name || "");
          let perm = "denied";
          if (isJson) {
            perm = await S.queryHandlePermission(handle, "readwrite");
            if (perm !== "granted") {
              perm = await S.requestHandlePermission(handle, "readwrite");
            }
          }
          const file = await handle.getFile();
          await openSaveFileFromBlob(file, isJson ? handle : null, perm);
          return;
        } catch (err) {
          if (err && err.name === "AbortError") return;
        }
      }
      $("import-file-input").click();
    }

    $("btn-open-save").addEventListener("click", triggerOpenFile);
    $("btn-empty-open").addEventListener("click", triggerOpenFile);

    $("import-file-input").addEventListener("change", (ev) => {
      const file = ev.target.files?.[0];
      if (file) openSaveFileFromBlob(file);
      ev.target.value = "";
    });

    $("btn-autosave-status")?.addEventListener("click", async () => {
      const exp = getActiveExp();
      if (!exp) return;
      const b = fileBindings.get(exp.id);
      if (!b || !b.handle) {
        const res = await linkSaveFileForExp(exp);
        if (res === false && S.supportsFileHandles()) {
          toast("Could not link save file");
        }
        return;
      }

      if (b.perm !== "granted") {
        b.perm = await S.requestHandlePermission(b.handle, "readwrite");
        if (b.perm === "granted") {
          b.autoSave = true;
          await S.saveFileHandleRecord(exp.id, b);
          await writeBindingNow(exp.id);
          toast(`Auto-save active → "${b.fileName}"`);
        } else {
          renderAutoSaveStatus();
          toast("Write permission denied");
        }
        return;
      }

      if (b.status === "error") {
        const ok = await writeBindingNow(exp.id);
        if (ok) toast(`Saved "${b.fileName}"`);
        return;
      }

      b.autoSave = !b.autoSave;
      await S.saveFileHandleRecord(exp.id, b);
      if (b.autoSave) {
        await writeBindingNow(exp.id);
        toast(`Auto-save ON → "${b.fileName}"`);
      } else {
        const t = autoSaveTimers.get(exp.id);
        if (t) {
          clearTimeout(t);
          autoSaveTimers.delete(exp.id);
        }
        renderAutoSaveStatus();
        toast(`Auto-save paused for "${b.fileName}"`);
      }
    });

    $("btn-save-exp").addEventListener("click", async () => {
      const exp = getActiveExp();
      if (!exp) return;
      saveChartSettingsToExp();
      const b = fileBindings.get(exp.id);
      if (b && b.handle) {
        if (b.perm !== "granted") {
          b.perm = await S.requestHandlePermission(b.handle, "readwrite");
        }
        if (b.perm === "granted") {
          b.autoSave = true;
          await S.saveFileHandleRecord(exp.id, b);
          const ok = await writeBindingNow(exp.id);
          if (ok) {
            toast(`Saved "${b.fileName}"`);
            return;
          }
        }
      } else if (S.supportsFileHandles()) {
        const res = await linkSaveFileForExp(exp);
        if (res === "aborted" || res === true) return;
      }
      const filename = `${slugify(exp.name)}.json`;
      S.downloadFile(filename, S.serializeExperimentSave(exp), "application/json");
      toast(`Saved "${filename}"`);
    });

    $("btn-export-html").addEventListener("click", async () => {
      const exp = getActiveExp();
      if (!exp) return;
      const btn = $("btn-export-html");
      const prevText = btn.textContent;
      btn.disabled = true;
      btn.textContent = "Exporting...";
      try {
        const filename = await Ecotox.Exporter.exportExperimentHTML(exp, {
          odControlConc: state.odControlConc,
          ccControlConc: state.ccControlConc,
          lemnaControlConc: state.lemnaControlConc,
          daphniaControlConc: state.daphniaControlConc,
          daphniaTimepoint: state.daphniaTimepoint,
          vibrioControlConc: state.vibrioControlConc,
          vibrioContactMin: state.vibrioContactMin,
          odTStart: $("od-t-start").value,
          odTEnd: $("od-t-end").value,
          ccTStart: $("cc-t-start").value,
          ccTEnd: $("cc-t-end").value,
          views: state.views,
          perChartStyles: state.perChartStyles,
          variableStyles: state.variableStyles,
        });
        toast(`Exported "${filename}"`);
      } catch (err) {
        console.error("HTML export failed:", err);
        alert(`HTML export failed: ${err.message}`);
      } finally {
        btn.disabled = !getActiveExp();
        btn.textContent = prevText;
      }
    });

    $("btn-export-json").addEventListener("click", () => {
      if (state.workspace.experiments.length === 0) return;
      const filename = `ecotox_aid_workspace_${todayIso()}.json`;
      S.downloadFile(filename, JSON.stringify(state.workspace, null, 2), "application/json");
      toast(`Backed up all experiments to ${filename}`);
    });

    // Drag & Drop .json save files anywhere on window
    let dragDepth = 0;
    window.addEventListener("dragenter", (ev) => {
      ev.preventDefault();
      dragDepth++;
      document.body.classList.add("drag-over");
    });
    window.addEventListener("dragover", (ev) => {
      ev.preventDefault();
    });
    window.addEventListener("dragleave", () => {
      dragDepth = Math.max(0, dragDepth - 1);
      if (dragDepth === 0) document.body.classList.remove("drag-over");
    });
    window.addEventListener("drop", async (ev) => {
      ev.preventDefault();
      dragDepth = 0;
      document.body.classList.remove("drag-over");
      const items = ev.dataTransfer?.items;
      const handlePromise =
        items && items[0] && typeof items[0].getAsFileSystemHandle === "function"
          ? items[0].getAsFileSystemHandle().catch(() => null)
          : null;
      let file = ev.dataTransfer?.files?.[0] || null;
      let handle = null;
      if (handlePromise) {
        const h = await handlePromise;
        if (h && h.kind === "file") {
          handle = h;
          if (!file) {
            try {
              file = await h.getFile();
            } catch {
              // ignore
            }
          }
        }
      }
      if (file) {
        const isJson = handle && !/\.html?$/i.test(file.name || handle.name || "");
        let perm = null;
        if (isJson) {
          perm = await S.queryHandlePermission(handle, "readwrite");
          if (perm !== "granted") {
            perm = await S.requestHandlePermission(handle, "readwrite");
          }
        }
        openSaveFileFromBlob(file, isJson ? handle : null, perm);
      }
    });

    // Experiment Create/Edit Form
    $("exp-modal-form").addEventListener("submit", (ev) => {
      ev.preventDefault();
      const mode = $("exp-modal-mode").value;
      const payload = {
        name: $("exp-name-input").value.trim(),
        pollutant: $("exp-pollutant-input").value.trim(),
        organism: $("exp-organism-input").value.trim(),
        concUnit: $("exp-unit-input").value.trim() || "mg/L",
        controlConc: Number($("exp-control-input").value) || 0,
        defaultWavelength: Number($("exp-wl-input").value) || 680,
      };
      if (!payload.name) return;

      if (mode === "create") {
        const created = S.createBlankExperiment(payload);
        state.workspace.experiments.push(created);
        state.workspace.activeExperimentId = created.id;
        syncChartSettingsFromExp(created);
        state.odSelectedWavelength = created.meta.defaultWavelength;
        state.odControlConc = created.meta.controlConc;
        state.ccControlConc = created.meta.controlConc;
        state.lemnaControlConc = created.meta.controlConc;
        resetViewSelections();
        resetOdForm(false);
        resetCcForm(false);
        resetLemnaForm();
        resetDaphniaForm();
        resetVibrioForm();
        resetDilForm();
        persist();
        renderAll();
        toast(`Created "${created.name}"`);
      } else {
        const exp = getActiveExp();
        if (!exp) return;
        exp.name = payload.name;
        exp.meta = {
          pollutant: payload.pollutant,
          organism: payload.organism,
          concUnit: payload.concUnit,
          controlConc: payload.controlConc,
          defaultWavelength: payload.defaultWavelength,
        };
        persist();
        renderAll();
        toast("Experiment settings updated");
      }
      closeModal("exp-modal");
    });

    $("btn-duplicate-exp").addEventListener("click", () => {
      const cur = getActiveExp();
      if (!cur) return;
      const copy = JSON.parse(JSON.stringify(cur));
      copy.id = S.uid("exp");
      copy.name = `${cur.name} (Copy)`;
      copy.createdAt = new Date().toISOString();
      copy.updatedAt = copy.createdAt;
      state.workspace.experiments.push(copy);
      state.workspace.activeExperimentId = copy.id;
      syncChartSettingsFromExp(copy);
      persist();
      renderAll();
      closeModal("exp-modal");
      toast(`Duplicated "${cur.name}"`);
    });

    $("btn-delete-exp").addEventListener("click", () => {
      const cur = getActiveExp();
      if (!cur) return;
      handleArmedClick($("btn-delete-exp"), "Click again to permanently delete", () => {
        if (!confirm(`Permanently delete experiment "${cur.name}" and all its measurements?`)) return;
        fileBindings.delete(cur.id);
        const delTimer = autoSaveTimers.get(cur.id);
        if (delTimer) {
          clearTimeout(delTimer);
          autoSaveTimers.delete(cur.id);
        }
        S.deleteFileHandleRecord(cur.id);
        state.workspace.experiments = state.workspace.experiments.filter((e) => e.id !== cur.id);
        state.workspace.activeExperimentId =
          state.workspace.experiments.length > 0 ? state.workspace.experiments[0].id : null;
        syncChartSettingsFromExp(getActiveExp());
        state.odSelectedWavelength = null;
        state.odControlConc = null;
        state.ccControlConc = null;
        state.lemnaControlConc = null;
        state.daphniaControlConc = null;
        state.vibrioControlConc = null;
        state.vibrioContactMin = null;
        resetViewSelections();
        resetOdForm(false);
        resetCcForm(false);
        resetLemnaForm();
        resetDaphniaForm();
        resetVibrioForm();
        resetDilForm();
        persist();
        renderAll();
        closeModal("exp-modal");
        toast("Experiment deleted");
      });
    });

    // Close modals via close buttons, backdrop, or Escape key
    document.querySelectorAll("[data-close-modal]").forEach((btn) => {
      btn.addEventListener("click", () => closeModal(btn.dataset.closeModal));
    });
    document.querySelectorAll(".modal-backdrop").forEach((backdrop) => {
      backdrop.addEventListener("click", (ev) => {
        if (ev.target === backdrop) backdrop.classList.remove("open");
      });
    });
    $("chart-fullscreen-backdrop").addEventListener("click", collapseExpandedChart);
    window.addEventListener("resize", () => {
      if (expandedChartCard) resizeChartCardPlot(expandedChartCard);
    });
    window.addEventListener("keydown", (ev) => {
      if (ev.key === "Escape") {
        if (expandedChartCard) collapseExpandedChart();
        document.querySelectorAll(".modal-backdrop.open").forEach((m) => m.classList.remove("open"));
      }
    });

    // ---------- OD TAB EVENTS ----------
    $("od-form").addEventListener("submit", (ev) => {
      ev.preventDefault();
      const exp = getActiveExp();
      if (!exp) return;
      const editId = $("od-edit-id").value;
      const entry = {
        id: editId || S.uid("od"),
        date: $("od-date").value,
        time: $("od-time").value,
        concentration: Number($("od-conc").value),
        value: Number($("od-value").value),
        wavelength: Number($("od-wavelength").value) || 680,
        label: $("od-label").value.trim(),
      };
      if (!entry.date || !entry.time || !Number.isFinite(entry.concentration) || !Number.isFinite(entry.value)) return;

      if (editId) {
        preserveIgnored(exp.odEntries, editId, entry);
        const idx = exp.odEntries.findIndex((e) => e.id === editId);
        if (idx >= 0) exp.odEntries[idx] = entry;
        toast("OD measurement updated");
      } else {
        exp.odEntries.push(entry);
        toast("OD measurement added");
      }
      state.odSelectedWavelength = entry.wavelength;
      resetOdForm(true);
      persist();
      renderExperimentHeader();
      renderOdTab();
      $("od-value").focus();
    });

    $("od-cancel-edit").addEventListener("click", () => {
      resetOdForm(true);
      renderOdEntriesList(getActiveExp());
    });

    $("od-entries-list").addEventListener("click", (ev) => {
      const editBtn = ev.target.closest("[data-od-edit]");
      const exp = getActiveExp();
      if (!exp || !editBtn) return;

      const item = exp.odEntries.find((e) => e.id === editBtn.dataset.odEdit);
      if (!item) return;
      $("od-edit-id").value = item.id;
      $("od-date").value = item.date;
      $("od-time").value = item.time;
      $("od-conc").value = item.concentration;
      $("od-value").value = item.value;
      $("od-wavelength").value = item.wavelength;
      $("od-label").value = item.label || "";
      $("od-form-title").textContent = "Edit OD Measurement";
      $("od-submit-btn").textContent = "Update Measurement";
      $("od-cancel-edit").hidden = false;
      $("od-delete-wrap").hidden = false;
      $("od-delete-wrap").open = false;
      disarmButton($("od-delete-btn"));
      renderOdEntriesList(exp);
    });

    $("od-delete-btn").addEventListener("click", () => {
      const exp = getActiveExp();
      const id = $("od-edit-id").value;
      if (!exp || !id) return;
      handleArmedClick($("od-delete-btn"), "Confirm Delete", () => {
        const idx = exp.odEntries.findIndex((e) => e.id === id);
        if (idx < 0) return;
        const removed = exp.odEntries[idx];
        exp.odEntries.splice(idx, 1);
        resetOdForm(true);
        persist();
        renderExperimentHeader();
        renderOdTab();
        toast("OD entry deleted", () => {
          exp.odEntries.splice(idx, 0, removed);
          persist();
          renderExperimentHeader();
          renderOdTab();
        });
      });
    });

    $("btn-od-clear").addEventListener("click", () => {
      const exp = getActiveExp();
      if (!exp || exp.odEntries.length === 0) return;
      handleArmedClick($("btn-od-clear"), `Confirm Clear OD (${exp.odEntries.length})`, () => {
        const snapshot = [...exp.odEntries];
        exp.odEntries = [];
        resetOdForm(true);
        persist();
        refreshDangerZoneCounts(exp);
        renderExperimentHeader();
        renderOdTab();
        toast(`Cleared ${snapshot.length} OD entries`, () => {
          exp.odEntries = snapshot;
          persist();
          refreshDangerZoneCounts(exp);
          renderExperimentHeader();
          renderOdTab();
        });
      });
    });

    $("od-filter-search").addEventListener("input", () => renderOdEntriesList(getActiveExp()));
    $("od-filter-conc").addEventListener("change", () => renderOdEntriesList(getActiveExp()));
    $("od-ctrl-wavelength").addEventListener("change", (ev) => {
      state.odSelectedWavelength = Number(ev.target.value);
      renderOdTab();
    });
    $("od-ctrl-conc").addEventListener("change", (ev) => {
      state.odControlConc = Number(ev.target.value);
      renderOdTab();
    });
    $("od-t-start").addEventListener("input", () => renderOdTab());
    $("od-t-end").addEventListener("input", () => renderOdTab());

    function bindManipDeck(prefix, tabKey, renderFn) {
      const view = state.views[tabKey];
      const chipsEl = $(`${prefix}-conc-chips`);
      if (chipsEl) {
        chipsEl.addEventListener("click", (ev) => {
          const resetBtn = ev.target.closest("[data-chip-reset]");
          if (resetBtn) {
            view.selectedConcs.clear();
            renderFn();
            return;
          }
          const chip = ev.target.closest("[data-chip-conc]");
          if (chip) toggleConcSelection(tabKey, chip.dataset.chipConc, renderFn);
        });
      }

      const modeEl = $(`${prefix}-filter-mode`);
      if (modeEl) {
        modeEl.addEventListener("click", (ev) => {
          const btn = ev.target.closest("button[data-mode]");
          if (!btn) return;
          view.filterMode = btn.dataset.mode;
          modeEl.querySelectorAll("button").forEach((b) => b.classList.toggle("active", b === btn));
          renderFn();
        });
      }

      const sdBtn = $(`${prefix}-toggle-sd`);
      if (sdBtn) {
        sdBtn.addEventListener("click", () => {
          view.showErrorBars = !view.showErrorBars;
          sdBtn.classList.toggle("active", view.showErrorBars);
          sdBtn.setAttribute("aria-pressed", String(view.showErrorBars));
          renderFn();
        });
      }

      const fitBtn = $(`${prefix}-toggle-fit`);
      if (fitBtn) {
        fitBtn.addEventListener("click", () => {
          view.showFitLines = !view.showFitLines;
          fitBtn.classList.toggle("active", view.showFitLines);
          fitBtn.setAttribute("aria-pressed", String(view.showFitLines));
          renderFn();
        });
      }

      const logBtn = $(`${prefix}-toggle-logx`);
      if (logBtn) {
        logBtn.addEventListener("click", () => {
          view.logX = !view.logX;
          logBtn.classList.toggle("active", view.logX);
          logBtn.setAttribute("aria-pressed", String(view.logX));
          renderFn();
        });
      }

      const icSel = $(`${prefix}-ic-target`);
      if (icSel) {
        icSel.addEventListener("change", (ev) => {
          view.icTarget = Number(ev.target.value) || 50;
          renderFn();
        });
      }

      const tableEl = $(`${prefix}-table-container`);
      if (tableEl) {
        tableEl.addEventListener("click", (ev) => {
          const tr = ev.target.closest("tr[data-conc-row]");
          if (tr) toggleConcSelection(tabKey, tr.dataset.concRow, renderFn);
        });
      }
    }

    bindManipDeck("od", "od", renderOdTab);
    bindManipDeck("cc", "cc", renderCellCountTab);
    bindManipDeck("lemna", "lemna", renderLemnaTab);

    $("od-table-tabs").addEventListener("click", (ev) => {
      const btn = ev.target.closest(".subtab-btn");
      if (!btn || !getActiveExp()) return;
      state.odTableTab = btn.dataset.table;
      document.querySelectorAll("#od-table-tabs .subtab-btn").forEach((b) => b.classList.toggle("active", b === btn));
      renderOdTable(state.lastOdAnalysis, getActiveExp().meta.concUnit || "");
    });

    $("btn-od-export-csv").addEventListener("click", () => {
      const exp = getActiveExp();
      const a = state.lastOdAnalysis;
      if (!exp || !a || a.kinetics.length === 0) return toast("No OD data to export");
      const headers = ["Date", "Time", "Elapsed_Hours", "Concentration", "Mean_OD", "SD_OD", "n", "Interval_Mu_h-1", "Interval_Inhibition_Pct"];
      const rows = a.kinetics.map((r) => [
        r.date,
        r.time,
        r.elapsedHours.toFixed(4),
        r.concentration,
        r.meanVal.toFixed(5),
        r.stdVal.toFixed(6),
        r.n,
        r.intervalMu !== null ? r.intervalMu.toFixed(6) : "",
        r.intervalInhibition !== null ? r.intervalInhibition.toFixed(3) : "",
      ]);
      S.downloadFile(`${slugify(exp.name)}_od_kinetics.csv`, S.toCSV(headers, rows), "text/csv");
      toast("Exported OD kinetics CSV");
    });

    $("btn-od-batch").addEventListener("click", openBatchModal);
    $("btn-batch-add-row").addEventListener("click", () => addBatchRow(""));
    $("batch-modal-form").addEventListener("submit", (ev) => {
      ev.preventDefault();
      const exp = getActiveExp();
      if (!exp) return;
      const date = $("batch-date").value;
      const time = $("batch-time").value;
      const wavelength = Number($("batch-wl").value) || 680;
      let count = 0;

      document.querySelectorAll("#batch-rows-body tr").forEach((tr) => {
        const concRaw = tr.querySelector(".batch-conc").value;
        if (concRaw === "") return;
        const concentration = Number(concRaw);
        if (!Number.isFinite(concentration)) return;

        [".batch-r1", ".batch-r2", ".batch-r3"].forEach((cls, idx) => {
          const valRaw = tr.querySelector(cls).value;
          if (valRaw === "") return;
          const value = Number(valRaw);
          if (!Number.isFinite(value)) return;
          exp.odEntries.push({
            id: S.uid("od"),
            date,
            time,
            concentration,
            wavelength,
            value,
            label: `Rep ${idx + 1}`,
          });
          count++;
        });
      });

      if (count === 0) return toast("No values entered in batch");
      state.odSelectedWavelength = wavelength;
      persist();
      renderExperimentHeader();
      renderOdTab();
      closeModal("batch-modal");
      toast(`Added ${count} OD measurements`);
    });

    // ---------- CELL COUNT TAB EVENTS ----------
    $("cc-mode-toggle").addEventListener("click", (ev) => {
      const btn = ev.target.closest("button[data-mode]");
      if (!btn) return;
      state.ccInputMode = btn.dataset.mode;
      updateCellCountModeUI();
    });

    ["cc-cells-expr", "cc-squares", "cc-dilution", "cc-chamber-factor", "cc-volume-ul", "cc-direct-val"].forEach((id) => {
      $(id).addEventListener("input", updateCellCountPreview);
      $(id).addEventListener("change", updateCellCountPreview);
    });

    $("cc-form").addEventListener("submit", (ev) => {
      ev.preventDefault();
      const exp = getActiveExp();
      if (!exp) return;
      const editId = $("cc-edit-id").value;
      const date = $("cc-date").value;
      const time = $("cc-time").value;
      const concentration = Number($("cc-conc").value);
      const sampleId = $("cc-sample-id").value.trim();

      if (!date || !time || !Number.isFinite(concentration)) return;

      let entry;
      if (state.ccInputMode === "chamber") {
        const expr = $("cc-cells-expr").value.trim();
        const cellsCounted = M.parseSumExpression(expr);
        const smallSquares = Number($("cc-squares").value);
        const dilutionFactor = Number($("cc-dilution").value) || 1;
        const chamberFactor = Number($("cc-chamber-factor").value) || 4e6;
        const volumeUl = Number($("cc-volume-ul").value) || 1000;

        if (!Number.isFinite(cellsCounted) || !Number.isFinite(smallSquares) || smallSquares <= 0) {
          toast("Enter valid cell count (e.g. 18+14+19+20) and squares > 0");
          return;
        }
        const { cellsPerMl, totalCells } = M.calculateCellCount({
          cellsCounted,
          smallSquares,
          dilutionFactor,
          volumeUl,
          chamberFactor,
        });
        entry = {
          id: editId || S.uid("cc"),
          date,
          time,
          concentration,
          sampleId,
          inputMode: "chamber",
          cellsCountedExpr: expr,
          cellsCounted,
          smallSquares,
          dilutionFactor,
          chamberFactor,
          volumeUl,
          cellsPerMl,
          totalCells,
        };
      } else {
        const cellsPerMl = Number($("cc-direct-val").value);
        if (!Number.isFinite(cellsPerMl) || cellsPerMl < 0) {
          toast("Enter a valid cell density (cells/mL)");
          return;
        }
        entry = {
          id: editId || S.uid("cc"),
          date,
          time,
          concentration,
          sampleId,
          inputMode: "direct",
          cellsCountedExpr: "",
          cellsCounted: null,
          smallSquares: null,
          dilutionFactor: 1,
          chamberFactor: 4e6,
          volumeUl: 1000,
          cellsPerMl,
          totalCells: cellsPerMl,
        };
      }

      if (editId) {
        preserveIgnored(exp.cellCountEntries, editId, entry);
        const idx = exp.cellCountEntries.findIndex((e) => e.id === editId);
        if (idx >= 0) exp.cellCountEntries[idx] = entry;
        toast("Cell count updated");
      } else {
        exp.cellCountEntries.push(entry);
        toast("Cell count added");
      }

      resetCcForm(true);
      persist();
      renderExperimentHeader();
      renderCellCountTab();
    });

    $("cc-cancel-edit").addEventListener("click", () => {
      resetCcForm(true);
      renderCcEntriesList(getActiveExp());
    });

    $("cc-entries-list").addEventListener("click", (ev) => {
      const editBtn = ev.target.closest("[data-cc-edit]");
      const exp = getActiveExp();
      if (!exp || !editBtn) return;

      const item = exp.cellCountEntries.find((e) => e.id === editBtn.dataset.ccEdit);
      if (!item) return;
      $("cc-edit-id").value = item.id;
      $("cc-date").value = item.date;
      $("cc-time").value = item.time;
      $("cc-conc").value = item.concentration;
      $("cc-sample-id").value = item.sampleId || "";
      state.ccInputMode = item.inputMode === "direct" ? "direct" : "chamber";
      updateCellCountModeUI();
      if (state.ccInputMode === "chamber") {
        $("cc-cells-expr").value = item.cellsCountedExpr || String(item.cellsCounted ?? "");
        $("cc-squares").value = item.smallSquares || 64;
        $("cc-dilution").value = item.dilutionFactor || 1;
        $("cc-chamber-factor").value = String(item.chamberFactor || 4000000);
        $("cc-volume-ul").value = item.volumeUl ?? 1000;
      } else {
        $("cc-direct-val").value = item.cellsPerMl;
      }
      $("cc-form-title").textContent = "Edit Cell Count";
      $("cc-submit-btn").textContent = "Update Cell Count";
      $("cc-cancel-edit").hidden = false;
      $("cc-delete-wrap").hidden = false;
      $("cc-delete-wrap").open = false;
      disarmButton($("cc-delete-btn"));
      updateCellCountPreview();
      renderCcEntriesList(exp);
    });

    $("cc-delete-btn").addEventListener("click", () => {
      const exp = getActiveExp();
      const id = $("cc-edit-id").value;
      if (!exp || !id) return;
      handleArmedClick($("cc-delete-btn"), "Confirm Delete", () => {
        const idx = exp.cellCountEntries.findIndex((e) => e.id === id);
        if (idx < 0) return;
        const removed = exp.cellCountEntries[idx];
        exp.cellCountEntries.splice(idx, 1);
        resetCcForm(true);
        persist();
        renderExperimentHeader();
        renderCellCountTab();
        toast("Cell count deleted", () => {
          exp.cellCountEntries.splice(idx, 0, removed);
          persist();
          renderExperimentHeader();
          renderCellCountTab();
        });
      });
    });

    $("btn-cc-clear").addEventListener("click", () => {
      const exp = getActiveExp();
      if (!exp || exp.cellCountEntries.length === 0) return;
      handleArmedClick($("btn-cc-clear"), `Confirm Clear (${exp.cellCountEntries.length})`, () => {
        const snapshot = [...exp.cellCountEntries];
        exp.cellCountEntries = [];
        resetCcForm(true);
        persist();
        refreshDangerZoneCounts(exp);
        renderExperimentHeader();
        renderCellCountTab();
        toast(`Cleared ${snapshot.length} cell count entries`, () => {
          exp.cellCountEntries = snapshot;
          persist();
          refreshDangerZoneCounts(exp);
          renderExperimentHeader();
          renderCellCountTab();
        });
      });
    });

    $("cc-filter-search").addEventListener("input", () => renderCcEntriesList(getActiveExp()));
    $("cc-filter-conc").addEventListener("change", () => renderCcEntriesList(getActiveExp()));
    $("cc-ctrl-conc").addEventListener("change", (ev) => {
      state.ccControlConc = Number(ev.target.value);
      renderCellCountTab();
    });
    $("cc-t-start").addEventListener("input", () => renderCellCountTab());
    $("cc-t-end").addEventListener("input", () => renderCellCountTab());

    $("cc-table-tabs").addEventListener("click", (ev) => {
      const btn = ev.target.closest(".subtab-btn");
      if (!btn || !getActiveExp()) return;
      state.ccTableTab = btn.dataset.table;
      document.querySelectorAll("#cc-table-tabs .subtab-btn").forEach((b) => b.classList.toggle("active", b === btn));
      renderCcTable(state.lastCcAnalysis, getActiveExp().meta.concUnit || "");
    });

    $("inoc-source").addEventListener("change", (ev) => {
      const val = ev.target.value;
      const exp = getActiveExp();
      if (!exp) return;
      const activeCc = exp.cellCountEntries.filter((e) => !e.ignored);
      if (val === "avg_all" && activeCc.length > 0) {
        const avg = M.mean(activeCc.map((e) => Number(e.cellsPerMl)).filter(Number.isFinite));
        $("inoc-c1").value = Math.round(avg);
      } else if (val !== "custom") {
        const found = activeCc.find((e) => e.id === val);
        if (found) $("inoc-c1").value = Math.round(found.cellsPerMl);
      }
      renderInoculationResult();
    });
    ["inoc-c1", "inoc-c2", "inoc-v2"].forEach((id) => {
      $(id).addEventListener("input", () => {
        if (id === "inoc-c1") $("inoc-source").value = "custom";
        renderInoculationResult();
      });
    });

    $("btn-cc-export-csv").addEventListener("click", () => {
      const exp = getActiveExp();
      const a = state.lastCcAnalysis;
      if (!exp || !a || a.kinetics.length === 0) return toast("No cell count data to export");
      const headers = ["Date", "Time", "Elapsed_Hours", "Concentration", "Mean_Cells_per_mL", "SD", "n", "Interval_Mu_h-1", "Interval_Inhibition_Pct"];
      const rows = a.kinetics.map((r) => [
        r.date,
        r.time,
        r.elapsedHours.toFixed(4),
        r.concentration,
        r.meanVal.toFixed(2),
        r.stdVal.toFixed(2),
        r.n,
        r.intervalMu !== null ? r.intervalMu.toFixed(6) : "",
        r.intervalInhibition !== null ? r.intervalInhibition.toFixed(3) : "",
      ]);
      S.downloadFile(`${slugify(exp.name)}_cell_count_kinetics.csv`, S.toCSV(headers, rows), "text/csv");
      toast("Exported Cell Count CSV");
    });

    // ---------- LEMNA TAB EVENTS ----------
    $("lemna-form").addEventListener("submit", (ev) => {
      ev.preventDefault();
      const exp = getActiveExp();
      if (!exp) return;
      const editId = $("lemna-edit-id").value;
      const entry = {
        id: editId || S.uid("lm"),
        dilution: Number($("lemna-conc").value),
        tHours: Number($("lemna-hours").value) || 168,
        n0A: Number($("lemna-n0-a").value),
        ntA: Number($("lemna-nt-a").value),
        n0B: $("lemna-n0-b").value !== "" ? Number($("lemna-n0-b").value) : null,
        ntB: $("lemna-nt-b").value !== "" ? Number($("lemna-nt-b").value) : null,
        notes: $("lemna-notes").value.trim(),
      };
      if (!Number.isFinite(entry.dilution) || !Number.isFinite(entry.n0A) || !Number.isFinite(entry.ntA)) return;

      if (editId) {
        preserveIgnored(exp.lemnaEntries, editId, entry);
        const idx = exp.lemnaEntries.findIndex((e) => e.id === editId);
        if (idx >= 0) exp.lemnaEntries[idx] = entry;
        toast("Lemna sample updated");
      } else {
        exp.lemnaEntries.push(entry);
        toast("Lemna sample added");
      }
      resetLemnaForm();
      persist();
      renderExperimentHeader();
      renderLemnaTab();
    });

    $("lemna-cancel-edit").addEventListener("click", () => {
      resetLemnaForm();
      renderLemnaTab();
    });

    $("lemna-entries-list").addEventListener("click", (ev) => {
      const editBtn = ev.target.closest("[data-lemna-edit]");
      const exp = getActiveExp();
      if (!exp || !editBtn) return;

      const item = exp.lemnaEntries.find((e) => e.id === editBtn.dataset.lemnaEdit);
      if (!item) return;
      $("lemna-edit-id").value = item.id;
      $("lemna-conc").value = item.dilution;
      $("lemna-hours").value = item.tHours;
      $("lemna-n0-a").value = item.n0A;
      $("lemna-nt-a").value = item.ntA;
      $("lemna-n0-b").value = item.n0B ?? "";
      $("lemna-nt-b").value = item.ntB ?? "";
      $("lemna-notes").value = item.notes || "";
      $("lemna-form-title").textContent = "Edit Lemna Sample";
      $("lemna-submit-btn").textContent = "Update Sample";
      $("lemna-cancel-edit").hidden = false;
      $("lemna-delete-wrap").hidden = false;
      $("lemna-delete-wrap").open = false;
      disarmButton($("lemna-delete-btn"));
      renderLemnaTab();
    });

    $("lemna-delete-btn").addEventListener("click", () => {
      const exp = getActiveExp();
      const id = $("lemna-edit-id").value;
      if (!exp || !id) return;
      handleArmedClick($("lemna-delete-btn"), "Confirm Delete", () => {
        const idx = exp.lemnaEntries.findIndex((e) => e.id === id);
        if (idx < 0) return;
        const removed = exp.lemnaEntries[idx];
        exp.lemnaEntries.splice(idx, 1);
        resetLemnaForm();
        persist();
        renderExperimentHeader();
        renderLemnaTab();
        toast("Lemna sample deleted", () => {
          exp.lemnaEntries.splice(idx, 0, removed);
          persist();
          renderExperimentHeader();
          renderLemnaTab();
        });
      });
    });

    $("btn-lemna-clear").addEventListener("click", () => {
      const exp = getActiveExp();
      if (!exp || exp.lemnaEntries.length === 0) return;
      handleArmedClick($("btn-lemna-clear"), `Confirm Clear (${exp.lemnaEntries.length})`, () => {
        const snapshot = [...exp.lemnaEntries];
        exp.lemnaEntries = [];
        resetLemnaForm();
        persist();
        refreshDangerZoneCounts(exp);
        renderExperimentHeader();
        renderLemnaTab();
        toast(`Cleared ${snapshot.length} Lemna samples`, () => {
          exp.lemnaEntries = snapshot;
          persist();
          refreshDangerZoneCounts(exp);
          renderExperimentHeader();
          renderLemnaTab();
        });
      });
    });

    $("lemna-ctrl-conc").addEventListener("change", (ev) => {
      state.lemnaControlConc = Number(ev.target.value);
      renderLemnaTab();
    });

    $("btn-lemna-export-csv").addEventListener("click", () => {
      const exp = getActiveExp();
      const a = state.lastLemnaAnalysis;
      if (!exp || !a || a.rows.length === 0) return toast("No Lemna data to export");
      const headers = ["Dilution", "Is_Control", "t_hours", "a_Day0", "a_Final", "b_Day0", "b_Final", "AVG_Day0", "AVG_Final", "Mu_h-1", "Hemmung_Pct"];
      const rows = a.rows.map((r) => [
        r.dilution,
        r.isControl,
        r.tHours,
        r.n0A,
        r.ntA,
        r.n0B ?? "",
        r.ntB ?? "",
        r.avgN0,
        r.avgNt,
        r.mu !== null ? r.mu.toFixed(6) : "",
        r.inhibition !== null ? r.inhibition.toFixed(3) : "",
      ]);
      S.downloadFile(`${slugify(exp.name)}_lemna.csv`, S.toCSV(headers, rows), "text/csv");
      toast("Exported Lemna CSV");
    });

    // ---------- DILUTIONS & NOTES EVENTS ----------
    $("dil-total").addEventListener("input", updateDilutionMediumAuto);
    $("dil-tox-vol").addEventListener("input", updateDilutionMediumAuto);

    $("dil-form").addEventListener("submit", (ev) => {
      ev.preventDefault();
      const exp = getActiveExp();
      if (!exp) return;
      const editId = $("dil-edit-id").value;
      const conc = Number($("dil-conc").value);
      const total = Number($("dil-total").value);
      const tox = Number($("dil-tox-vol").value);
      const med = Math.max(0, total - tox);
      if (!Number.isFinite(conc) || !Number.isFinite(total) || !Number.isFinite(tox)) return;

      const entry = {
        id: editId || S.uid("dil"),
        concentration: conc,
        mediumMl: med,
        toxicantMl: tox,
        mediumName: $("dil-med-name").value.trim() || "Medium",
        toxicantName: $("dil-tox-name").value.trim() || "Toxicant",
      };
      if (editId) {
        preserveIgnored(exp.dilutions, editId, entry);
        const idx = exp.dilutions.findIndex((d) => d.id === editId);
        if (idx >= 0) exp.dilutions[idx] = entry;
        toast("Dilution step updated");
      } else {
        exp.dilutions.push(entry);
        toast("Dilution step added");
      }
      resetDilForm();
      persist();
      renderExperimentHeader();
      renderDilutionsTab();
    });

    $("dil-cancel-edit").addEventListener("click", () => {
      resetDilForm();
      renderDilutionsTab();
    });

    $("btn-dil-daphnia").addEventListener("click", () => {
      const presetKey = $("dil-preset-select")?.value || "daphnia";
      applyDilutionPreset(presetKey);
    });

    $("dil-entries-list").addEventListener("click", (ev) => {
      const editBtn = ev.target.closest("[data-dil-edit]");
      const exp = getActiveExp();
      if (!editBtn || !exp) return;
      const item = exp.dilutions.find((d) => d.id === editBtn.dataset.dilEdit);
      if (!item) return;
      $("dil-edit-id").value = item.id;
      $("dil-conc").value = item.concentration;
      $("dil-total").value = Number((Number(item.mediumMl) + Number(item.toxicantMl)).toFixed(4));
      $("dil-tox-vol").value = item.toxicantMl;
      $("dil-med-vol").value = item.mediumMl;
      $("dil-med-name").value = item.mediumName || "Medium";
      $("dil-tox-name").value = item.toxicantName || "Toxicant";
      $("dil-form-title").textContent = "Edit Dilution Step";
      $("dil-submit-btn").textContent = "Update Dilution Row";
      $("dil-cancel-edit").hidden = false;
      $("dil-delete-wrap").hidden = false;
      $("dil-delete-wrap").open = false;
      disarmButton($("dil-delete-btn"));
      renderDilutionsTab();
    });

    $("dil-delete-btn").addEventListener("click", () => {
      const exp = getActiveExp();
      const id = $("dil-edit-id").value;
      if (!exp || !id) return;
      handleArmedClick($("dil-delete-btn"), "Confirm Delete", () => {
        const idx = exp.dilutions.findIndex((d) => d.id === id);
        if (idx < 0) return;
        const removed = exp.dilutions[idx];
        exp.dilutions.splice(idx, 1);
        resetDilForm();
        persist();
        renderExperimentHeader();
        renderDilutionsTab();
        toast("Dilution step deleted", () => {
          exp.dilutions.splice(idx, 0, removed);
          persist();
          renderExperimentHeader();
          renderDilutionsTab();
        });
      });
    });

    $("btn-dil-clear").addEventListener("click", () => {
      const exp = getActiveExp();
      if (!exp || exp.dilutions.length === 0) return;
      handleArmedClick($("btn-dil-clear"), `Confirm Clear (${exp.dilutions.length})`, () => {
        const snapshot = [...exp.dilutions];
        exp.dilutions = [];
        resetDilForm();
        persist();
        refreshDangerZoneCounts(exp);
        renderExperimentHeader();
        renderDilutionsTab();
        toast(`Cleared ${snapshot.length} dilution steps`, () => {
          exp.dilutions = snapshot;
          persist();
          refreshDangerZoneCounts(exp);
          renderExperimentHeader();
          renderDilutionsTab();
        });
      });
    });

    $("btn-dil-export-csv").addEventListener("click", () => {
      const exp = getActiveExp();
      const activeDil = (exp?.dilutions || []).filter((d) => !d.ignored);
      if (!exp || activeDil.length === 0) return toast("No dilutions to export");
      const sorted = [...activeDil].sort((a, b) => Number(a.concentration) - Number(b.concentration));
      const headers = ["Concentration", "Medium_Name", "Medium_mL", "Toxicant_Name", "Toxicant_mL", "Total_mL"];
      const rows = sorted.map((d) => [
        d.concentration,
        d.mediumName || "Medium",
        d.mediumMl,
        d.toxicantName || "Toxicant",
        d.toxicantMl,
        Number(d.mediumMl) + Number(d.toxicantMl),
      ]);
      S.downloadFile(`${slugify(exp.name)}_dilutions.csv`, S.toCSV(headers, rows), "text/csv");
      toast("Exported Dilutions CSV");
    });

    let notesTimer = null;
    $("exp-notes-textarea").addEventListener("input", (ev) => {
      const exp = getActiveExp();
      if (!exp) return;
      exp.notes = ev.target.value;
      $("notes-save-status").textContent = "Saving...";
      clearTimeout(notesTimer);
      notesTimer = setTimeout(() => {
        persist();
        $("notes-save-status").textContent = "Saved locally";
      }, 300);
    });

    // ---------- Daphnia & Probit Events ----------
    $("daphnia-form").addEventListener("submit", (ev) => {
      ev.preventDefault();
      const exp = getActiveExp();
      if (!exp) return;
      if (!Array.isArray(exp.daphniaEntries)) exp.daphniaEntries = [];
      const editId = $("daphnia-edit-id").value;
      const conc = Number($("daphnia-conc").value);
      const totalAnimals = Number($("daphnia-total").value);
      const imm24Raw = $("daphnia-immob-24").value.trim();
      const imm48Raw = $("daphnia-immob-48").value.trim();
      if (!Number.isFinite(conc) || !Number.isFinite(totalAnimals) || totalAnimals <= 0) return;
      if (imm24Raw === "" && imm48Raw === "") {
        return toast("Enter at least 24 h or 48 h immobilized count");
      }
      const entry = {
        id: editId || S.uid("daph"),
        concentration: conc,
        totalAnimals,
        immob24: imm24Raw === "" ? null : Math.min(totalAnimals, Math.max(0, Number(imm24Raw))),
        immob48: imm48Raw === "" ? null : Math.min(totalAnimals, Math.max(0, Number(imm48Raw))),
        notes: $("daphnia-notes").value.trim(),
      };
      if (editId) {
        preserveIgnored(exp.daphniaEntries, editId, entry);
        const idx = exp.daphniaEntries.findIndex((e) => e.id === editId);
        if (idx >= 0) exp.daphniaEntries[idx] = entry;
        toast("Daphnia entry updated");
      } else {
        exp.daphniaEntries.push(entry);
        toast("Daphnia observation added");
      }
      resetDaphniaForm();
      persist();
      renderExperimentHeader();
      renderDaphniaTab();
    });

    $("daphnia-cancel-edit").addEventListener("click", () => {
      resetDaphniaForm();
      renderDaphniaTab();
    });

    $("daphnia-entries-list").addEventListener("click", (ev) => {
      const editBtn = ev.target.closest("[data-daphnia-edit]");
      const exp = getActiveExp();
      if (!exp || !editBtn) return;
      const item = (exp.daphniaEntries || []).find((e) => e.id === editBtn.dataset.daphniaEdit);
      if (!item) return;
      $("daphnia-edit-id").value = item.id;
      $("daphnia-conc").value = item.concentration;
      $("daphnia-total").value = item.totalAnimals;
      $("daphnia-immob-24").value = item.immob24 ?? "";
      $("daphnia-immob-48").value = item.immob48 ?? "";
      $("daphnia-notes").value = item.notes || "";
      $("daphnia-form-title").textContent = "Edit Daphnia Observation";
      $("daphnia-submit-btn").textContent = "Update Observation";
      $("daphnia-cancel-edit").hidden = false;
      $("daphnia-delete-wrap").hidden = false;
      $("daphnia-delete-wrap").open = false;
      disarmButton($("daphnia-delete-btn"));
      renderDaphniaTab();
    });

    $("daphnia-delete-btn").addEventListener("click", () => {
      const exp = getActiveExp();
      const id = $("daphnia-edit-id").value;
      if (!exp || !id) return;
      handleArmedClick($("daphnia-delete-btn"), "Confirm Delete", () => {
        const idx = exp.daphniaEntries.findIndex((e) => e.id === id);
        if (idx < 0) return;
        const removed = exp.daphniaEntries[idx];
        exp.daphniaEntries.splice(idx, 1);
        resetDaphniaForm();
        persist();
        renderExperimentHeader();
        renderDaphniaTab();
        toast("Daphnia observation deleted", () => {
          exp.daphniaEntries.splice(idx, 0, removed);
          persist();
          renderExperimentHeader();
          renderDaphniaTab();
        });
      });
    });

    $("btn-daphnia-clear").addEventListener("click", () => {
      const exp = getActiveExp();
      if (!exp || !exp.daphniaEntries || exp.daphniaEntries.length === 0) return;
      handleArmedClick($("btn-daphnia-clear"), `Confirm Clear (${exp.daphniaEntries.length})`, () => {
        const snapshot = [...exp.daphniaEntries];
        exp.daphniaEntries = [];
        resetDaphniaForm();
        persist();
        refreshDangerZoneCounts(exp);
        renderExperimentHeader();
        renderDaphniaTab();
        toast(`Cleared ${snapshot.length} Daphnia entries`, () => {
          exp.daphniaEntries = snapshot;
          persist();
          refreshDangerZoneCounts(exp);
          renderExperimentHeader();
          renderDaphniaTab();
        });
      });
    });

    $("daphnia-ctrl-conc").addEventListener("change", (ev) => {
      state.daphniaControlConc = Number(ev.target.value);
      renderDaphniaTab();
    });
    $("daphnia-timepoint").addEventListener("change", (ev) => {
      state.daphniaTimepoint = ev.target.value === "24h" ? "24h" : "48h";
      renderDaphniaTab();
    });
    $("daphnia-ec-target").addEventListener("change", (ev) => {
      state.views.daphnia.targetPct = Number(ev.target.value) || 50;
      renderDaphniaTab();
    });
    $("daphnia-conc-chips").addEventListener("click", (ev) => {
      const reset = ev.target.closest("[data-chip-reset]");
      if (reset) {
        state.views.daphnia.selectedConcs.clear();
        renderDaphniaTab();
        return;
      }
      const chip = ev.target.closest("[data-chip-conc]");
      if (chip) toggleConcSelection("daphnia", chip.dataset.chipConc, renderDaphniaTab);
    });
    $("daphnia-filter-mode").addEventListener("click", (ev) => {
      const btn = ev.target.closest("[data-mode]");
      if (!btn) return;
      state.views.daphnia.filterMode = btn.dataset.mode;
      $("daphnia-filter-mode").querySelectorAll("button").forEach((b) => b.classList.toggle("active", b === btn));
      renderDaphniaTab();
    });
    $("daphnia-toggle-abbott").addEventListener("click", () => {
      state.views.daphnia.useAbbott = !state.views.daphnia.useAbbott;
      $("daphnia-toggle-abbott").classList.toggle("active", state.views.daphnia.useAbbott);
      $("daphnia-toggle-abbott").setAttribute("aria-pressed", String(state.views.daphnia.useAbbott));
      renderDaphniaTab();
    });
    $("daphnia-toggle-logx").addEventListener("click", () => {
      state.views.daphnia.logX = !state.views.daphnia.logX;
      $("daphnia-toggle-logx").classList.toggle("active", state.views.daphnia.logX);
      $("daphnia-toggle-logx").setAttribute("aria-pressed", String(state.views.daphnia.logX));
      renderDaphniaTab();
    });
    $("daphnia-table-container").addEventListener("click", (ev) => {
      const tr = ev.target.closest("tr[data-conc-row]");
      if (tr) toggleConcSelection("daphnia", tr.dataset.concRow, renderDaphniaTab);
    });
    $("btn-daphnia-export-csv").addEventListener("click", () => {
      const exp = getActiveExp();
      const a = state.lastDaphniaAnalysis;
      if (!exp || !a || a.rows.length === 0) return toast("No Daphnia data to export");
      const headers = ["Concentration", "Is_Control", "Total_N", "Replicates", "Immob_24h", "Pct_24h", "Immob_48h", "Pct_48h", "Active_Pct", "ln_C", "Probit_Y", "Notes"];
      const rows = a.rows.map((r) => [
        r.concentration, r.isControl, r.totalAnimals, r.replicates,
        r.immob24 ?? "", r.pct24 !== null ? r.pct24.toFixed(2) : "",
        r.immob48 ?? "", r.pct48 !== null ? r.pct48.toFixed(2) : "",
        r.activePct !== null ? r.activePct.toFixed(2) : "",
        r.lnConc !== null ? r.lnConc.toFixed(4) : "",
        r.probit !== null ? r.probit.toFixed(4) : "",
        r.notes || "",
      ]);
      S.downloadFile(`${slugify(exp.name)}_daphnia_probit.csv`, S.toCSV(headers, rows), "text/csv");
      toast("Exported Daphnia & Probit CSV");
    });

    // ---------- Vibrio fischeri Events ----------
    $("vibrio-type").addEventListener("change", (ev) => {
      toggleVibrioTypeUI(ev.target.value);
      if (ev.target.value === "control" && $("vibrio-conc").value === "") {
        $("vibrio-conc").value = "0";
      }
    });

    $("vibrio-ref-stock-mode")?.addEventListener("click", (ev) => {
      const btn = ev.target.closest("button[data-ref-mode]");
      const exp = getActiveExp();
      if (!btn || !exp) return;
      exp.vibrioRefConfig = S.normalizeVibrioRefConfig(exp.vibrioRefConfig);
      exp.vibrioRefConfig.inputMode = btn.dataset.refMode === "direct" ? "direct" : "einwaage";
      persist();
      syncVibrioRefForm(exp);
    });

    [
      ["vibrio-ref-mass", "massMg"],
      ["vibrio-ref-vol", "volMl"],
      ["vibrio-ref-direct", "directMgL"],
    ].forEach(([elId, field]) => {
      $(elId)?.addEventListener("input", () => {
        const exp = getActiveExp();
        if (!exp) return;
        exp.vibrioRefConfig = S.normalizeVibrioRefConfig(exp.vibrioRefConfig);
        const val = Number($(elId).value);
        if (Number.isFinite(val) && val > 0) {
          exp.vibrioRefConfig[field] = val;
          if (field !== "directMgL") {
            exp.vibrioRefConfig.directMgL = Number(M.computeVibrioRefStockMgL(exp.vibrioRefConfig).toFixed(4));
          }
          persist();
        }
        updateVibrioRefPreview();
      });
    });

    $("vibrio-zn-ml")?.addEventListener("input", updateVibrioRefPreview);
    $("vibrio-total-ml")?.addEventListener("input", updateVibrioRefPreview);

    $("btn-vibrio-recalc-ref")?.addEventListener("click", () => {
      const exp = getActiveExp();
      if (!exp) return;
      const stockMgL = getCurrentVibrioRefStockMgL();
      let updated = 0;
      for (const e of exp.vibrioEntries || []) {
        if (!Number.isFinite(Number(e.znMl))) continue;
        const totalMl = getVibrioEntryTotalMl(e);
        if (!totalMl) continue;
        const calc = M.computeVibrioTotalDilution(stockMgL, Number(e.znMl), totalMl);
        if (!calc) continue;
        e.totalMl = calc.totalMl;
        e.naclMl = calc.naclMl;
        e.stockMgL = Number(stockMgL.toFixed(4));
        e.znRatio = Number(calc.ratio.toFixed(6));
        e.concentration = Number(calc.concMgL.toFixed(4));
        e.concUnit = "mg/L ZnSO₄·7H₂O";
        updated++;
      }
      if (updated > 0) {
        persist();
        renderVibrioTab();
        toast(`Recalculated ${updated} ZnSO₄·7H₂O reading(s)`);
      }
    });

    $("vibrio-form").addEventListener("submit", (ev) => {
      ev.preventDefault();
      const exp = getActiveExp();
      if (!exp) return;
      if (!Array.isArray(exp.vibrioEntries)) exp.vibrioEntries = [];
      const editId = $("vibrio-edit-id").value;
      const sampleType = $("vibrio-type").value || "sample";
      const i0 = Number($("vibrio-i0").value);
      const raw15 = $("vibrio-i15").value.trim();
      const raw30 = $("vibrio-i30").value.trim();
      const has15 = raw15 !== "" && Number.isFinite(Number(raw15)) && Number(raw15) >= 0;
      const has30 = raw30 !== "" && Number.isFinite(Number(raw30)) && Number(raw30) >= 0;
      const i15 = has15 ? Number(raw15) : null;
      const i30 = has30 ? Number(raw30) : null;

      const legacyMin = Number($("vibrio-legacy-contact")?.value);
      const rawLegacyIt = $("vibrio-legacy-it")?.value.trim() || "";
      const hasLegacy = Number.isFinite(legacyMin) && legacyMin > 0 && rawLegacyIt !== "" && Number.isFinite(Number(rawLegacyIt)) && Number(rawLegacyIt) >= 0;

      if (!Number.isFinite(i0) || i0 <= 0) {
        toast("Enter a valid initial luminescence I₀ (> 0)");
        $("vibrio-i0")?.focus();
        return;
      }
      if (!has15 && !has30 && !hasLegacy) {
        toast("Enter at least one final luminescence reading (I₁₅ or I₃₀)");
        $("vibrio-i15")?.focus();
        return;
      }

      const useLegacyConc = Boolean(editId) && !$("vibrio-conc-field").hidden;
      let conc = 0;
      let refMeta = {};
      if (sampleType === "control") {
        conc = 0;
        refMeta = { concUnit: "mg/L ZnSO₄·7H₂O" };
      } else if (useLegacyConc) {
        conc = Number($("vibrio-conc").value);
        if (!Number.isFinite(conc)) return;
      } else {
        const stockMgL = getCurrentVibrioRefStockMgL();
        const znMl = Number($("vibrio-zn-ml").value);
        const totalMl = Number($("vibrio-total-ml").value);
        const calc = M.computeVibrioTotalDilution(stockMgL, znMl, totalMl);
        if (!calc) {
          toast("Enter valid ZnSO₄ (mL) ≤ Total Vol. w/ NaCl (mL) (> 0)");
          return;
        }
        conc = Number(calc.concMgL.toFixed(4));
        refMeta = {
          concUnit: "mg/L ZnSO₄·7H₂O",
          znMl: calc.znMl,
          naclMl: calc.naclMl,
          totalMl: calc.totalMl,
          znRatio: Number(calc.ratio.toFixed(6)),
          stockMgL: Number(stockMgL.toFixed(4)),
        };
      }

      const entry = {
        id: editId || S.uid("vib"),
        sampleType,
        concentration: conc,
        ...refMeta,
        well: $("vibrio-well").value.trim(),
        i0,
        i15,
        i30,
      };
      if (hasLegacy) {
        entry.contactMin = legacyMin;
        entry.it = Number(rawLegacyIt);
      }

      if (editId) {
        preserveIgnored(exp.vibrioEntries, editId, entry);
        const idx = exp.vibrioEntries.findIndex((e) => e.id === editId);
        if (idx >= 0) exp.vibrioEntries[idx] = entry;
        toast("Vibrio reading updated");
      } else {
        exp.vibrioEntries.push(entry);
        toast("Vibrio reading added");
      }

      const availableTimes = [];
      if (has15) availableTimes.push(15);
      if (has30) availableTimes.push(30);
      if (hasLegacy) availableTimes.push(legacyMin);
      if (state.vibrioContactMin === null || !availableTimes.includes(state.vibrioContactMin)) {
        state.vibrioContactMin = availableTimes.includes(30) ? 30 : availableTimes[0] ?? 30;
      }

      resetVibrioForm(sampleType === "reference");
      persist();
      renderExperimentHeader();
      renderVibrioTab();
    });

    $("vibrio-cancel-edit").addEventListener("click", () => {
      resetVibrioForm();
      renderVibrioTab();
    });

    $("vibrio-entries-list").addEventListener("click", (ev) => {
      const editBtn = ev.target.closest("[data-vibrio-edit]");
      const exp = getActiveExp();
      if (!exp || !editBtn) return;
      const item = (exp.vibrioEntries || []).find((e) => e.id === editBtn.dataset.vibrioEdit);
      if (!item) return;
      $("vibrio-edit-id").value = item.id;
      $("vibrio-type").value = item.sampleType || "sample";
      $("vibrio-conc").value = item.concentration;
      const hasDilutionMeta = Number.isFinite(Number(item.znMl)) && getVibrioEntryTotalMl(item) !== null;
      const useLegacyConc = item.sampleType === "sample" && !hasDilutionMeta;
      if (hasDilutionMeta) {
        $("vibrio-zn-ml").value = String(item.znMl);
        $("vibrio-total-ml").value = String(getVibrioEntryTotalMl(item));
      } else if (item.sampleType === "reference") {
        const stock = Number.isFinite(Number(item.stockMgL)) && Number(item.stockMgL) > 0
          ? Number(item.stockMgL)
          : getCurrentVibrioRefStockMgL();
        const frac = stock > 0 ? Math.max(0, Math.min(1, Number(item.concentration) / stock)) : 1;
        $("vibrio-zn-ml").value = String(Number(frac.toFixed(4)));
        $("vibrio-total-ml").value = "1";
      }
      toggleVibrioTypeUI(item.sampleType || "sample", useLegacyConc);
      $("vibrio-well").value = item.well || "";
      $("vibrio-i0").value = item.i0 ?? "";

      const expanded = M.expandVibrioEntries([item]);
      const e15 = expanded.find((x) => x.contactMin === 15);
      const e30 = expanded.find((x) => x.contactMin === 30);
      const eOther = expanded.find((x) => x.contactMin !== 15 && x.contactMin !== 30);
      $("vibrio-i15").value = e15 ? String(e15.it) : "";
      $("vibrio-i30").value = e30 ? String(e30.it) : "";
      if (eOther && $("vibrio-legacy-it-wrap")) {
        $("vibrio-legacy-contact").value = String(eOther.contactMin);
        $("vibrio-legacy-contact-label").textContent = `${eOther.contactMin} min`;
        $("vibrio-legacy-it").value = String(eOther.it);
        $("vibrio-legacy-it-wrap").hidden = false;
      } else if ($("vibrio-legacy-it-wrap")) {
        $("vibrio-legacy-contact").value = "";
        $("vibrio-legacy-it").value = "";
        $("vibrio-legacy-it-wrap").hidden = true;
      }
      $("vibrio-form-title").textContent = "Edit Vibrio Reading";
      $("vibrio-submit-btn").textContent = "Update Reading";
      $("vibrio-cancel-edit").hidden = false;
      $("vibrio-delete-wrap").hidden = false;
      $("vibrio-delete-wrap").open = false;
      disarmButton($("vibrio-delete-btn"));
      renderVibrioTab();
    });

    $("vibrio-delete-btn").addEventListener("click", () => {
      const exp = getActiveExp();
      const id = $("vibrio-edit-id").value;
      if (!exp || !id) return;
      handleArmedClick($("vibrio-delete-btn"), "Confirm Delete", () => {
        const idx = exp.vibrioEntries.findIndex((e) => e.id === id);
        if (idx < 0) return;
        const removed = exp.vibrioEntries[idx];
        exp.vibrioEntries.splice(idx, 1);
        resetVibrioForm();
        persist();
        renderExperimentHeader();
        renderVibrioTab();
        toast("Vibrio reading deleted", () => {
          exp.vibrioEntries.splice(idx, 0, removed);
          persist();
          renderExperimentHeader();
          renderVibrioTab();
        });
      });
    });

    $("btn-vibrio-clear").addEventListener("click", () => {
      const exp = getActiveExp();
      if (!exp || !exp.vibrioEntries || exp.vibrioEntries.length === 0) return;
      handleArmedClick($("btn-vibrio-clear"), `Confirm Clear (${exp.vibrioEntries.length})`, () => {
        const snapshot = [...exp.vibrioEntries];
        exp.vibrioEntries = [];
        resetVibrioForm();
        persist();
        refreshDangerZoneCounts(exp);
        renderExperimentHeader();
        renderVibrioTab();
        toast(`Cleared ${snapshot.length} Vibrio readings`, () => {
          exp.vibrioEntries = snapshot;
          persist();
          refreshDangerZoneCounts(exp);
          renderExperimentHeader();
          renderVibrioTab();
        });
      });
    });

    $("vibrio-filter-contact").addEventListener("change", (ev) => {
      state.vibrioContactMin = Number(ev.target.value) || 30;
      renderVibrioTab();
    });
    $("vibrio-ctrl-conc").addEventListener("change", (ev) => {
      state.vibrioControlConc = Number(ev.target.value);
      renderVibrioTab();
    });
    $("vibrio-ec-target").addEventListener("change", (ev) => {
      state.views.vibrio.targetPct = Number(ev.target.value) || 50;
      renderVibrioTab();
    });

    $("vibrio-dataset-mode")?.addEventListener("click", (ev) => {
      const btn = ev.target.closest("button[data-vibrio-dataset]");
      if (!btn) return;
      state.views.vibrio.datasetMode = btn.dataset.vibrioDataset;
      state.views.vibrio.selectedConcs.clear();
      renderVibrioTab();
    });
    $("vibrio-conc-chips").addEventListener("click", (ev) => {
      const reset = ev.target.closest("[data-chip-reset]");
      if (reset) {
        state.views.vibrio.selectedConcs.clear();
        renderVibrioTab();
        return;
      }
      const chip = ev.target.closest("[data-chip-conc]");
      if (chip) toggleConcSelection("vibrio", chip.dataset.chipConc, renderVibrioTab);
    });
    $("vibrio-filter-mode").addEventListener("click", (ev) => {
      const btn = ev.target.closest("[data-mode]");
      if (!btn) return;
      state.views.vibrio.filterMode = btn.dataset.mode;
      $("vibrio-filter-mode").querySelectorAll("button").forEach((b) => b.classList.toggle("active", b === btn));
      renderVibrioTab();
    });
    $("vibrio-toggle-sd").addEventListener("click", () => {
      state.views.vibrio.showErrorBars = !state.views.vibrio.showErrorBars;
      $("vibrio-toggle-sd").classList.toggle("active", state.views.vibrio.showErrorBars);
      $("vibrio-toggle-sd").setAttribute("aria-pressed", String(state.views.vibrio.showErrorBars));
      renderVibrioTab();
    });
    $("vibrio-toggle-logx").addEventListener("click", () => {
      state.views.vibrio.logX = !state.views.vibrio.logX;
      $("vibrio-toggle-logx").classList.toggle("active", state.views.vibrio.logX);
      $("vibrio-toggle-logx").setAttribute("aria-pressed", String(state.views.vibrio.logX));
      renderVibrioTab();
    });
    $("vibrio-table-container").addEventListener("click", (ev) => {
      const tr = ev.target.closest("tr[data-conc-row]");
      if (tr) toggleConcSelection("vibrio", tr.dataset.concRow, renderVibrioTab);
    });
    $("btn-vibrio-export-csv").addEventListener("click", () => {
      const exp = getActiveExp();
      const a = state.lastVibrioAnalysis;
      if (!exp || !a || (a.rows.length === 0 && a.refRows.length === 0)) return toast("No Vibrio data to export");
      const unit = resolveVibrioSampleUnit(exp.vibrioEntries, exp.meta.concUnit || "mg/L");
      const headers = ["Contact_Min", "Group", "Concentration", "Unit", "Zn_mL", "Total_Sol_mL", "NaCl_mL", "Ratio_mL_per_mL", "Stock_mgL", "n", "Mean_I0", "f_kt", "Expected_Ict", "Mean_It", "Inhibition_Pct", "SD_Inhibition_Pct", "Toxic_Over_20Pct"];
      const sampleRows = a.rows.map((r) => [
        state.vibrioContactMin,
        r.isControl ? "2% NaCl Control" : "Test Sample",
        r.concentration, r.concUnit || unit, r.znMl ?? "", r.totalMl ?? "", r.naclMl ?? "", r.znRatio !== null && r.znRatio !== undefined ? r.znRatio.toFixed(6) : "", r.stockMgL ?? "", r.n,
        M.formatNum(r.meanI0, 2),
        a.fkt !== null ? a.fkt.toFixed(5) : "",
        r.meanIct !== null ? M.formatNum(r.meanIct, 2) : "",
        r.meanIt !== null ? M.formatNum(r.meanIt, 2) : "",
        r.inhibition !== null ? r.inhibition.toFixed(2) : "",
        r.sdInhibition !== undefined ? r.sdInhibition.toFixed(2) : "",
        r.toxic,
      ]);
      const refCsvRows = a.refRows.map((r) => [
        state.vibrioContactMin,
        "ZnSO4·7H2O Reference",
        Number(r.concentration.toFixed(4)), "mg/L ZnSO4·7H2O",
        r.znMl ?? "", r.totalMl ?? "", r.naclMl ?? "",
        r.znRatio !== null ? r.znRatio.toFixed(6) : "",
        r.stockMgL ?? "",
        r.n,
        M.formatNum(r.meanI0, 2),
        a.fkt !== null ? a.fkt.toFixed(5) : "",
        r.meanIct !== null ? M.formatNum(r.meanIct, 2) : "",
        r.meanIt !== null ? M.formatNum(r.meanIt, 2) : "",
        r.inhibition !== null ? r.inhibition.toFixed(2) : "",
        r.sdInhibition !== undefined ? r.sdInhibition.toFixed(2) : "",
        r.toxic,
      ]);
      S.downloadFile(`${slugify(exp.name)}_vibrio_${state.vibrioContactMin}min.csv`, S.toCSV(headers, [...sampleRows, ...refCsvRows]), "text/csv");
      toast("Exported Vibrio Bioluminescence CSV");
    });

    // ---------- Documentation Hub, Notes Timestamp & Dilution Chart Toggle ----------
    $("btn-notes-timestamp").addEventListener("click", () => {
      const exp = getActiveExp();
      const ta = $("exp-notes-textarea");
      if (!exp || !ta) return;
      const stamp = `[${todayIso()} ${nowTimeHm()}] `;
      ta.value = ta.value ? `${ta.value.trimEnd()}\n${stamp}` : stamp;
      exp.notes = ta.value;
      persist();
      ta.focus();
      ta.selectionStart = ta.selectionEnd = ta.value.length;
      $("notes-save-status").textContent = "Saved locally";
    });

    $("btn-dil-toggle-chart").addEventListener("click", () => {
      state.dilChartOpen = !state.dilChartOpen;
      const wrap = $("dilution-chart-wrap");
      wrap.hidden = !state.dilChartOpen;
      if (state.dilChartOpen) {
        const exp = getActiveExp();
        if (exp) {
          const sorted = exp.dilutions.filter((d) => !d.ignored).sort((a, b) => Number(a.concentration) - Number(b.concentration));
          C.renderDilutionChart(sorted, exp.meta.concUnit || "mg/L", { style: state.views.dilutions.style, perChartStyles: state.perChartStyles, variableStyles: state.variableStyles });
          refreshChartOverrideBadges();
        }
      }
    });

    $("docs-topic-pills").addEventListener("click", (ev) => {
      const btn = ev.target.closest("[data-doc-topic]");
      if (!btn) return;
      state.docsTopic = btn.dataset.docTopic;
      $("docs-topic-pills").querySelectorAll("[data-doc-topic]").forEach((b) => b.classList.toggle("active", b === btn));
      renderDocsHub();
    });

    $("docs-search-input").addEventListener("input", (ev) => {
      state.docsSearch = ev.target.value;
      renderDocsHub();
    });

    $("docs-cards-container").addEventListener("click", (ev) => {
      const gotoBtn = ev.target.closest("[data-doc-goto]");
      if (gotoBtn) {
        switchTab(gotoBtn.dataset.docGoto);
        return;
      }
      const presetBtn = ev.target.closest("[data-doc-preset]");
      if (presetBtn) {
        $("dil-preset-select").value = presetBtn.dataset.docPreset;
        applyDilutionPreset(presetBtn.dataset.docPreset);
        return;
      }
      const noteBtn = ev.target.closest("[data-doc-note]");
      if (noteBtn && D && D.getChecklistForId) {
        const exp = getActiveExp();
        const ta = $("exp-notes-textarea");
        const checklist = D.getChecklistForId(noteBtn.dataset.docNote);
        if (exp && ta && checklist) {
          ta.value = ta.value ? `${ta.value.trimEnd()}\n\n${checklist}\n` : `${checklist}\n`;
          exp.notes = ta.value;
          persist();
          $("notes-save-status").textContent = "Saved locally";
          toast("Protocol checklist appended to Lab Notes");
          ta.scrollTop = ta.scrollHeight;
        }
      }
    });

    // ---------- Entry Include / Ignore Toggle Switches ----------
    document.addEventListener("change", (ev) => {
      const input = ev.target.closest("input[data-ignore-type]");
      if (!input) return;
      const exp = getActiveExp();
      if (!exp) return;
      const type = input.dataset.ignoreType;
      const id = input.dataset.ignoreId;
      const map = {
        od: { list: exp.odEntries, render: renderOdTab },
        cc: { list: exp.cellCountEntries, render: renderCellCountTab },
        lemna: { list: exp.lemnaEntries, render: renderLemnaTab },
        daphnia: { list: exp.daphniaEntries || [], render: renderDaphniaTab },
        vibrio: { list: exp.vibrioEntries || [], render: renderVibrioTab },
        dil: { list: exp.dilutions, render: renderDilutionsTab },
      };
      const target = map[type];
      if (!target) return;
      const item = target.list.find((e) => e.id === id);
      if (!item) return;
      if (input.checked) {
        delete item.ignored;
      } else {
        item.ignored = true;
      }
      persist();
      renderExperimentHeader();
      target.render();
    });

    // ---------- Graph Style & Matplotlib Studio Events ----------
    function applyStudioDraftToLive() {
      const chartId = state.studio.chartId;
      const tabKey = state.studio.tabKey;
      if (!chartId || !tabKey) return;
      if ($("studio-sync-live").checked) {
        const cleanGraphStyle = C.normalizeStyleOptions({ ...state.studio.draftStyle, seriesStyles: {} });
        if (hasNonDefaultChartOverride(cleanGraphStyle)) {
          state.perChartStyles[chartId] = cleanGraphStyle;
        } else {
          delete state.perChartStyles[chartId];
        }
        persist();
        renderTabByKey(tabKey);
      }
      renderStudioPreview();
    }

    function bindRangeAndNumber(rangeId, numId, field, minVal, maxVal, sliderMax) {
      const rangeEl = $(rangeId);
      const numEl = $(numId);
      if (rangeEl) {
        rangeEl.addEventListener("input", () => {
          const v = Number(rangeEl.value);
          if (!Number.isFinite(v)) return;
          state.studio.draftStyle[field] = v;
          if (numEl) numEl.value = String(Number(v.toFixed(2)));
          applyStudioDraftToLive();
        });
      }
      if (numEl) {
        numEl.addEventListener("input", () => {
          const raw = numEl.value.trim();
          if (raw === "") return;
          const v = Number(raw);
          if (!Number.isFinite(v)) return;
          const clamped = Math.min(maxVal, Math.max(minVal, v));
          state.studio.draftStyle[field] = clamped;
          if (rangeEl) rangeEl.value = String(Math.min(sliderMax, Math.max(minVal, clamped)));
          applyStudioDraftToLive();
        });
        numEl.addEventListener("change", () => {
          const v = Number(numEl.value);
          const clamped = Number.isFinite(v)
            ? Math.min(maxVal, Math.max(minVal, v))
            : Number(state.studio.draftStyle[field] ?? minVal);
          state.studio.draftStyle[field] = clamped;
          numEl.value = String(Number(clamped.toFixed(2)));
          if (rangeEl) rangeEl.value = String(Math.min(sliderMax, Math.max(minVal, clamped)));
          applyStudioDraftToLive();
        });
      }
    }

    bindRangeAndNumber("studio-line-width", "studio-line-width-num", "lineWidth", 0.5, 12, 8);
    bindRangeAndNumber("studio-point-size", "studio-point-size-num", "pointSize", 2, 24, 18);

    [
      ["studio-palette", "palette", "change"],
      ["studio-line-style", "lineStyle", "change"],
      ["studio-point-style", "pointStyle", "change"],
      ["studio-primary-color", "primaryColor", "input"],
    ].forEach(([elId, field, evtName]) => {
      const el = $(elId);
      if (!el) return;
      el.addEventListener(evtName, () => {
        if (field === "palette") {
          state.studio.draftStyle.palette = el.value;
          state.studio.draftStyle.primaryColor = "";
          state.studio.draftStyle.seriesColors = {};
          $("studio-primary-color-hex").textContent = "Auto";
          const entry = C.getRenderedSpec(state.studio.chartId);
          if (entry && entry.rawSpec) populateStudioSeriesPickers(entry.rawSpec, getStudioMergedStyle());
        } else if (field === "primaryColor") {
          state.studio.draftStyle.primaryColor = el.value;
          $("studio-primary-color-hex").textContent = el.value;
        } else {
          state.studio.draftStyle[field] = el.value;
        }
        applyStudioDraftToLive();
      });
    });

    $("studio-show-sd")?.addEventListener("change", (ev) => {
      const val = ev.target.value;
      state.studio.draftStyle.showErrorBars = val === "show" ? true : val === "hide" ? false : null;
      applyStudioDraftToLive();
    });

    $("btn-studio-clear-primary")?.addEventListener("click", () => {
      state.studio.draftStyle.primaryColor = "";
      $("studio-primary-color").value = "#0d9488";
      $("studio-primary-color-hex").textContent = "Auto";
      applyStudioDraftToLive();
    });

    function handleStudioVarChange(ev) {
      const ctrl = ev.target.closest("[data-var-prop]");
      if (!ctrl) return;
      const varKey = ctrl.dataset.varKey;
      const prop = ctrl.dataset.varProp;
      if (!varKey || !prop) return;

      const cur = { ...(state.variableStyles[varKey] || {}) };
      if (prop === "color") {
        cur.color = ctrl.value;
      } else if (prop === "lineStyle" || prop === "pointStyle") {
        if (!ctrl.value) delete cur[prop];
        else cur[prop] = ctrl.value;
      }

      if (Object.keys(cur).length === 0) {
        delete state.variableStyles[varKey];
      } else {
        state.variableStyles[varKey] = cur;
      }

      if ($("studio-sync-live")?.checked && state.studio.tabKey) {
        persist();
        renderTabByKey(state.studio.tabKey);
      } else {
        persist();
      }
      renderStudioPreview();
    }

    $("studio-series-colors")?.addEventListener("input", handleStudioVarChange);
    $("studio-series-colors")?.addEventListener("change", handleStudioVarChange);

    $("btn-studio-reset-vars")?.addEventListener("click", () => {
      state.variableStyles = {};
      if (state.studio.draftStyle) state.studio.draftStyle.seriesColors = {};
      persist();
      if (state.studio.tabKey) renderTabByKey(state.studio.tabKey);
      const entry = C.getRenderedSpec(state.studio.chartId);
      if (entry && entry.rawSpec) populateStudioSeriesPickers(entry.rawSpec, getStudioMergedStyle());
      renderStudioPreview();
      toast("Reset variable styles across all tabs");
    });

    [
      ["studio-mpl-theme", "theme", "change"],
      ["studio-mpl-figsize", "figsize", "change"],
      ["studio-mpl-dpi", "dpi", "change"],
      ["studio-mpl-legend", "legendLoc", "change"],
      ["studio-title-input", "title", "input"],
      ["studio-xlabel-input", "xLabel", "input"],
      ["studio-ylabel-input", "yLabel", "input"],
    ].forEach(([elId, key, evtName]) => {
      const el = $(elId);
      if (!el) return;
      el.addEventListener(evtName, () => {
        state.studio.mplOpts[key] = key === "dpi" ? Number(el.value) : el.value;
        renderStudioPreview();
      });
    });

    $("studio-mpl-grid")?.addEventListener("change", (ev) => {
      state.studio.mplOpts.showGrid = ev.target.checked;
      renderStudioPreview();
    });

    $("studio-sync-live")?.addEventListener("change", () => {
      if ($("studio-sync-live").checked) applyStudioDraftToLive();
    });

    $("studio-preview-tabs")?.addEventListener("click", (ev) => {
      const btn = ev.target.closest("button[data-studio-view]");
      if (!btn) return;
      state.studio.previewTab = btn.dataset.studioView;
      $("studio-preview-tabs").querySelectorAll("button").forEach((b) => b.classList.toggle("active", b === btn));
      renderStudioPreview();
    });

    $("btn-studio-reset")?.addEventListener("click", () => {
      const chartId = state.studio.chartId;
      const tabKey = state.studio.tabKey;
      if (!chartId || !tabKey) return;
      delete state.perChartStyles[chartId];
      const baseStyle = C.normalizeStyleOptions(C.DEFAULT_CHART_STYLE);
      state.studio.draftStyle = baseStyle;
      state.studio.mplOpts = MP ? { ...MP.DEFAULT_MPL_OPTIONS } : {};
      persist();
      renderTabByKey(tabKey);
      const entry = C.getRenderedSpec(chartId);
      const merged = getStudioMergedStyle();
      syncStudioFormFromState(merged);
      if (entry && entry.rawSpec) populateStudioSeriesPickers(entry.rawSpec, merged);
      renderStudioPreview();
      toast("Reset graph overrides");
    });

    $("btn-studio-save-png")?.addEventListener("click", async () => {
      const entry = C.getRenderedSpec(state.studio.chartId);
      if (!entry || !entry.rawSpec || !MP) return;
      const btn = $("btn-studio-save-png");
      const prev = btn.textContent;
      btn.disabled = true;
      btn.textContent = "Rendering PNG...";
      try {
        const fname = await MP.exportMatplotlibImage(entry.rawSpec, getStudioMergedStyle(), state.studio.mplOpts, "png", entry.filePrefix || state.studio.chartId);
        toast(`Saved "${fname}"`);
      } catch (err) {
        toast(`PNG export failed: ${err.message}`);
      } finally {
        btn.disabled = false;
        btn.textContent = prev;
      }
    });

    $("btn-studio-save-svg")?.addEventListener("click", async () => {
      const entry = C.getRenderedSpec(state.studio.chartId);
      if (!entry || !entry.rawSpec || !MP) return;
      const btn = $("btn-studio-save-svg");
      const prev = btn.textContent;
      btn.disabled = true;
      btn.textContent = "Rendering SVG...";
      try {
        const fname = await MP.exportMatplotlibImage(entry.rawSpec, getStudioMergedStyle(), state.studio.mplOpts, "svg", entry.filePrefix || state.studio.chartId);
        toast(`Saved "${fname}"`);
      } catch (err) {
        toast(`SVG export failed: ${err.message}`);
      } finally {
        btn.disabled = false;
        btn.textContent = prev;
      }
    });

    $("btn-studio-save-py")?.addEventListener("click", () => {
      const entry = C.getRenderedSpec(state.studio.chartId);
      if (!entry || !entry.rawSpec || !MP) return;
      const pyCode = MP.generatePythonScript(entry.rawSpec, getStudioMergedStyle(), state.studio.mplOpts, entry.filePrefix || state.studio.chartId);
      const filename = `${entry.filePrefix || state.studio.chartId}_matplotlib.py`;
      S.downloadFile(filename, pyCode, "text/x-python");
      toast(`Downloaded "${filename}"`);
    });

    $("btn-studio-copy-py")?.addEventListener("click", async () => {
      const code = $("studio-code-preview")?.textContent || "";
      if (!code) return;
      try {
        await navigator.clipboard.writeText(code);
        toast("Copied Matplotlib Python script");
      } catch {
        toast("Clipboard unavailable — use Download .py Script");
      }
    });
  }

  // ---------- Bootstrap ----------
  function init() {
    applyTheme(S.loadTheme());
    state.workspace = S.loadWorkspace();
    state.activeTab = state.workspace.activeTab || "od";

    // Default form timestamps
    const exp = getActiveExp();
    syncChartSettingsFromExp(exp);
    $("od-date").value = todayIso();
    $("od-time").value = nowTimeHm();
    $("od-wavelength").value = exp ? exp.meta.defaultWavelength || 680 : 680;
    $("cc-date").value = todayIso();
    $("cc-time").value = nowTimeHm();

    initChartFullsizeButtons();
    bindEvents();
    updateCellCountModeUI();
    renderAll();
    if (exp) hydrateFileBinding(exp.id);
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "hidden") {
        const cur = getActiveExp();
        if (cur) flushAutoSave(cur.id);
      }
    });
    window.addEventListener("pagehide", () => {
      const cur = getActiveExp();
      if (cur) flushAutoSave(cur.id);
    });
  }

  document.addEventListener("DOMContentLoaded", init);
})(window);
