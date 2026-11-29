/**
 * Atlas IoT Application Editor (GUI Drag & Drop + JSON Hybrid)
 * Requirement 3: Constructs Type 1-5, Drag-and-Drop, Clear, Finalize, and Context-Scoped Save.
 */

class IoTAppEditor {
  constructor() {
    this.isOpen = false;
    this.savedFilename = null;
    this.steps = [];
    this.availableServices = [];
    this.availableRelationships = [];
    this.onChangeCallback = null;
    this._dragStepIdx = null;
    this._isNotifying = false;
    this.initModeToggles();
    this.initMetaListeners();
    this.initDropZone();
    this._syncEditorVisibility();
  }

  initMetaListeners() {
    const onMetaChange = () => {
      if (this.isJsonMode()) {
        this._syncMetaToJson();
      }
      this.notifyChange();
    };
    document.getElementById("appInputName")?.addEventListener("input", onMetaChange);
    document.getElementById("appInputDesc")?.addEventListener("input", onMetaChange);
    document.getElementById("chkAppLoop")?.addEventListener("change", onMetaChange);
    document.getElementById("numLoopInterval")?.addEventListener("input", onMetaChange);
    document.getElementById("appJsonEditor")?.addEventListener("input", () => {
      if (!this.isJsonMode()) return;
      if (this.syncFromJson(false, { notify: false })) {
        this.notifyChange();
      }
    });
  }

  setOnChange(callback) {
    this.onChangeCallback = callback;
  }

  notifyChange() {
    if (this._isNotifying) return;
    if (typeof this.onChangeCallback === "function") {
      this._isNotifying = true;
      try {
        this.onChangeCallback(this.getAppDefinition(false));
      } catch (err) {
        console.error("Error in appEditor onChangeCallback:", err);
      } finally {
        this._isNotifying = false;
      }
    }
  }

  isJsonMode() {
    return document.getElementById("btnModeJson")?.classList.contains("active") || false;
  }

  _syncEditorVisibility() {
    const promptEl = document.getElementById("editorWelcomePrompt");
    const topBar = document.getElementById("editorTopBar");
    const stepsBox = document.getElementById("canvasStepsList");
    const jsonBox = document.getElementById("canvasJsonContainer");

    if (!this.isOpen) {
      if (promptEl) promptEl.style.display = "flex";
      if (topBar) topBar.style.display = "none";
      if (stepsBox) stepsBox.style.display = "none";
      if (jsonBox) jsonBox.style.display = "none";
      return;
    }

    if (promptEl) promptEl.style.display = "none";
    if (topBar) topBar.style.display = "flex";
    const jsonActive = this.isJsonMode();
    if (stepsBox) stepsBox.style.display = jsonActive ? "none" : "flex";
    if (jsonBox) jsonBox.style.display = jsonActive ? "block" : "none";
  }

  initModeToggles() {
    const btnVisual = document.getElementById("btnModeVisual");
    const btnJson = document.getElementById("btnModeJson");

    btnVisual?.addEventListener("click", () => {
      try {
        this.syncFromJson(true, { notify: false });
      } catch (err) {
        alert(`Invalid JSON in editor:\n${err.message}`);
        return;
      }
      btnVisual.classList.add("active");
      btnJson?.classList.remove("active");
      this._syncEditorVisibility();
      this.render();
      this.notifyChange();
    });

    btnJson?.addEventListener("click", () => {
      btnJson.classList.add("active");
      btnVisual?.classList.remove("active");
      this._syncEditorVisibility();
      this.syncToJson();
    });

    // Construct buttons: Click AND Drag-and-Drop
    document.querySelectorAll(".btn-construct").forEach(btn => {
      btn.addEventListener("click", () => {
        if (!this.isOpen) this.openNew();
        this.addStep(btn.dataset.type);
      });
      btn.addEventListener("dragstart", (e) => {
        this._dragStepIdx = null;
        e.dataTransfer.effectAllowed = "copy";
        e.dataTransfer.setData("application/json", JSON.stringify({
          kind: "construct",
          type: btn.dataset.type
        }));
      });
    });
  }

  initDropZone() {
    const canvas = document.getElementById("canvasStepsList");
    const welcome = document.getElementById("editorWelcomePrompt");
    [canvas, welcome].forEach(zone => {
      if (!zone) return;
      zone.addEventListener("dragover", (e) => {
        e.preventDefault();
        e.dataTransfer.dropEffect = this._dragStepIdx !== null ? "move" : "copy";
        zone.classList.add("drag-over");
      });
      zone.addEventListener("dragleave", () => {
        zone.classList.remove("drag-over");
      });
      zone.addEventListener("drop", (e) => {
        e.preventDefault();
        zone.classList.remove("drag-over");
        const raw = e.dataTransfer.getData("application/json");
        if (!raw) return;
        try {
          const payload = JSON.parse(raw);
          if (payload.kind === "reorder") return; // Handled on target step-card or end
          if (!this.isOpen) this.openNew();
          if (payload.kind === "construct") {
            this.addStep(payload.type);
          } else if (payload.kind === "service") {
            this.addStep("Type1", payload.name);
          } else if (payload.kind === "relationship") {
            this.addRelationshipStep(payload.rel);
          }
        } catch (_) {}
      });
    });
  }

  setServices(services) {
    this.availableServices = services || [];
    this.renderPalette();
    if (this.isOpen) this.render();
  }

  setRelationships(relationships) {
    this.availableRelationships = relationships || [];
    this.renderPalette();
  }

  renderPalette() {
    const srvBox = document.getElementById("paletteServicesList");
    if (srvBox) {
      srvBox.innerHTML = "";
      if (this.availableServices.length === 0) {
        srvBox.innerHTML = `<span class="tone-muted" style="font-size:11px;">Waiting for tweets...</span>`;
      } else {
        this.availableServices.forEach(s => {
          const chip = document.createElement("button");
          chip.type = "button";
          chip.className = `palette-chip ${s.is_sensor ? "sensor" : "actuator"}`;
          chip.draggable = true;
          chip.title = `Click or drag to add ${s.name}`;
          chip.innerHTML = `+ ${this._escAttr(s.name)} <small>[${s.is_sensor ? "S" : "A"}]</small>`;
          chip.addEventListener("click", () => {
            if (!this.isOpen) this.openNew();
            this.addStep("Type1", s.name);
          });
          chip.addEventListener("dragstart", (e) => {
            this._dragStepIdx = null;
            e.dataTransfer.effectAllowed = "copy";
            e.dataTransfer.setData("application/json", JSON.stringify({
              kind: "service",
              name: s.name
            }));
          });
          srvBox.appendChild(chip);
        });
      }
    }

    const relBox = document.getElementById("paletteRelsList");
    if (relBox) {
      relBox.innerHTML = "";
      if (this.availableRelationships.length === 0) {
        relBox.innerHTML = `<span class="tone-muted" style="font-size:11px;">No relationships discovered yet.</span>`;
      } else {
        this.availableRelationships.forEach(rel => {
          const isOrder = (rel.relation_type || "").toLowerCase().includes("order");
          const chip = document.createElement("button");
          chip.type = "button";
          chip.className = `palette-chip palette-rel-chip ${isOrder ? "order" : "condition"}`;
          chip.draggable = true;
          chip.title = `${rel.description || rel.name} — Click or drag into editor`;
          chip.innerHTML = `${this._escAttr(rel.fs_name)} &rarr; ${this._escAttr(rel.ss_name)} <small>[${isOrder ? "Order" : "Cond"}]</small>`;
          chip.addEventListener("click", () => {
            if (!this.isOpen) this.openNew();
            this.addRelationshipStep(rel);
          });
          chip.addEventListener("dragstart", (e) => {
            this._dragStepIdx = null;
            e.dataTransfer.effectAllowed = "copy";
            e.dataTransfer.setData("application/json", JSON.stringify({
              kind: "relationship",
              rel
            }));
          });
          relBox.appendChild(chip);
        });
      }
    }
  }

  openNew() {
    this.isOpen = true;
    this.savedFilename = null;
    this.steps = [];
    document.getElementById("btnModeVisual")?.classList.add("active");
    document.getElementById("btnModeJson")?.classList.remove("active");
    const nameEl = document.getElementById("appInputName");
    const descEl = document.getElementById("appInputDesc");
    const loopEl = document.getElementById("chkAppLoop");
    const intEl = document.getElementById("numLoopInterval");
    if (nameEl) nameEl.value = "NewApp";
    if (descEl) descEl.value = "Custom composed IoT app";
    if (loopEl) loopEl.checked = false;
    if (intEl) intEl.value = "3";
    this._syncEditorVisibility();
    this.render();
    this.syncToJson();
    this.notifyChange();
  }

  closeEditor() {
    this.isOpen = false;
    this.savedFilename = null;
    this.steps = [];
    document.getElementById("btnModeVisual")?.classList.add("active");
    document.getElementById("btnModeJson")?.classList.remove("active");
    this._syncEditorVisibility();
    this.notifyChange();
  }

  addRelationshipStep(rel) {
    if (!rel) return;
    if (this.isJsonMode()) this.syncFromJson(false, { notify: false });
    const isOrder = (rel.relation_type || "").toLowerCase().includes("order");
    const newStep = {
      step_index: this.steps.length + 1,
      type: isOrder ? "Type2" : "Type3",
      description: rel.description || rel.name,
      service_a: rel.fs_name || "Read_Temperature",
      service_b: rel.ss_name || "Set_Cooling_Indicator"
    };
    if (isOrder) {
      newStep.inputs_a = "()";
      newStep.inputs_b = "(1)";
    } else {
      newStep.operator = rel.condition_op || ">";
      const parsedThr = parseFloat(rel.condition_val);
      newStep.threshold = Number.isNaN(parsedThr) ? 28 : parsedThr;
      newStep.inputs_b = "(1)";
      newStep.else_service = "";
      newStep.else_inputs = "(0)";
    }
    this.steps.push(newStep);
    this.render();
    this.syncToJson();
    this.notifyChange();
  }

  addStep(type, defaultService = "") {
    if (this.isJsonMode()) this.syncFromJson(false, { notify: false });
    const s1 = defaultService || (this.availableServices[0] ? this.availableServices[0].name : "Read_Temperature");
    const actSrv = this.availableServices.find(s => s.is_actuator);
    const s2 = (actSrv ? actSrv.name : null) || (this.availableServices[1] ? this.availableServices[1].name : "Set_Cooling_Indicator");

    const newStep = {
      step_index: this.steps.length + 1,
      type: type,
      description: `Step #${this.steps.length + 1}`
    };

    if (type === "Type1") {
      newStep.service = s1;
      newStep.inputs = "()";
    } else if (type === "Type2") {
      newStep.service_a = s1;
      newStep.service_b = s2;
      newStep.inputs_a = "()";
      newStep.inputs_b = "(1)";
    } else if (type === "Type3") {
      newStep.service_a = s1;
      newStep.operator = ">";
      newStep.threshold = 28;
      newStep.service_b = s2;
      newStep.inputs_b = "(1)";
      newStep.else_service = s2;
      newStep.else_inputs = "(0)";
    } else if (type === "Type4") {
      newStep.interaction_mode = "input";
      newStep.var_name = "target_temp";
      newStep.prompt = "Enter temperature threshold (C):";
      newStep.default_value = "27";
      newStep.message = "Circadian Guardian alert: comfort threshold triggered";
    } else if (type === "Type5") {
      newStep.expression = "(Read_Light_Level < 20 AND Read_Temperature > 30)";
      newStep.service_b = s2;
      newStep.inputs_b = "(1)";
      newStep.else_service = "";
      newStep.else_inputs = "(0)";
    } else if (type === "Group") {
      newStep.steps = [];
    }

    this.steps.push(newStep);
    this.render();
    this.syncToJson();
    this.notifyChange();
  }

  moveStep(index, delta) {
    const target = index + delta;
    if (target < 0 || target >= this.steps.length) return;
    const [item] = this.steps.splice(index, 1);
    this.steps.splice(target, 0, item);
    this.steps.forEach((s, i) => { s.step_index = i + 1; });
    this.render();
    this.syncToJson();
    this.notifyChange();
  }

  removeStep(index) {
    this.steps.splice(index, 1);
    this.steps.forEach((s, i) => { s.step_index = i + 1; });
    this.render();
    this.syncToJson();
    this.notifyChange();
  }

  clear() {
    this.steps = [];
    this.savedFilename = null;
    if (!this.isOpen) this.isOpen = true;
    const nameEl = document.getElementById("appInputName");
    const descEl = document.getElementById("appInputDesc");
    const loopEl = document.getElementById("chkAppLoop");
    if (nameEl) nameEl.value = "NewApp";
    if (descEl) descEl.value = "Custom composed IoT app";
    if (loopEl) loopEl.checked = false;
    this._syncEditorVisibility();
    this.render();
    this.syncToJson();
    this.notifyChange();
  }

  loadApp(appData) {
    if (!appData) return;
    this.isOpen = true;
    this.savedFilename = appData.filename || null;
    this.steps = Array.isArray(appData.steps) ? JSON.parse(JSON.stringify(appData.steps)) : [];
    document.getElementById("btnModeVisual")?.classList.add("active");
    document.getElementById("btnModeJson")?.classList.remove("active");
    document.getElementById("appInputName").value = appData.name || "LoadedApp";
    document.getElementById("appInputDesc").value = appData.description || "";
    document.getElementById("chkAppLoop").checked = !!appData.loop;
    document.getElementById("numLoopInterval").value = appData.loop_interval_sec || 3;
    this._syncEditorVisibility();
    this.render();
    this.syncToJson();
    this.notifyChange();
  }

  _readMetaInputs() {
    const rawName = document.getElementById("appInputName")?.value.trim() || "atlas_app";
    const sanitizedName = rawName.replace(/\.iot$/i, "").replace(/[^a-zA-Z0-9_\-]/g, "_") || "atlas_app";
    const desc = document.getElementById("appInputDesc")?.value.trim() || "";
    const isLoop = document.getElementById("chkAppLoop")?.checked || false;
    const loopInterval = parseFloat(document.getElementById("numLoopInterval")?.value) || 3.0;
    return {
      name: sanitizedName,
      description: desc,
      loop: isLoop,
      loop_interval_sec: loopInterval
    };
  }

  getAppDefinition(strict = false) {
    if (this.isJsonMode()) {
      this.syncFromJson(strict, { notify: false });
    }
    return {
      ...this._readMetaInputs(),
      steps: this.steps
    };
  }

  _syncMetaToJson() {
    const textarea = document.getElementById("appJsonEditor");
    if (!textarea) return;
    const meta = this._readMetaInputs();

    try {
      const parsed = JSON.parse(textarea.value);
      if (parsed && Array.isArray(parsed.steps)) {
        this.steps = parsed.steps;
        Object.assign(parsed, meta);
        textarea.value = JSON.stringify(parsed, null, 2);
      }
    } catch (_) {
      // Preserve in-progress JSON edits while invalid
    }
  }

  syncToJson() {
    const textarea = document.getElementById("appJsonEditor");
    if (textarea) {
      textarea.value = JSON.stringify({
        ...this._readMetaInputs(),
        steps: this.steps
      }, null, 2);
    }
  }

  syncFromJson(throwOnError = false, { notify = false } = {}) {
    const textarea = document.getElementById("appJsonEditor");
    if (!textarea) return false;
    try {
      const parsed = JSON.parse(textarea.value);
      if (parsed && Array.isArray(parsed.steps)) {
        this.steps = parsed.steps;
        const nameEl = document.getElementById("appInputName");
        const descEl = document.getElementById("appInputDesc");
        const loopEl = document.getElementById("chkAppLoop");
        const intEl = document.getElementById("numLoopInterval");
        if (nameEl && document.activeElement !== nameEl) {
          nameEl.value = parsed.name || "LoadedApp";
        }
        if (descEl && document.activeElement !== descEl) {
          descEl.value = parsed.description || "";
        }
        if (loopEl) {
          loopEl.checked = !!parsed.loop;
        }
        if (intEl && document.activeElement !== intEl && parsed.loop_interval_sec !== undefined) {
          intEl.value = parsed.loop_interval_sec;
        }
        if (notify) {
          this.notifyChange();
        }
        return true;
      } else if (throwOnError) {
        throw new Error("JSON must contain a 'steps' array.");
      }
    } catch (e) {
      if (throwOnError) throw e;
    }
    return false;
  }

  _escAttr(val) {
    return String(val ?? "").replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  }

  _isSensorService(serviceName) {
    if (!serviceName) return false;
    const found = this.availableServices.find(s => s.name === serviceName);
    if (found && found.is_sensor !== undefined) return !!found.is_sensor;
    return serviceName.startsWith("Read_") || serviceName.startsWith("Get_");
  }

  _getDeclaredVars() {
    const vars = [];
    this.steps.forEach(st => {
      if (st.type === "Type4" && (st.interaction_mode || "input").toLowerCase() === "input") {
        const vn = String(st.var_name || "").trim();
        if (vn && !vars.includes(vn)) vars.push(vn);
      }
    });
    return vars;
  }

  _normalizeParam(raw) {
    const t = String(raw ?? "").trim();
    if (!t || t === "()") return "()";
    return t.startsWith("(") && t.endsWith(")") ? t : `(${t})`;
  }

  _buildParamSelect(serviceName, dataKey, currentVal) {
    const val = this._normalizeParam(currentVal);
    const isSensor = this._isSensorService(serviceName);
    const opts = [];
    const seen = new Set();
    const pushOpt = (v, label) => {
      if (!seen.has(v)) {
        seen.add(v);
        opts.push({ v, label });
      }
    };

    if (!serviceName) {
      pushOpt("()", "No params");
    } else if (isSensor) {
      pushOpt("()", "No params");
      pushOpt("(1)", "Param: 1");
      pushOpt("(0)", "Param: 0");
    } else {
      pushOpt("(1)", "ON (1)");
      pushOpt("(0)", "OFF (0)");
      pushOpt("()", "No params");
    }

    this._getDeclaredVars().forEach(vn => {
      pushOpt(`({${vn}})`, `{${vn}}`);
    });

    if (val && !seen.has(val)) {
      const display = val.startsWith("(") && val.endsWith(")") ? val.slice(1, -1) : val;
      pushOpt(val, `Custom: ${display}`);
    }

    pushOpt("__custom__", "Custom value...");

    const htmlOpts = opts.map(o =>
      `<option value="${this._escAttr(o.v)}"${o.v === val ? " selected" : ""}>${this._escAttr(o.label)}</option>`
    ).join("");

    return `<select data-key="${this._escAttr(dataKey)}" data-param-select="true" title="Select service parameter">${htmlOpts}</select>`;
  }

  render() {
    const container = document.getElementById("canvasStepsList");
    if (!container) return;
    container.innerHTML = "";

    if (this.steps.length === 0) {
      container.innerHTML = `
        <div class="canvas-empty-prompt">
          <p class="empty-title">New App Canvas Ready</p>
          <p class="empty-sub">Click or drag constructs (Type 1–5), Services, or Relationships from the left Palette into this canvas.</p>
        </div>
      `;
      return;
    }

    const groupSummary = document.createElement("div");
    groupSummary.className = "step-group-delimiter";
    const stepLabels = this.steps.map((s, idx) => `${s.type || "Type1"}#${s.step_index ?? (idx + 1)}`).join(" ; ");
    groupSummary.innerHTML = `<span class="delim-brace">{</span> <span class="mono">${this._escAttr(stepLabels)}</span> <span class="delim-brace">}</span>`;
    container.appendChild(groupSummary);

    // Ensure options include any service referenced in loaded steps even if offline
    const knownNames = new Set(this.availableServices.map(s => s.name));
    const allNames = [...this.availableServices.map(s => s.name)];
    this.steps.forEach(st => {
      [st.service, st.service_a, st.service_b, st.else_service].forEach(n => {
        if (n && !knownNames.has(n)) {
          knownNames.add(n);
          allNames.push(n);
        }
      });
    });

    const options = allNames.map(n => `<option value="${this._escAttr(n)}">${this._escAttr(n)}</option>`).join("");
    const optionalOptions = `<option value="">(None)</option>` + options;

    this.steps.forEach((step, idx) => {
      const card = document.createElement("div");
      card.className = `step-card step-${String(step.type || "Type1").toLowerCase()}`;
      card.draggable = true;

      let inner = "";
      if (step.type === "Type1") {
        const pSel = this._buildParamSelect(step.service, "inputs", step.inputs || "()");
        inner = `
          <span>Run:</span>
          <select data-key="service">${options}</select>
          <span>param:</span>
          ${pSel}
        `;
      } else if (step.type === "Type2") {
        const pSelA = this._buildParamSelect(step.service_a, "inputs_a", step.inputs_a || "()");
        const pSelB = this._buildParamSelect(step.service_b, "inputs_b", step.inputs_b || (this._isSensorService(step.service_b) ? "()" : "(1)"));
        inner = `
          <span>If</span>
          <select data-key="service_a">${options}</select>
          ${pSelA}
          <span>succeeds &rarr; Run:</span>
          <select data-key="service_b">${options}</select>
          <span>param:</span>
          ${pSelB}
        `;
      } else if (step.type === "Type3") {
        const pSelA = this._buildParamSelect(step.service_a, "inputs_a", step.inputs_a || "()");
        const pSelB = this._buildParamSelect(step.service_b, "inputs_b", step.inputs_b || "(1)");
        const pSelE = this._buildParamSelect(step.else_service, "else_inputs", step.else_inputs || "(0)");
        inner = `
          <span>If</span>
          <select data-key="service_a">${options}</select>
          ${pSelA}
          <span>returns</span>
          <select data-key="operator">
            <option value=">">&gt;</option>
            <option value="<">&lt;</option>
            <option value=">=">&gt;=</option>
            <option value="<=">&lt;=</option>
            <option value="==">==</option>
            <option value="!=">!=</option>
          </select>
          <input type="text" data-key="threshold" value="${this._escAttr(step.threshold ?? 28)}" style="width:68px;" title="Number or {var_name}">
          <span>&rarr; Run:</span>
          <select data-key="service_b">${options}</select>
          ${pSelB}
          <span style="margin-left:4px;">ELSE:</span>
          <select data-key="else_service">${optionalOptions}</select>
          ${pSelE}
        `;
      } else if (step.type === "Type4") {
        const mode = (step.interaction_mode || "input").toLowerCase();
        if (mode === "input" || mode === "prompt") {
          inner = `
            <select data-key="interaction_mode" style="width:92px;">
              <option value="input">User Input</option>
              <option value="output">User Output</option>
            </select>
            <span>Var:</span>
            <input type="text" data-key="var_name" value="${this._escAttr(step.var_name || 'user_input')}" style="width:96px;" class="mono">
            <span>Prompt:</span>
            <input type="text" data-key="prompt" value="${this._escAttr(step.prompt || 'Enter parameter:')}" style="flex:1; min-width:160px;">
            <span>Default:</span>
            <input type="text" data-key="default_value" value="${this._escAttr(step.default_value || '')}" style="width:58px;">
          `;
        } else {
          inner = `
            <select data-key="interaction_mode" style="width:96px;">
              <option value="input">User Input</option>
              <option value="output">User Output</option>
            </select>
            <span>Display:</span>
            <input type="text" data-key="message" value="${this._escAttr(step.message || 'Operation status alert')}" style="flex:1; min-width:220px;" title="Supports {var_name} or {ServiceName}">
          `;
        }
      } else if (step.type === "Type5") {
        const chipTokens = ["(", ")", "AND", "OR", ">", "<", ...allNames];
        const chipsHtml = chipTokens.map(tok => `<button type="button" class="logic-chip mono" data-insert="${this._escAttr(tok)}">${this._escAttr(tok)}</button>`).join("");
        const pSelB = this._buildParamSelect(step.service_b, "inputs_b", step.inputs_b || "(1)");
        const pSelE = this._buildParamSelect(step.else_service, "else_inputs", step.else_inputs || "(0)");
        inner = `
          <div class="type5-grid">
            <div class="type5-expr-row">
              <span class="mono" style="font-weight:600; color:var(--chart-3);">IF</span>
              <input type="text" data-key="expression" class="type5-expr-input mono" value="${this._escAttr(step.expression || '(Read_Light_Level < 20 AND Read_Temperature > 30)')}" placeholder="(ServiceA < 20 AND (ServiceB > 30 OR ...))">
            </div>
            <div class="type5-chips-row">
              ${chipsHtml}
            </div>
            <div class="type5-action-row">
              <span>THEN &rarr;</span>
              <select data-key="service_b">${options}</select>
              ${pSelB}
              <span style="margin-left:6px;">ELSE &rarr;</span>
              <select data-key="else_service">${optionalOptions}</select>
              ${pSelE}
            </div>
          </div>
        `;
      } else if (step.type === "Group" || step.type === "block") {
        const nestedCount = Array.isArray(step.steps) ? step.steps.length : 0;
        inner = `
          <span>Group Block:</span>
          <input type="text" data-key="description" value="${this._escAttr(step.description || 'Grouped Block')}" style="flex:1; min-width:160px;">
          <span class="tone-muted">(${nestedCount} nested steps &mdash; editable in JSON view)</span>
        `;
      }

      const displayStepNum = step.step_index ?? (idx + 1);
      card.innerHTML = `
        <div class="step-top">
          <div>
            <span class="step-tag tag-${String(step.type || 'Type1').toLowerCase()}">${step.type}</span>
            <strong style="font-size:0.85rem; margin-left:6px;">Step #${displayStepNum}</strong>
          </div>
          <div class="step-move-btns">
            <button type="button" class="btn-move-step btn-up" title="Move Up" ${idx === 0 ? "disabled" : ""}>&uarr;</button>
            <button type="button" class="btn-move-step btn-down" title="Move Down" ${idx === this.steps.length - 1 ? "disabled" : ""}>&darr;</button>
            <button type="button" class="btn-del-step" title="Remove Step">&times;</button>
          </div>
        </div>
        <div class="step-controls">
          ${inner}
        </div>
      `;

      // Drag-to-reorder step cards
      card.addEventListener("dragstart", (e) => {
        if (e.target.closest("input, select, textarea, button")) {
          e.preventDefault();
          return;
        }
        this._dragStepIdx = idx;
        card.classList.add("dragging");
        e.dataTransfer.effectAllowed = "move";
        e.dataTransfer.setData("application/json", JSON.stringify({ kind: "reorder", from: idx }));
      });
      card.addEventListener("dragend", () => {
        card.classList.remove("dragging");
        this._dragStepIdx = null;
      });
      card.addEventListener("dragover", (e) => {
        if (this._dragStepIdx !== null && this._dragStepIdx !== idx) {
          e.preventDefault();
          e.dataTransfer.dropEffect = "move";
        }
      });
      card.addEventListener("drop", (e) => {
        if (this._dragStepIdx !== null && this._dragStepIdx !== idx) {
          e.preventDefault();
          e.stopPropagation();
          const from = this._dragStepIdx;
          this._dragStepIdx = null;
          this.moveStep(from, idx - from);
        }
      });

      // Set input bindings
      const serviceParamMap = {
        service: "inputs",
        service_a: "inputs_a",
        service_b: "inputs_b",
        else_service: "else_inputs"
      };
      card.querySelectorAll("select, input").forEach(el => {
        const key = el.dataset.key;
        if (key && step[key] !== undefined && !el.dataset.paramSelect) {
          el.value = step[key];
        }
        const updateVal = (e) => {
          const nextVal = e.target.value;
          if (el.dataset.paramSelect) {
            if (nextVal === "__custom__") {
              const prev = this._normalizeParam(step[key] ?? "()");
              const prevInner = prev.startsWith("(") && prev.endsWith(")") ? prev.slice(1, -1) : prev;
              const entered = window.prompt("Enter custom parameter value (e.g. 1, 0, {var_name}, or empty for none):", prevInner);
              if (entered === null) {
                el.value = prev;
                return;
              }
              step[key] = this._normalizeParam(entered);
              this.render();
              this.syncToJson();
              this.notifyChange();
              return;
            }
            step[key] = this._normalizeParam(nextVal);
            this.syncToJson();
            this.notifyChange();
            return;
          }

          step[key] = nextVal;
          if (key in serviceParamMap) {
            const pKey = serviceParamMap[key];
            const isSens = !nextVal || this._isSensorService(nextVal);
            step[pKey] = isSens ? "()" : (key === "else_service" ? "(0)" : "(1)");
            this.render();
          } else if (key === "interaction_mode") {
            this.render();
          }
          this.syncToJson();
          this.notifyChange();
        };
        el.addEventListener("change", (e) => {
          updateVal(e);
          if (key === "var_name") {
            this.render();
          }
        });
        if (el.tagName === "INPUT") {
          el.addEventListener("input", updateVal);
        }
      });

      // Logic expression quick-insert chips (Type 5)
      card.querySelectorAll(".logic-chip").forEach(chip => {
        chip.addEventListener("click", () => {
          const inp = card.querySelector(".type5-expr-input");
          if (!inp) return;
          const tok = chip.dataset.insert || "";
          const cur = inp.value;
          const sep = cur && !cur.endsWith(" ") && !cur.endsWith("(") && tok !== ")" ? " " : "";
          inp.value = cur + sep + tok + (tok === "(" ? "" : " ");
          step.expression = inp.value.trim();
          this.syncToJson();
          this.notifyChange();
          inp.focus();
        });
      });

      card.querySelector(".btn-up")?.addEventListener("click", () => this.moveStep(idx, -1));
      card.querySelector(".btn-down")?.addEventListener("click", () => this.moveStep(idx, 1));
      card.querySelector(".btn-del-step")?.addEventListener("click", () => this.removeStep(idx));

      container.appendChild(card);
    });
  }
}
