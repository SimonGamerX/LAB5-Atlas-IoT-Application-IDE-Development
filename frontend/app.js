/**
 * Atlas IoT Application IDE - 4 Tabs Controller
 * Course: B8019 Programming the Internet of Things
 */

document.addEventListener("DOMContentLoaded", () => {
  // Light / Dark theme switcher
  const btnThemeToggle = document.getElementById("btnThemeToggle");
  const lblThemeToggle = document.getElementById("lblThemeToggle");
  function syncThemeUI() {
    const isDark = document.documentElement.getAttribute("data-theme") === "dark";
    if (lblThemeToggle) lblThemeToggle.textContent = isDark ? "Light" : "Dark";
    if (btnThemeToggle) btnThemeToggle.setAttribute("aria-pressed", String(isDark));
  }
  syncThemeUI();
  btnThemeToggle?.addEventListener("click", () => {
    const isDark = document.documentElement.getAttribute("data-theme") === "dark";
    if (isDark) {
      document.documentElement.removeAttribute("data-theme");
      localStorage.setItem("atlas_ide_theme", "light");
    } else {
      document.documentElement.setAttribute("data-theme", "dark");
      localStorage.setItem("atlas_ide_theme", "dark");
    }
    syncThemeUI();
  });

  let spaceData = null;
  let appEditor = new IoTAppEditor();
  let currentFilter = "all";
  let currentGraphSource = "space"; // "space" (from tweets) or "app" (from active editor)
  let cachedAppEdges = [];
  let activeRunningApps = new Set();
  let lastSpaceSignature = "";
  let hasInitializedTargetFromMeta = false;
  let dismissedOutputKey = null;

  function escHtml(val) {
    return String(val ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  // Startup Smart Space Discovery Freeze Splash
  const splashEl = document.getElementById("discoverySplash");
  const splashSpinner = document.getElementById("splashSpinner");
  const splashTitle = document.getElementById("splashTitle");
  const splashCounts = document.getElementById("splashCounts");
  const splashActions = document.getElementById("splashFallbackActions");

  function unfreezeSplash() {
    if (splashEl) splashEl.style.display = "none";
  }

  document.getElementById("btnSplashEnableSim")?.addEventListener("click", async () => {
    await fetch("/api/target/set", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ip: "127.0.0.1", port: 6668, simulator: true })
    });
    await fetchSpace();
    unfreezeSplash();
  });

  document.getElementById("btnSplashContinue")?.addEventListener("click", () => {
    unfreezeSplash();
  });

  // Whenever editor contents change, notify graph if viewing app source
  appEditor.setOnChange((appDef) => {
    const appNameEl = document.getElementById("lblActiveAppName");
    if (appNameEl) appNameEl.textContent = appEditor.isOpen ? (appDef.name || "CustomApp") : "No App Open";
    if (currentGraphSource === "app") {
      renderRelationships();
    }
  });

  // Tab switching
  document.querySelectorAll(".nav-tab").forEach(tab => {
    tab.addEventListener("click", () => {
      document.querySelectorAll(".nav-tab").forEach(t => t.classList.remove("active"));
      document.querySelectorAll(".tab-panel").forEach(p => p.classList.remove("active"));
      tab.classList.add("active");
      const target = document.getElementById(tab.dataset.tab);
      if (target) target.classList.add("active");
      if (tab.dataset.tab === "tab-relationships") {
        renderRelationships();
      }
    });
  });

  // Services filter buttons
  document.querySelectorAll(".filter-btn").forEach(btn => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".filter-btn").forEach(b => b.classList.remove("active"));
      btn.classList.add("active");
      currentFilter = btn.dataset.filter;
      renderFunctionalitiesTable();
    });
  });

  // Hardware Target Controls
  const selTargetMode = document.getElementById("selTargetMode");
  const inputRpiIp = document.getElementById("inputRpiIp");
  const selRpiPort = document.getElementById("selRpiPort");
  const btnConnectHw = document.getElementById("btnConnectHw");
  const btnTestHw = document.getElementById("btnTestHw");
  const hwStatusFeedback = document.getElementById("hwStatusFeedback");

  function updateTargetModeUI() {
    const isSim = selTargetMode.value === "sim";
    inputRpiIp.disabled = isSim;
    selRpiPort.disabled = isSim;
    btnTestHw.disabled = isSim;
    if (isSim) {
      hwStatusFeedback.textContent = "Simulator Mode Active (Local Mock)";
      hwStatusFeedback.className = "hw-feedback ok";
    } else {
      hwStatusFeedback.textContent = `Target: ${inputRpiIp.value}:${selRpiPort.value}`;
      hwStatusFeedback.className = "hw-feedback";
    }
  }

  selTargetMode?.addEventListener("change", async () => {
    updateTargetModeUI();
    const isSim = selTargetMode.value === "sim";
    await fetch("/api/target/set", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ip: inputRpiIp.value.trim() || "127.0.0.1",
        port: parseInt(selRpiPort.value) || 6668,
        simulator: isSim
      })
    });
    fetchSpace();
  });

  const btnAutoDetect = document.getElementById("btnAutoDetect");

  btnAutoDetect?.addEventListener("click", async () => {
    hwStatusFeedback.textContent = "Scanning local network for Raspberry Pi...";
    hwStatusFeedback.className = "hw-feedback";
    try {
      const resp = await fetch("/api/target/scan");
      const data = await resp.json();
      if (data.detected && data.detected.length > 0) {
        const found = data.detected[0];
        inputRpiIp.value = found.ip;
        hwStatusFeedback.innerHTML = `<span class="tone-positive">Raspberry Pi detected at ${found.ip} (MAC: ${found.mac})</span>`;
      } else {
        hwStatusFeedback.textContent = "No Raspberry Pi found automatically. Please enter IP manually.";
      }
    } catch (e) {
      hwStatusFeedback.textContent = `Scan failed: ${e}`;
    }
  });

  btnConnectHw?.addEventListener("click", async () => {
    const ip = inputRpiIp.value.trim();
    const port = parseInt(selRpiPort.value) || 6668;
    if (!ip) {
      alert("Please enter the Raspberry Pi IP address.");
      return;
    }
    hwStatusFeedback.textContent = `Connecting to ${ip}:${port}...`;
    hwStatusFeedback.className = "hw-feedback";

    const res = await fetch("/api/target/set", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ip, port, simulator: false })
    });
    const d = await res.json();
    if (d.success) {
      hwStatusFeedback.textContent = `Target set: ${ip}:${port}. Testing connection...`;
      fetchSpace();
      btnTestHw?.click();
    }
  });

  btnTestHw?.addEventListener("click", async () => {
    const ip = inputRpiIp.value.trim();
    const port = parseInt(selRpiPort.value) || 6668;
    hwStatusFeedback.textContent = `Running breadboard boot self-test on ${ip}:${port}...`;
    hwStatusFeedback.className = "hw-feedback";

    try {
      const res = await fetch("/api/target/selftest", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ip, port })
      });
      const d = await res.json();
      if (d.results && (d.success || d.partial)) {
        const r = d.results;
        const msg = `Breadboard ${d.success ? "verified" : "partial"} — Red LED: ${r.red_led ? "OK" : "ERR"} | Green LED: ${r.green_led ? "OK" : "ERR"} | Light: ${r.light_ok ? r.light + "%" : "ERR"} | Temp: ${r.temp_ok ? r.temp + " C" : "ERR"}`;
        hwStatusFeedback.innerHTML = `<span class="${d.success ? "tone-positive" : "tone-negative"}">${escHtml(msg)}</span>`;
        hwStatusFeedback.className = d.success ? "hw-feedback ok" : "hw-feedback err";
        alert(
          `${d.success ? "Breadboard Self-Test Succeeded" : "Breadboard Self-Test Partial / Incomplete"}\n\n` +
          `1. Red Alert LED (GPIO 16): ${r.red_led ? "OK (Flashed)" : "FAILED"}\n` +
          `2. Green Cooling LED (GPIO 12): ${r.green_led ? "OK (Flashed)" : "FAILED"}\n` +
          `3. Ambient Light (ADS1115 CH0): ${r.light_ok ? r.light + "%" : "FAILED"}\n` +
          `4. Thermostat Dial (Rotary GPIO 20/21): ${r.temp_ok ? r.temp + "°C" : "FAILED"}\n\n` +
          `Active Server Port: ${d.active_port}`
        );
        lastSpaceSignature = "";
        fetchSpace();
      } else {
        hwStatusFeedback.innerHTML = `<span class="tone-negative">No server running on Pi ${escHtml(ip)}</span>`;
        alert(`Could not connect to Raspberry Pi at ${ip}:${port}.\n\nThe Pi is reachable, but neither Atlas (port 6668) nor rpi_service_server (port 8080) is currently running.\n\nTo start the middleware on your Raspberry Pi, run:\n\ncd ~/LAB4-Microservices-Architecture/PartTwo/AtlasThingMiddleware_RPI\n./Atlas\n\n(or for Lab 4 Part 1: cd ~/LAB4-Microservices-Architecture/PartOne/rpi_server && ./rpi_service_server RPi 8080)`);
      }
    } catch (e) {
      hwStatusFeedback.innerHTML = `<span class="tone-negative">Network Error: ${e}</span>`;
      hwStatusFeedback.className = "hw-feedback err";
    }
  });

  // Editor Actions (Req 2, 3, 4: Context-scoped SAVE APP & .iot naming)
  document.getElementById("btnNewApp")?.addEventListener("click", () => {
    appEditor.openNew();
    loadSavedApps();
  });
  document.getElementById("btnWelcomeNewApp")?.addEventListener("click", () => {
    appEditor.openNew();
    loadSavedApps();
  });
  document.getElementById("btnCloseEditor")?.addEventListener("click", () => {
    if (appEditor.steps.length === 0 || confirm("Close editor? Any unsaved changes will be discarded.")) {
      appEditor.closeEditor();
      loadSavedApps();
    }
  });
  document.getElementById("btnClearEditor")?.addEventListener("click", () => {
    if (confirm("Clear editor canvas?")) appEditor.clear();
  });

  async function saveEditorApp({ isFinalize = false } = {}) {
    let appDef;
    try {
      appDef = appEditor.getAppDefinition(true);
    } catch (err) {
      alert(`Cannot save: invalid JSON in editor.\n${err.message}`);
      return;
    }

    if (isFinalize) {
      if (!appDef.name) {
        alert("Please provide a short App Name.");
        return;
      }
      if (!appDef.steps || appDef.steps.length === 0) {
        alert("Cannot finalize an empty application. Add at least one step.");
        return;
      }
    }

    let targetFilename = appEditor.savedFilename;
    if (!targetFilename) {
      const workDir = document.getElementById("labelWorkingDir")?.textContent.trim() || "apps_storage";
      const entered = prompt(
        `Save App into Atlas working directory:\n${workDir}\n\nEnter a short filename ('.iot' extension is added automatically; e.g. demo.txt -> demo.txt.iot):`,
        appDef.name
      );
      if (entered === null) return;
      targetFilename = entered.trim() || appDef.name;
    }

    const resp = await fetch("/api/apps/save", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ app: appDef, filename: targetFilename })
    });
    const res = await resp.json();
    if (res.success) {
      appEditor.savedFilename = res.filename;
      if (res.app && res.app.name) {
        const nameEl = document.getElementById("appInputName");
        if (nameEl) nameEl.value = res.app.name;
      }
      alert(isFinalize
        ? `Application '${appDef.name}' finalized and saved as '${res.filename}'.`
        : `Application saved to '${res.filename}'.`);
      loadSavedApps();
    } else {
      alert(`Save failed: ${res.error || "unknown error"}`);
    }
  }

  document.getElementById("btnSaveApp")?.addEventListener("click", () => saveEditorApp({ isFinalize: false }));
  document.getElementById("btnFinalizeApp")?.addEventListener("click", () => saveEditorApp({ isFinalize: true }));

  // Upload App File
  const fileInput = document.getElementById("fileAppUpload");
  document.getElementById("btnUploadAppFile")?.addEventListener("click", () => fileInput?.click());
  document.getElementById("btnWelcomeUpload")?.addEventListener("click", () => fileInput?.click());
  fileInput?.addEventListener("change", (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (evt) => {
      try {
        const data = JSON.parse(evt.target.result);
        data.filename = file.name.endsWith(".iot") ? file.name : `${file.name}.iot`;
        appEditor.loadApp(data);
        loadSavedApps();
        alert(`Loaded '${data.name || file.name}' into editor.`);
      } catch (err) {
        alert("Invalid .iot JSON file.");
      }
    };
    reader.readAsText(file);
    fileInput.value = "";
  });

  // Clear Logs & Minimize Console Toggle
  document.getElementById("btnClearLogs")?.addEventListener("click", async () => {
    try {
      await fetch("/api/logs/clear", { method: "POST" });
    } catch (_) {}
    const body = document.getElementById("traceBody");
    if (body) body.innerHTML = '<div class="log-welcome">Console cleared.</div>';
  });
  document.getElementById("btnToggleConsole")?.addEventListener("click", () => {
    const box = document.getElementById("ideConsoleBox");
    const btn = document.getElementById("btnToggleConsole");
    if (!box || !btn) return;
    const minimized = box.classList.toggle("minimized");
    btn.textContent = minimized ? "Expand" : "Minimize";
  });

  // Working Directory Switcher (Req 4: Changeable Atlas working directory)
  const btnChangeWorkDir = document.getElementById("btnChangeWorkDir");
  const workDirEditorRow = document.getElementById("workDirEditorRow");
  const inputWorkingDir = document.getElementById("inputWorkingDir");
  const btnApplyWorkDir = document.getElementById("btnApplyWorkDir");

  btnChangeWorkDir?.addEventListener("click", () => {
    if (!workDirEditorRow) return;
    const isHidden = workDirEditorRow.style.display === "none";
    workDirEditorRow.style.display = isHidden ? "flex" : "none";
    if (isHidden && inputWorkingDir) {
      inputWorkingDir.value = document.getElementById("labelWorkingDir")?.textContent.trim() || "";
      inputWorkingDir.focus();
    }
  });

  btnApplyWorkDir?.addEventListener("click", async () => {
    const newDir = inputWorkingDir?.value.trim();
    if (!newDir) return;
    try {
      const resp = await fetch("/api/config", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ working_dir: newDir })
      });
      const d = await resp.json();
      if (d.working_dir) {
        workDirEditorRow.style.display = "none";
        loadSavedApps();
      } else {
        alert(`Unable to change working directory: ${d.error || "invalid path"}`);
      }
    } catch (e) {
      alert(`Unable to change working directory: ${e}`);
    }
  });

  // -------------------------------------------------------------
  // Data Fetching & Differential Rendering
  // -------------------------------------------------------------
  async function fetchSpace() {
    try {
      const r = await fetch("/api/space");
      spaceData = await r.json();

      document.getElementById("metaSpaceId").textContent = spaceData.space_id;
      const metaSimBadge = document.getElementById("metaSimBadge");
      const metaDisc = document.getElementById("metaDiscovery");
      if (spaceData.meta) {
        document.getElementById("metaNetworkAddr").textContent = spaceData.meta.ide_network_address;
        const simActive = !!spaceData.meta.simulator_active;
        const prevMode = selTargetMode ? selTargetMode.value : "";
        const nextMode = simActive ? "sim" : "real";
        if (selTargetMode && prevMode !== nextMode) {
          selTargetMode.value = nextMode;
          updateTargetModeUI();
        }
        if (metaSimBadge) {
          metaSimBadge.style.display = simActive ? "inline-flex" : "none";
        }
        if (metaDisc) {
          const udpOn = !!spaceData.meta.multicast_active;
          const mqttOn = !!spaceData.meta.mqtt_connected;
          if (udpOn && mqttOn) {
            metaDisc.className = "status-pill online";
            metaDisc.innerHTML = `<span class="status-dot"></span> UDP + MQTT Listening`;
          } else if (udpOn || mqttOn) {
            metaDisc.className = "status-pill online";
            metaDisc.innerHTML = `<span class="status-dot"></span> ${udpOn ? "UDP Multicast" : "MQTT"} Listening`;
          } else {
            metaDisc.className = "status-pill sim-pill";
            metaDisc.textContent = "Listeners Offline";
          }
        }
        if (!hasInitializedTargetFromMeta) {
          hasInitializedTargetFromMeta = true;
          if (spaceData.meta.target_ip && spaceData.meta.target_ip !== "127.0.0.1") {
            inputRpiIp.value = spaceData.meta.target_ip;
            selRpiPort.value = String(spaceData.meta.target_port || 6668);
          }
          updateTargetModeUI();
        }
      }

      // Update Tab Counts safely if present
      const cT = document.getElementById("countThings");
      if (cT) cT.textContent = spaceData.counts.things;
      const cS = document.getElementById("countServices");
      if (cS) cS.textContent = spaceData.counts.services;
      const cR = document.getElementById("countRelationships");
      if (cR) cR.textContent = spaceData.counts.relationships;

      if (splashCounts) {
        splashCounts.textContent = `Discovered: ${spaceData.counts.things} Things · ${spaceData.counts.services} Services · ${spaceData.counts.relationships} Relationships`;
      }

      const spaceSig = JSON.stringify({
        things: (spaceData.things || []).map(t => [t.thing_id, t.ip, t.port, t.source, t.name, t.model, t.os]),
        entities: (spaceData.entities || []).map(e => [e.thing_id, e.entity_id, e.entity_type, e.source]),
        services: (spaceData.services || []).map(s => [s.thing_id, s.name, s.entity_id, s.api, s.source]),
        relationships: (spaceData.relationships || []).map(rel => [rel.thing_id, rel.name, rel.fs_name, rel.ss_name, rel.relation_type, rel.condition_op, rel.condition_val]),
        sim: !!(spaceData.meta && spaceData.meta.simulator_active)
      });

      if (spaceSig !== lastSpaceSignature) {
        lastSpaceSignature = spaceSig;
        renderThings();
        renderFunctionalitiesTable();
        appEditor.setServices(spaceData.services);
        appEditor.setRelationships(spaceData.relationships);
        renderRelationships();
      }
      return spaceData;
    } catch (e) {
      console.warn("Could not fetch space data:", e);
      return null;
    }
  }

  // TAB: Render Things (Displays all discovered RPis and their hosted entities)
  function renderThings() {
    const grid = document.getElementById("thingsGrid");
    if (!grid || !spaceData) return;
    grid.innerHTML = "";

    const things = spaceData.things || [];
    if (things.length === 0) {
      grid.innerHTML = "<p class='tone-muted' style='padding:20px;'>No Atlas Smart Things discovered yet. Listening for UDP Multicast / MQTT tweets (or select Mock Simulator above).</p>";
      return;
    }

    things.forEach((thing, idx) => {
      const isThing1 = thing.thing_id === "MySmartThing01" || idx === 0;
      const isSimulated = thing.source === "simulated";
      const card = document.createElement("div");
      card.className = "thing-card";

      const entities = (spaceData.entities || []).filter(e => e.thing_id === thing.thing_id);
      const tags = entities.map(e => {
        const isSens = (e.entity_type || "").toLowerCase().includes("sensor");
        return `<span class="entity-tag ${isSens ? 'sensor' : 'actuator'}">${e.name} <small>(${e.entity_type})</small></span>`;
      }).join("");

      const rawModel = (thing.model || "").trim();
      const hardwareModel = rawModel || "Raspberry Pi 4 Model B";

      const rawOs = (thing.os || "").trim();
      const operatingSystem = rawOs || "Raspbian / Linux";

      const ownerVendor = `${thing.owner || "iotpj"} / ${thing.vendor || "RaspberryPiCo"}`;
      const thingDescription = (thing.description || "").trim() || `Atlas Smart Space Node (${thing.thing_id})`;

      const roleTitle = isThing1 ? "Edge Node 1 (Primary)" : `Edge Node ${idx + 1} (Peer)`;
      const roleBadgeClass = isThing1 ? "" : "aux";
      const resSpanId = `ping_res_${thing.thing_id}`;
      const entitiesBlock = entities.length > 0
        ? `<div class="thing-entities">
            <div class="entities-heading">Hosted Hardware Entities (${entities.length})</div>
            <div class="entities-tags">${tags}</div>
          </div>`
        : "";

      const sourceBadge = isSimulated
        ? `<span class="thing-status-pill sim-badge" title="Generated by local simulator">Simulated</span>`
        : `<span class="thing-status-pill"><span class="dot"></span> Live Tweet</span>`;

      card.innerHTML = `
        <div class="thing-card-header">
          <img src="assets/rpi4.svg" alt="Raspberry Pi" class="thing-avatar">
          <div class="thing-title">
            <h3>${thing.name}</h3>
            <span class="thing-role-badge ${roleBadgeClass}">${roleTitle}</span>
            <div class="thing-id-tag mono">ATID: ${thing.thing_id} &middot; Space: ${thing.space_id || 'iotpjSmartSpace'}</div>
          </div>
          ${sourceBadge}
        </div>
        <table class="thing-meta-table">
          <tr><td>Description</td><td>${thingDescription}</td></tr>
          <tr><td>Target Address</td><td class="mono"><strong>${thing.ip}:${thing.port}</strong></td></tr>
          <tr><td>Hardware Model</td><td>${hardwareModel}</td></tr>
          <tr><td>Operating System</td><td>${operatingSystem}</td></tr>
          <tr><td>Protocol / Language</td><td class="mono">${thing.communication_language || 'JSON / TCP'} (Port ${thing.port})</td></tr>
          <tr><td>Owner / Vendor</td><td>${ownerVendor}</td></tr>
        </table>
        ${entitiesBlock}
        <div class="thing-card-footer">
          <button class="btn btn-secondary btn-xs" onclick="pingThingNode('${thing.thing_id}', '${thing.ip}', ${thing.port}, '${resSpanId}')">
            Ping / Test Node
          </button>
          <span id="${resSpanId}" class="thing-ping-res">Ready</span>
        </div>
      `;
      grid.appendChild(card);
    });
  }

  function parseApiSignature(apiStr, isSensor) {
    const raw = (apiStr || "").trim();
    // 1. Atlas Middleware tweet format: "ServiceName:[p1,type,null]:(out,type,null)"
    const atlasMatch = raw.match(/^[^:]+:\[([^\]]*)\]:\(([^)]*)\)/);
    if (atlasMatch) {
      const inPart = (atlasMatch[1] || "").trim();
      const outPart = (atlasMatch[2] || "").trim();
      const cleanIn = (!inPart || inPart.toLowerCase() === "null") ? "None ()" : inPart;
      const cleanOut = (!outPart || outPart.toLowerCase() === "null") ? (isSensor ? "int" : "void") : outPart;
      return { params: cleanIn, outputType: cleanOut };
    }
    // 2. C-style format: "int Read_Light_Level()"
    const m = raw.match(/^([^\s(]+)\s+[^(]+\(([^)]*)\)/);
    if (m) {
      const retType = m[1] || (isSensor ? "int" : "void");
      const rawParams = (m[2] || "").trim();
      return {
        params: rawParams ? rawParams : "None ()",
        outputType: retType
      };
    }
    return {
      params: isSensor ? "None ()" : "state: int",
      outputType: isSensor ? "int" : "void"
    };
  }

  // TAB: Render Functionalities Table with Owning Thing column
  function renderFunctionalitiesTable() {
    const tbody = document.getElementById("functionalitiesTableBody");
    if (!tbody || !spaceData) return;
    tbody.innerHTML = "";

    const allSrv = spaceData.services || [];
    const sensors = allSrv.filter(s => s.is_sensor);
    const actuators = allSrv.filter(s => s.is_actuator);

    const elAll = document.getElementById("numAllServices");
    if (elAll) elAll.textContent = allSrv.length;
    const elSens = document.getElementById("numSensors");
    if (elSens) elSens.textContent = sensors.length;
    const elAct = document.getElementById("numActuators");
    if (elAct) elAct.textContent = actuators.length;

    const filtered = allSrv.filter(s => {
      if (currentFilter === "sensor") return s.is_sensor;
      if (currentFilter === "actuator") return s.is_actuator;
      return true;
    });

    if (filtered.length === 0) {
      tbody.innerHTML = '<tr><td colspan="8" class="tone-muted" style="text-align:center; padding:24px;">No microservices match this filter.</td></tr>';
      return;
    }

    filtered.forEach((s, idx) => {
      const isSensor = s.is_sensor;
      const dispId = `disp_val_${idx}`;
      const sig = parseApiSignature(s.api, isSensor);
      let icon = isSensor ? "assets/sensor_light.svg" : "assets/actuator_fan.svg";
      let entityName = s.entity_id || "Hardware";
      let params = sig.params;
      let outputType = sig.outputType;
      let actionButtons = "";

      if (s.name.includes("Light")) {
        icon = "assets/sensor_light.svg";
        entityName = s.entity_id || "LightSensor (ADS1115 CH0)";
        params = "None ()";
        outputType = "int (0 - 100%)";
        actionButtons = `
          <div class="func-action-box">
            <button class="btn btn-primary btn-xs" onclick="callHwService('${s.name}', '()', '${dispId}', '${s.thing_id}')">Read Light</button>
            <span id="${dispId}" class="func-val-display">—</span>
          </div>`;
      } else if (s.name.includes("Temp")) {
        icon = "assets/sensor_temp.svg";
        entityName = s.entity_id || "TempSensor (Rotary Dial GPIO 20/21)";
        params = sig.params;
        outputType = "int (15 - 45 °C)";
        actionButtons = `
          <div class="func-action-box">
            <button class="btn btn-primary btn-xs" onclick="callHwService('${s.name}', '()', '${dispId}', '${s.thing_id}')">Read Temp</button>
            <span id="${dispId}" class="func-val-display">—</span>
          </div>`;
      } else if (s.name.includes("Alarm")) {
        icon = "assets/actuator_alarm.svg";
        entityName = s.entity_id || "AlarmLED (Red LED GPIO 16)";
        params = "state: int (1 = ON, 0 = OFF)";
        outputType = "void";
        actionButtons = `
          <div class="func-action-box">
            <button class="btn btn-danger btn-xs" onclick="callHwService('${s.name}', '(1)', null, '${s.thing_id}')">On</button>
            <button class="btn btn-secondary btn-xs" onclick="callHwService('${s.name}', '(0)', null, '${s.thing_id}')">Off</button>
          </div>`;
      } else if (s.name.includes("Cooling")) {
        icon = "assets/actuator_fan.svg";
        entityName = s.entity_id || "CoolingLED (Green LED GPIO 12)";
        params = "state: int (1 = ON, 0 = OFF)";
        outputType = "void";
        actionButtons = `
          <div class="func-action-box">
            <button class="btn btn-outline-positive btn-xs" onclick="callHwService('${s.name}', '(1)', null, '${s.thing_id}')">On</button>
            <button class="btn btn-secondary btn-xs" onclick="callHwService('${s.name}', '(0)', null, '${s.thing_id}')">Off</button>
          </div>`;
      } else {
        const hasArgs = params !== "None ()";
        const argInputId = `srv_arg_${idx}`;
        const defaultArg = hasArgs ? "1" : "";
        actionButtons = `
          <div class="func-action-box">
            ${hasArgs ? `<input type="text" id="${argInputId}" value="${defaultArg}" class="hw-input mono" style="width:56px; height:24px; font-size:11px;" placeholder="arg">` : ""}
            <button class="btn btn-secondary btn-xs" onclick="callHwService('${escHtml(s.name)}', ${hasArgs ? `'(' + (document.getElementById('${argInputId}')?.value || '') + ')'` : `'()'`} , '${dispId}', '${escHtml(s.thing_id)}')">Test</button>
            <span id="${dispId}" class="func-val-display">—</span>
          </div>`;
      }

      const isThing2 = s.thing_id === "MySmartThing02";
      const simTag = s.source === "simulated" ? ` <span class="func-sim-tag">SIM</span>` : "";
      const tr = document.createElement("tr");
      tr.innerHTML = `
        <td>
          <div class="func-name-col">
            <img src="${icon}" alt="" class="func-icon">
            <strong>${s.name}</strong>${simTag}
          </div>
        </td>
        <td>
          <span class="func-thing-badge ${isThing2 ? 'thing2' : ''}">${s.thing_id}</span>
        </td>
        <td>
          <span class="func-type-badge ${isSensor ? 'sensor' : 'actuator'}">${isSensor ? 'Sensor' : 'Actuator'}</span>
        </td>
        <td class="tone-muted" style="font-size:12px;">${entityName}</td>
        <td><code class="func-param-badge">${params}</code></td>
        <td><span class="func-output-badge">${outputType}</span></td>
        <td class="tone-muted" style="font-size:12px; max-width:240px;">${s.description || 'Hardware microservice'}</td>
        <td class="col-right">${actionButtons}</td>
      `;
      tbody.appendChild(tr);
    });
  }

  // TAB: Render Relationships with Interactive Topological Dependency Graph
  window.setGraphSource = function(src) {
    currentGraphSource = src;
    const btnApp = document.getElementById("btnGraphSourceApp");
    const btnSpace = document.getElementById("btnGraphSourceSpace");
    if (btnApp) btnApp.classList.toggle("active", src === "app");
    if (btnSpace) btnSpace.classList.toggle("active", src === "space");
    window.resetGraphHighlight?.();
    renderRelationships();
  };

  function renderRelationships() {
    renderRelationshipsGraph();
    renderRelationshipsCards();
  }
  window.renderRelationships = renderRelationships;

  document.getElementById("btnGraphSourceApp")?.addEventListener("click", () => window.setGraphSource("app"));
  document.getElementById("btnGraphSourceSpace")?.addEventListener("click", () => window.setGraphSource("space"));
  document.getElementById("btnResetGraph")?.addEventListener("click", () => {
    window.resetGraphHighlight?.();
    renderRelationships();
  });

  function extractAppRelationships(appDef) {
    const rawSteps = (appDef && Array.isArray(appDef.steps)) ? appDef.steps : [];
    const steps = [];
    rawSteps.forEach(s => {
      if ((s.type === "Group" || s.type === "block") && Array.isArray(s.steps)) {
        s.steps.forEach((sub, si) => steps.push({ ...sub, step_index: `${s.step_index || "G"}.${si + 1}` }));
      } else {
        steps.push(s);
      }
    });
    const edges = [];
    const used = new Set();

    steps.forEach((step, idx) => {
      if (step.type === "Type2") {
        // Order-based: service_a succeeds -> run service_b
        if (step.service_a && step.service_b) {
          used.add(step.service_a);
          used.add(step.service_b);
          edges.push({
            id: `app_step_${step.step_index}_order`,
            relName: `Step #${step.step_index}: Order-based Dependency`,
            stepIndex: step.step_index,
            type: "order",
            from: step.service_a,
            to: step.service_b,
            expr: `Order: Step #${step.step_index}`,
            description: `Runs '${step.service_b}' only after '${step.service_a}' completes successfully.`
          });
        }
      } else if (step.type === "Type3") {
        // Condition-based: service_a returns value -> run service_b
        if (step.service_a && step.service_b) {
          used.add(step.service_a);
          used.add(step.service_b);
          const op = step.operator || ">";
          const thresh = step.threshold !== undefined ? step.threshold : 28;
          const unit = step.service_a.includes("Temp") ? "°C" : (step.service_a.includes("Light") ? "%" : "");
          const shortName = step.service_a.replace("Read_", "").replace("_Level", "");
          edges.push({
            id: `app_step_${step.step_index}_cond`,
            relName: `Step #${step.step_index}: Condition-based Rule`,
            stepIndex: step.step_index,
            type: "condition",
            from: step.service_a,
            to: step.service_b,
            expr: `${shortName} ${op} ${thresh}${unit}`,
            description: `Conditional rule: When '${step.service_a}' ${op} ${thresh}, trigger '${step.service_b}'.`
          });
        }
      } else if (step.type === "Type4") {
        used.add("User_Interaction");
        const mode = (step.interaction_mode || "output").toLowerCase();
        const prevStep = idx > 0 ? steps[idx - 1] : null;
        const nextStep = idx < steps.length - 1 ? steps[idx + 1] : null;
        const srcSrv = prevStep ? (prevStep.service_b || prevStep.service_a || prevStep.service) : null;
        const dstSrv = nextStep ? (nextStep.service_a || nextStep.service) : null;
        if (srcSrv && mode === "output") {
          used.add(srcSrv);
          edges.push({
            id: `app_step_${step.step_index}_io`,
            relName: `Step #${step.step_index}: User Output`,
            stepIndex: step.step_index,
            type: "interaction",
            from: srcSrv,
            to: "User_Interaction",
            expr: "Type 4: Notify",
            description: `Displays user notification: ${step.message || ""}`
          });
        } else if (dstSrv) {
          used.add(dstSrv);
          edges.push({
            id: `app_step_${step.step_index}_io`,
            relName: `Step #${step.step_index}: ${mode === "input" ? "User Input" : "User Output"}`,
            stepIndex: step.step_index,
            type: "interaction",
            from: "User_Interaction",
            to: dstSrv,
            expr: mode === "input" ? `Input {${step.var_name || "var"}}` : "Type 4: Notify",
            description: mode === "input"
              ? `Prompts operator '${step.prompt || ""}' into {${step.var_name || "var"}} before ${dstSrv}.`
              : `User notification: ${step.message || ""}`
          });
        }
      } else if (step.type === "Type5") {
        const exprText = String(step.expression || "");
        const knownNames = (spaceData && Array.isArray(spaceData.services))
          ? spaceData.services.map(s => s.name)
          : ["Read_Light_Level", "Read_Temperature"];
        const matchedSources = knownNames.filter(name => exprText.includes(name));
        const hasOr = /\bOR\b|\|\|/i.test(exprText);
        const gateTag = hasOr ? "OR Logic" : "AND Logic";
        const targetActuator = step.service_b || "Set_Alarm_LED";
        used.add(targetActuator);

        matchedSources.forEach((srcName, sIdx) => {
          used.add(srcName);
          edges.push({
            id: `app_step_${step.step_index}_logic_${sIdx}`,
            relName: `Step #${step.step_index}: Type 5 Compound Logic (${gateTag})`,
            stepIndex: step.step_index,
            type: "logic",
            from: srcName,
            to: targetActuator,
            expr: gateTag,
            description: `Evaluates '${exprText}' -> triggers '${targetActuator}'.`
          });
        });
      } else if (step.type === "Type1") {
        // Sequential step
        if (step.service) {
          used.add(step.service);
          if (idx < steps.length - 1) {
            const nextStep = steps[idx + 1];
            const nextService = nextStep.type === "Type1"
              ? nextStep.service
              : (nextStep.type === "Type4" ? "User_Interaction" : (nextStep.service_a || nextStep.service));
            if (nextService && nextService !== step.service) {
              used.add(nextService);
              edges.push({
                id: `app_step_${step.step_index}_seq_${nextStep.step_index}`,
                relName: `Seq: Step #${step.step_index} → Step #${nextStep.step_index}`,
                stepIndex: step.step_index,
                type: "sequential",
                from: step.service,
                to: nextService,
                expr: `Seq: #${step.step_index} → #${nextStep.step_index}`,
                description: `Sequential transition: Step #${step.step_index} (${step.service}) transitions to Step #${nextStep.step_index} (${nextService}).`
              });
            }
          }
        }
      }
    });

    // Loop cycle return edge
    if (appDef && appDef.loop && steps.length > 0) {
      const lastStep = steps[steps.length - 1];
      const lastService = lastStep.type === "Type1"
        ? lastStep.service
        : (lastStep.service_b || lastStep.service_a || "User_Interaction");
      const firstStep = steps[0];
      const firstService = firstStep.type === "Type1"
        ? firstStep.service
        : (firstStep.service_a || "User_Interaction");
      if (lastService && firstService) {
        used.add(lastService);
        used.add(firstService);
        edges.push({
          id: "app_loop_cycle",
          relName: `Continuous Loop Cycle (${appDef.loop_interval_sec || 3}s)`,
          stepIndex: "Loop",
          type: "loop",
          from: lastService,
          to: firstService,
          expr: `Loop (${appDef.loop_interval_sec || 3}s)`,
          description: `Application loop enabled: repeats execution every ${appDef.loop_interval_sec || 3} seconds.`
        });
      }
    }

    return { edges, usedServices: used };
  }

  function renderRelationshipsGraph() {
    const svg = document.getElementById("relationshipsGraphSvg");
    if (!svg || !spaceData) return;
    svg.innerHTML = "";

    const appDef = appEditor ? appEditor.getAppDefinition() : { name: "CurrentApp", steps: [] };
    const appNameEl = document.getElementById("lblActiveAppName");
    if (appNameEl) appNameEl.textContent = (appEditor && appEditor.isOpen) ? (appDef.name || "CustomApp") : "No App Open";

    const mainTitle = document.getElementById("lblGraphMainTitle");
    const subTitle = document.getElementById("lblGraphSubtitle");
    const subHeaderTitle = document.getElementById("lblRelDescriptorsTitle");

    const knownMeta = {
      "Read_Light_Level":      { icon: "L", sub: "LightSensor (ADS1115 CH0)" },
      "Read_Temperature":      { icon: "T", sub: "TempSensor (Rotary Dial GPIO 20/21)" },
      "Set_Alarm_LED":         { icon: "A", sub: "AlarmLED (Red LED GPIO 16)" },
      "Set_Cooling_Indicator": { icon: "C", sub: "CoolingLED (Green LED GPIO 12)" }
    };

    const nodeCoords = {};
    const thingNames = Array.from(new Set((spaceData.services || []).map(s => s.thing_id)));
    let dynSensorIdx = 0;
    let dynActIdx = 0;

    let edgesToRender = [];
    let usedServices = new Set();

    function addServiceNode(name, info = {}, hasTopBanner = false) {
      if (!name || nodeCoords[name]) return;
      const isSensor = info.is_sensor !== undefined ? !!info.is_sensor : (name.startsWith("Read_") || name.startsWith("Get_"));
      const colX = isSensor ? 120 : 730;
      const rowIdx = isSensor ? dynSensorIdx++ : dynActIdx++;
      const topPad = hasTopBanner ? 132 : 52;
      const rowY = topPad + rowIdx * 175;
      const isPeer = info.thing_id ? (thingNames.indexOf(info.thing_id) > 0) : false;
      const preset = knownMeta[name];
      nodeCoords[name] = {
        x: colX,
        y: rowY,
        w: 278,
        h: 78,
        icon: preset ? preset.icon : (isSensor ? "S" : "A"),
        title: name,
        sub: preset ? preset.sub : `${info.entity_id || 'Entity'} (${info.service_type || 'Service'})`,
        thing: info.thing_id || "MySmartThing01",
        color: isPeer ? "#2f70bb" : "#1b6c80"
      };
    }

    if (currentGraphSource === "app") {
      const extracted = extractAppRelationships(appDef);
      edgesToRender = extracted.edges;
      usedServices = extracted.usedServices;
      cachedAppEdges = edgesToRender;
      const hasUserNode = usedServices.has("User_Interaction");

      (spaceData.services || []).forEach(s => addServiceNode(s.name, s, hasUserNode));
      usedServices.forEach(sName => {
        if (sName !== "User_Interaction" && !nodeCoords[sName]) {
          addServiceNode(sName, { is_sensor: sName.startsWith("Read_") || sName.startsWith("Get_") }, hasUserNode);
        }
      });

      if (hasUserNode) {
        nodeCoords["User_Interaction"] = {
          x: 455,
          y: 20,
          w: 220,
          h: 66,
          icon: "IO",
          title: "User_Interaction",
          sub: "Console Prompt / Alert",
          thing: "Atlas IDE",
          color: "#5b6472"
        };
      }

      const activeTitle = (appEditor && appEditor.isOpen) ? (appDef.name || "Current App") : "No App Open";
      if (mainTitle) mainTitle.innerHTML = `Application Dependency Graph: <span class="tone-accent">${escHtml(activeTitle)}</span>`;
      if (subTitle) subTitle.textContent = (appEditor && appEditor.isOpen)
        ? `Dynamically generated from ${appDef.steps ? appDef.steps.length : 0} execution steps in Apps & Editor ${appDef.loop ? `(Loop cycle: ${appDef.loop_interval_sec}s)` : ''}`
        : `Open or create an app in Apps & Editor to visualize its workflow graph`;
      if (subHeaderTitle) subHeaderTitle.textContent = `Active Application Relationship Descriptors (${edgesToRender.length})`;
    } else {
      (spaceData.services || []).forEach(s => addServiceNode(s.name, s, false));
      // Space mode: dynamically map spaceData.relationships discovered from Atlas tweets
      const spaceRels = spaceData.relationships || [];
      if (mainTitle) mainTitle.textContent = `Discovered Space Relationships & Dependency Graph`;
      if (subTitle) subTitle.textContent = `Discovered from ${spaceRels.length} Atlas IoT-DDL Relationship tweets`;
      if (subHeaderTitle) subHeaderTitle.textContent = `Discovered Space Relationship Descriptors (${spaceRels.length})`;

      edgesToRender = spaceRels.map((rel, idx) => {
        const isOrder = (rel.relation_type || "").toLowerCase().includes("order");
        usedServices.add(rel.fs_name);
        usedServices.add(rel.ss_name);
        addServiceNode(rel.fs_name, { thing_id: rel.thing_id, is_sensor: rel.fs_name?.startsWith("Read_") }, false);
        addServiceNode(rel.ss_name, { thing_id: rel.thing_id, is_sensor: rel.ss_name?.startsWith("Read_") }, false);
        const condExpr = rel.condition_op
          ? `${rel.condition_op} ${rel.condition_val}`
          : "Condition-based";
        return {
          id: rel.name || `space_rel_${idx + 1}`,
          relName: rel.name || `Rel_${idx + 1}`,
          from: rel.fs_name,
          to: rel.ss_name,
          type: isOrder ? "order" : "condition",
          expr: isOrder ? "Order: Before / After" : condExpr,
          description: rel.description || `${rel.fs_name} -> ${rel.ss_name}`
        };
      });
    }

    const maxNodeBottom = Object.values(nodeCoords).reduce((mx, n) => Math.max(mx, n.y + n.h), 320);
    const hasLoopEdge = edgesToRender.some(e => e.type === "loop");
    const svgHeight = Math.max(460, maxNodeBottom + (hasLoopEdge ? 115 : 70));
    svg.setAttribute("viewBox", `0 0 1120 ${svgHeight}`);

    let svgContent = `
      <defs>
        <marker id="arrow-order" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
          <path d="M 0 1.5 L 8 5 L 0 8.5 z" fill="var(--accent)" />
        </marker>
        <marker id="arrow-condition" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
          <path d="M 0 1.5 L 8 5 L 0 8.5 z" fill="var(--chart-3)" />
        </marker>
        <marker id="arrow-sequential" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
          <path d="M 0 1.5 L 8 5 L 0 8.5 z" fill="var(--chart-2)" />
        </marker>
        <marker id="arrow-logic" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
          <path d="M 0 1.5 L 8 5 L 0 8.5 z" fill="var(--chart-4)" />
        </marker>
        <marker id="arrow-interaction" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
          <path d="M 0 1.5 L 8 5 L 0 8.5 z" fill="var(--muted)" />
        </marker>
        <marker id="arrow-loop" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
          <path d="M 0 1.5 L 8 5 L 0 8.5 z" fill="var(--positive)" />
        </marker>
        <linearGradient id="nodeGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="var(--node-grad-top)" />
          <stop offset="100%" stop-color="var(--node-grad-bot)" />
        </linearGradient>
      </defs>
    `;

    // Empty state check for application or empty smart space graph
    if (edgesToRender.length === 0 && (currentGraphSource === "app" || Object.keys(nodeCoords).length === 0)) {
      const emptyTitle = currentGraphSource === "app"
        ? "No application workflow open"
        : "No discovered services or relationships yet";
      const emptySub = currentGraphSource === "app"
        ? "Open or create an app in Apps &amp; Editor and add Type 1–5 steps to generate its graph."
        : "Start Atlas Thing Middleware or enable Mock Simulator to populate services and relationships.";
      svgContent += `
        <g transform="translate(460, 210)" text-anchor="middle">
          <rect x="-26" y="-50" width="52" height="52" rx="12" fill="var(--surface)" stroke="var(--border-strong)" stroke-width="1.5" />
          <path d="M452 176h16M460 168v16" transform="translate(-460,-200)" stroke="var(--accent)" stroke-width="2" stroke-linecap="round"/>
          <text y="24" fill="var(--text)" font-size="15" font-weight="600">${emptyTitle}</text>
          <text y="46" fill="var(--muted)" font-size="12.5">${emptySub}</text>
        </g>
      `;
      svg.innerHTML = svgContent;
      return;
    }

    // Group pair counts (both directed and undirected) for clean non-overlapping curve & label offsets
    const pairCounts = {};
    const undirCounts = {};
    edgesToRender.forEach(e => {
      const k = `${e.from}__${e.to}`;
      pairCounts[k] = (pairCounts[k] || 0) + 1;
      const uk = [e.from, e.to].sort().join("<>");
      undirCounts[uk] = (undirCounts[uk] || 0) + 1;
    });
    const pairIndices = {};
    const undirIndices = {};

    // 1. Draw Edges Layer
    svgContent += `<g id="graphEdgesLayer">`;

    edgesToRender.forEach((e, idx) => {
      const n1 = nodeCoords[e.from];
      const n2 = nodeCoords[e.to];
      if (!n1 || !n2) return;

      const k = `${e.from}__${e.to}`;
      const idxInPair = pairIndices[k] || 0;
      pairIndices[k] = idxInPair + 1;
      const totalInPair = pairCounts[k];
      const offset = totalInPair > 1 ? (idxInPair - (totalInPair - 1) / 2) * 52 : 0;

      const uk = [e.from, e.to].sort().join("<>");
      const uIdx = undirIndices[uk] || 0;
      undirIndices[uk] = uIdx + 1;
      const uTotal = undirCounts[uk];
      const uOffset = uTotal > 1 ? (uIdx - (uTotal - 1) / 2) * 44 : 0;

      const cubicPt = (x1, y1, cx1, cy1, cx2, cy2, x2, y2, t) => {
        const u = 1 - t;
        return {
          x: u*u*u*x1 + 3*u*u*t*cx1 + 3*u*t*t*cx2 + t*t*t*x2,
          y: u*u*u*y1 + 3*u*u*t*cy1 + 3*u*t*t*cy2 + t*t*t*y2
        };
      };

      let strokeColor = "var(--accent)";
      let markerId = "arrow-order";
      if (e.type === "order") {
        strokeColor = "var(--accent)";
        markerId = "arrow-order";
      } else if (e.type === "condition") {
        strokeColor = "var(--chart-3)";
        markerId = "arrow-condition";
      } else if (e.type === "sequential") {
        strokeColor = "var(--chart-2)";
        markerId = "arrow-sequential";
      } else if (e.type === "logic") {
        strokeColor = "var(--chart-4)";
        markerId = "arrow-logic";
      } else if (e.type === "interaction") {
        strokeColor = "var(--muted)";
        markerId = "arrow-interaction";
      } else if (e.type === "loop") {
        strokeColor = "var(--positive)";
        markerId = "arrow-loop";
      }

      let d = "";
      let mx = 560, my = 200;

      if (e.type === "loop") {
        // Dynamic return curve comfortably below all nodes
        const x1 = n1.x + n1.w / 2;
        const y1 = n1.y + n1.h;
        const x2 = n2.x;
        const y2 = n2.y + n2.h / 2;
        const loopY = maxNodeBottom + 62;
        const cx1 = x1 - 40, cy1 = loopY, cx2 = x2 - 95, cy2 = loopY;
        d = `M ${x1} ${y1} C ${cx1} ${cy1}, ${cx2} ${cy2}, ${x2} ${y2}`;
        const pt = cubicPt(x1, y1, cx1, cy1, cx2, cy2, x2, y2, 0.52);
        mx = pt.x;
        my = pt.y;
      } else if (Math.abs(n1.x - n2.x) < 10) {
        // Same column: route smoothly along the outer margin with distinct bend radii
        const onRightCol = n1.x >= 600;
        const sideSign = onRightCol ? 1 : -1;
        const x1 = onRightCol ? n1.x + n1.w : n1.x;
        const y1 = n1.y + n1.h / 2 + uOffset * 0.25;
        const x2 = onRightCol ? n2.x + n2.w : n2.x;
        const y2 = n2.y + n2.h / 2 + uOffset * 0.25;
        const lane = 62 + uIdx * 48;
        const bendX = Math.max(22, Math.min(1098, x1 + sideSign * lane));
        d = `M ${x1} ${y1} C ${bendX} ${y1}, ${bendX} ${y2}, ${x2} ${y2}`;
        const tPos = uTotal > 1 ? Math.min(0.72, Math.max(0.28, 0.34 + uIdx * 0.32)) : 0.5;
        const pt = cubicPt(x1, y1, bendX, y1, bendX, y2, x2, y2, tPos);
        mx = pt.x;
        my = pt.y;
      } else if (n1.x < n2.x) {
        // Left-to-Right (includes Left Sensor -> User_Interaction top banner, and Sensor -> Actuator)
        const rowDiff = n2.y - n1.y;
        const isToTopBanner = n2.title === "User_Interaction";
        const isLowerRowToTop = isToTopBanner && n1.y > 200;
        const x1 = (isToTopBanner && !isLowerRowToTop) ? (n1.x + n1.w * 0.72) : (n1.x + n1.w);
        const y1 = (isToTopBanner && !isLowerRowToTop) ? n1.y : (n1.y + n1.h / 2 + uOffset * 0.22);
        const x2 = isLowerRowToTop ? (n2.x + n2.w * 0.25 + uIdx * 36) : n2.x;
        const y2 = isLowerRowToTop ? (n2.y + n2.h) : (isToTopBanner ? (n2.y + n2.h * 0.7) : (n2.y + n2.h / 2 + uOffset * 0.22));
        const dx = Math.abs(x2 - x1) * 0.42;
        const archOffset = isLowerRowToTop ? (-14 - uIdx * 18) : (isToTopBanner ? (25 + uOffset) : (uOffset * 1.15 + (Math.abs(rowDiff) < 15 ? 0 : (rowDiff > 0 ? -18 : 18))));
        const cx1 = isLowerRowToTop ? (x1 + 85 + uIdx * 35) : (isToTopBanner ? x1 : (x1 + dx));
        const cy1 = y1 + archOffset;
        const cx2 = isLowerRowToTop ? x2 : (x2 - dx);
        const cy2 = isLowerRowToTop ? (y2 + 65 + uIdx * 24) : (y2 + archOffset);
        d = `M ${x1} ${y1} C ${cx1} ${cy1}, ${cx2} ${cy2}, ${x2} ${y2}`;
        let baseT = 0.5;
        if (isLowerRowToTop) {
          baseT = uTotal > 1 ? (0.24 + uIdx * 0.16) : 0.32;
        } else if (isToTopBanner) {
          baseT = 0.68;
        } else if (Math.abs(rowDiff) >= 15) {
          baseT = rowDiff > 0 ? 0.34 : 0.68;
        }
        if (uTotal > 1 && !isLowerRowToTop) {
          baseT = Math.min(0.76, Math.max(0.24, baseT + (uIdx - (uTotal - 1) / 2) * 0.24));
        }
        const pt = cubicPt(x1, y1, cx1, cy1, cx2, cy2, x2, y2, baseT);
        mx = pt.x;
        my = pt.y;
      } else {
        // Right-to-Left (e.g. User_Interaction -> left node or Actuator -> left node)
        const isFromTopBanner = n1.title === "User_Interaction";
        const x1 = n1.x;
        const y1 = n1.y + n1.h / 2 + uOffset * 0.28;
        const x2 = isFromTopBanner ? (n2.x + n2.w * (0.35 + uIdx * 0.28)) : (n2.x + n2.w);
        const y2 = isFromTopBanner ? n2.y : (n2.y + n2.h / 2 + uOffset * 0.28);
        const cx1 = x1 - (isFromTopBanner ? (75 + uIdx * 40) : 70);
        const cy1 = y1 + (isFromTopBanner ? (-10 + uOffset * 0.5) : (-36 - uOffset * 0.5));
        const cx2 = isFromTopBanner ? x2 : (x2 + 70);
        const cy2 = y2 - (isFromTopBanner ? (42 + uIdx * 18) : (36 + uOffset * 0.5));
        d = `M ${x1} ${y1} C ${cx1} ${cy1}, ${cx2} ${cy2}, ${x2} ${y2}`;
        const tPos = uTotal > 1 ? Math.min(0.74, Math.max(0.26, 0.28 + uIdx * 0.36)) : 0.48;
        const pt = cubicPt(x1, y1, cx1, cy1, cx2, cy2, x2, y2, tPos);
        mx = pt.x;
        my = pt.y;
      }

      const labelW = Math.max(86, (e.expr || "").length * 7.5 + 16);
      const labelH = 22;

      svgContent += `
        <g class="graph-edge-group" id="edge_grp_${e.id || idx}" data-edge-id="${e.id || idx}" data-from="${e.from}" data-to="${e.to}">
          <!-- Clickable fat hit-area -->
          <path d="${d}" fill="none" stroke="transparent" stroke-width="18" style="cursor:pointer;" onmouseenter="highlightEdge('${e.id || idx}')" onmouseleave="resetGraphHighlight()" onclick="showEdgeDetails('${e.id || idx}')" />
          <!-- Visible Edge Path -->
          <path id="edge_path_${e.id || idx}" class="graph-edge ${e.type}" d="${d}" marker-end="url(#${markerId})" />
          <!-- Edge Pill Label -->
          <g transform="translate(${mx - labelW / 2}, ${my - labelH / 2})" style="cursor:pointer;" onmouseenter="highlightEdge('${escHtml(e.id || idx)}')" onmouseleave="resetGraphHighlight()" onclick="showEdgeDetails('${escHtml(e.id || idx)}')">
            <rect class="graph-edge-label-bg" width="${labelW}" height="${labelH}" rx="5" stroke="${strokeColor}" />
            <text class="graph-edge-label-text" x="${labelW / 2}" y="${labelH / 2}" fill="${strokeColor}">${escHtml(e.expr)}</text>
          </g>
        </g>
      `;
    });
    svgContent += `</g>`;

    // 2. Draw Nodes Layer
    svgContent += `<g id="graphNodesLayer">`;
    Object.keys(nodeCoords).forEach(key => {
      const n = nodeCoords[key];
      const isThing2 = n.thing === "MySmartThing02";
      const isUsed = usedServices.has(key);
      const nodeClass = isUsed ? "in-app" : "unused";

      svgContent += `
        <g class="graph-node ${nodeClass}" id="node_${key}" data-node="${key}" onmouseenter="highlightGraphNode('${key}')" onmouseleave="resetGraphHighlight()">
          <rect class="graph-node-rect" x="${n.x}" y="${n.y}" width="${n.w}" height="${n.h}" rx="8" />
          <rect x="${n.x + 12}" y="${n.y + 18}" width="28" height="28" rx="6" fill="${isThing2 ? 'var(--chart-2-soft)' : 'var(--accent-soft)'}" stroke="${isThing2 ? 'var(--chart-2-border)' : 'var(--accent-border)'}" stroke-width="1" />
          <text x="${n.x + 26}" y="${n.y + 36}" font-size="12" font-weight="600" font-family="var(--code)" text-anchor="middle" fill="${isThing2 ? 'var(--chart-2)' : 'var(--accent)'}">${n.icon}</text>
          <text class="graph-node-title" x="${n.x + 50}" y="${n.y + 26}">${n.title}</text>
          <text class="graph-node-sub" x="${n.x + 50}" y="${n.y + 44}">${n.sub}</text>
          <text class="graph-node-thing" x="${n.x + 50}" y="${n.y + 60}" fill="${isThing2 ? 'var(--chart-2)' : 'var(--accent)'}">${n.thing}</text>
          <text x="${n.x + n.w - 14}" y="${n.y + 22}" fill="${isUsed ? 'var(--positive)' : 'var(--faint)'}" font-size="${isUsed ? '10.5' : '10'}" font-weight="${isUsed ? '600' : '400'}" text-anchor="end">${isUsed ? 'Active' : 'Idle'}</text>
          
          <!-- Port dots -->
          <circle cx="${n.x}" cy="${n.y + n.h / 2}" r="4" fill="${isUsed ? 'var(--accent)' : 'var(--control)'}" stroke="var(--surface)" stroke-width="1.5" />
          <circle cx="${n.x + n.w}" cy="${n.y + n.h / 2}" r="4" fill="${isUsed ? 'var(--accent)' : 'var(--control)'}" stroke="var(--surface)" stroke-width="1.5" />
        </g>
      `;
    });
    svgContent += `</g>`;

    svg.innerHTML = svgContent;
  }

  window.highlightEdge = function(edgeId) {
    const edgeGroup = document.getElementById(`edge_grp_${edgeId}`);
    if (!edgeGroup) return;
    const from = edgeGroup.getAttribute("data-from");
    const to = edgeGroup.getAttribute("data-to");

    document.querySelectorAll(".graph-edge-group").forEach(el => {
      const match = el.getAttribute("data-edge-id") === edgeId;
      el.querySelector(".graph-edge").classList.toggle("highlighted", match);
      el.classList.toggle("dimmed", !match);
    });

    document.querySelectorAll(".graph-node").forEach(el => {
      const nodeName = el.getAttribute("data-node");
      const match = nodeName === from || nodeName === to;
      el.classList.toggle("active-node", match);
    });

    showEdgeDetails(edgeId);
  };

  function resolveServiceThing(serviceName) {
    if (spaceData && Array.isArray(spaceData.services)) {
      const found = spaceData.services.find(s => s.name === serviceName);
      if (found && found.thing_id) return found.thing_id;
    }
    return serviceName.includes("Temp") || serviceName.includes("Cooling") ? "MySmartThing02" : "MySmartThing01";
  }

  window.showEdgeDetails = function(edgeId) {
    const bar = document.getElementById("graphRelDetails");
    if (!bar) return;

    let e = null;
    if (currentGraphSource === "space") {
      const rels = spaceData.relationships || [];
      const r = rels.find(item => item.name === edgeId || edgeId.includes(item.name));
      if (r) {
        e = {
          relName: r.name,
          type: r.relation_type.toLowerCase().includes("order") ? "order" : "condition",
          from: r.fs_name,
          to: r.ss_name,
          description: r.description
        };
      }
    } else {
      e = cachedAppEdges.find(item => item.id === edgeId);
    }
    if (!e) return;

    const fromThing = resolveServiceThing(e.from);
    const toThing = resolveServiceThing(e.to);
    const isCross = fromThing !== toThing;

    bar.style.display = "flex";
    bar.innerHTML = `
      <div>
        <span class="inspect-title">${e.relName}</span>
        <span class="inspect-badge ${e.type}">${e.type}</span>
        <span style="color:var(--text); margin-left:10px;"><strong>${e.from}</strong> <span class="tone-muted">(${fromThing})</span> &rarr; <strong>${e.to}</strong> <span class="tone-muted">(${toThing})</span></span>
        ${isCross ? '<span class="rel-card-cross" style="margin-left:8px;">Cross-RPi Distributed</span>' : ''}
      </div>
      <div class="tone-muted" style="font-size:12px;">
        ${e.description}
      </div>
    `;
  };

  window.highlightGraphNode = function(nodeName) {
    if (!spaceData) return;

    document.querySelectorAll(".graph-edge-group").forEach(el => {
      const from = el.getAttribute("data-from");
      const to = el.getAttribute("data-to");
      const match = from === nodeName || to === nodeName;
      el.querySelector(".graph-edge").classList.toggle("highlighted", match);
      el.classList.toggle("dimmed", !match);
    });

    document.querySelectorAll(".graph-node").forEach(el => {
      const n = el.getAttribute("data-node");
      const match = n === nodeName;
      el.classList.toggle("active-node", match);
    });
  };

  window.resetGraphHighlight = function() {
    document.querySelectorAll(".graph-edge-group").forEach(el => {
      el.classList.remove("dimmed");
      el.querySelector(".graph-edge").classList.remove("highlighted");
    });
    document.querySelectorAll(".graph-node").forEach(el => el.classList.remove("active-node"));
    const bar = document.getElementById("graphRelDetails");
    if (bar) bar.style.display = "none";
  };

  function renderRelationshipsCards() {
    const grid = document.getElementById("relationshipsGrid");
    if (!grid || !spaceData) return;
    grid.innerHTML = "";

    if (currentGraphSource === "app") {
      if (cachedAppEdges.length === 0) {
        grid.innerHTML = "<p class='tone-muted' style='font-size:12.5px; padding:10px;'>No relationship steps authored in the application yet. Click constructs on the Apps &amp; Editor tab to add steps.</p>";
        return;
      }

      cachedAppEdges.forEach(e => {
        const fromThing = resolveServiceThing(e.from);
        const toThing = resolveServiceThing(e.to);
        const isCross = fromThing !== toThing;

        const card = document.createElement("div");
        card.className = `rel-card ${e.type}`;
        card.innerHTML = `
          <div class="rel-card-top">
            <span class="rel-card-title">${e.relName}</span>
            <span class="rel-card-tag ${e.type}">${e.type}</span>
          </div>
          <p class="rel-card-desc">${e.description}</p>
          <div class="rel-arrow-display">
            ${e.from} &rarr; ${e.to}
          </div>
          <div class="rel-card-footer">
            <span>From: <code class="code-inline">${fromThing}</code> &bull; To: <code class="code-inline">${toThing}</code></span>
            ${isCross ? '<span class="rel-card-cross">Cross-RPi</span>' : ''}
          </div>
        `;

        card.addEventListener("mouseenter", () => window.highlightEdge(e.id));
        card.addEventListener("mouseleave", () => window.resetGraphHighlight());
        grid.appendChild(card);
      });
    } else {
      // Space mode
      const rels = spaceData.relationships || [];
      if (rels.length === 0) {
        grid.innerHTML = "<p class='tone-muted' style='font-size:12.5px;'>No relationships discovered yet.</p>";
        return;
      }

      rels.forEach(rel => {
        const isOrder = rel.relation_type.toLowerCase().includes("order");
        const fromThing = resolveServiceThing(rel.fs_name);
        const toThing = resolveServiceThing(rel.ss_name);
        const isCross = fromThing !== toThing;
        const card = document.createElement("div");
        card.className = `rel-card ${isOrder ? 'order' : 'condition'}`;
        card.innerHTML = `
          <div class="rel-card-top">
            <span class="rel-card-title">${rel.name}</span>
            <span class="rel-card-tag ${isOrder ? 'order' : 'condition'}">${rel.relation_type}</span>
          </div>
          <p class="rel-card-desc">${rel.description}</p>
          <div class="rel-arrow-display">
            ${rel.fs_name} &rarr; ${rel.ss_name}
          </div>
          <div class="rel-card-footer">
            <span>Thing: <code class="code-inline">${rel.thing_id}</code> &bull; Category: ${rel.category}</span>
            ${isCross ? '<span class="rel-card-cross">Cross-RPi</span>' : ''}
          </div>
        `;
        card.addEventListener("mouseenter", () => window.highlightEdge(rel.name));
        card.addEventListener("mouseleave", () => window.resetGraphHighlight());
        grid.appendChild(card);
      });
    }
  }

  window.pingThingNode = async (thingId, ip, port, resSpanId) => {
    const span = document.getElementById(resSpanId);
    if (span) span.innerHTML = `<span class="tone-accent">Pinging...</span>`;
    try {
      const resp = await fetch("/api/target/test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ip, port, thing_id: thingId })
      });
      const data = await resp.json();
      if (span) {
        if (data.success) {
          span.innerHTML = `<span class="tone-positive">Online (${data.latency_ms} ms)</span>`;
        } else {
          span.innerHTML = `<span class="tone-negative">Failed (${data.error || 'unreachable'})</span>`;
        }
      }
    } catch (err) {
      if (span) span.innerHTML = `<span class="tone-negative">Network error</span>`;
    }
  };

  window.callHwService = async (serviceName, inputs = "()", displayId = null, thingId = "") => {
    try {
      const resp = await fetch("/api/service/call", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ service_name: serviceName, inputs, thing_id: thingId })
      });
      const res = await resp.json();
      const simNote = res.simulated ? " [SIM]" : "";
      if (res.success) {
        if (displayId) {
          const el = document.getElementById(displayId);
          if (el) el.textContent = `${res.Return} (${res.latency_ms}ms)${simNote}`;
        } else {
          alert(`Executed '${serviceName}'${res.simulated ? ' [SIMULATED]' : ' on hardware'}.\nResult: ${JSON.stringify(res.Return)}\nLatency: ${res.latency_ms}ms`);
        }
      } else {
        alert(`Error executing '${serviceName}' on breadboard:\n${res.error}\n\nCheck Raspberry Pi IP and connection.`);
      }
    } catch (e) {
      alert(`Network error: ${e}`);
    }
  };

  // -------------------------------------------------------------
  // TAB 4: Load Saved Apps, Update Status & Logs
  // -------------------------------------------------------------
  async function loadSavedApps() {
    try {
      const r = await fetch("/api/apps");
      const data = await r.json();
      document.getElementById("labelWorkingDir").textContent = data.working_dir;
      document.getElementById("countApps").textContent = data.apps.length;

      const container = document.getElementById("savedAppsList");
      if (!container) return;
      container.innerHTML = "";

      const activeFilename = (appEditor && appEditor.isOpen) ? (appEditor.savedFilename || "") : "";
      const activeAppName = (appEditor && appEditor.isOpen) ? appEditor.getAppDefinition().name : "";

      if (!data.apps || data.apps.length === 0) {
        container.innerHTML = `<div class="tone-muted" style="font-size:11.5px; padding:8px;">No .iot apps in working directory.</div>`;
        return;
      }

      data.apps.forEach(app => {
        const isCurrent = activeFilename ? (activeFilename === app.filename) : (activeAppName === app.name);
        const isRunning = activeRunningApps.has(app.filename) || activeRunningApps.has(app.name);
        const card = document.createElement("div");
        card.className = `app-compact-card ${isCurrent ? 'selected-app' : ''}`;
        card.innerHTML = `
          <div class="app-compact-title">
            <span>${escHtml(app.name)}</span>
            <span class="app-compact-file">${escHtml(app.filename)}</span>
          </div>
          <div class="app-compact-btns">
            <button class="btn btn-secondary btn-xs btn-edit" title="Load into Editor & Generate Graph">Edit</button>
            <button class="btn btn-primary btn-xs btn-run">Run</button>
            <button class="btn btn-secondary btn-xs btn-stop" ${isRunning ? "" : "disabled"}>Stop</button>
            <button class="btn btn-danger btn-xs btn-del" title="Delete">&times;</button>
          </div>
        `;

        card.title = "Double-click or click Edit to load into Editor";

        const selectThisCard = () => {
          document.querySelectorAll(".app-compact-card").forEach(c => c.classList.remove("selected-app"));
          card.classList.add("selected-app");
        };

        const loadThisApp = () => {
          appEditor.loadApp(app);
          selectThisCard();
          window.setGraphSource("app");
        };

        card.addEventListener("click", selectThisCard);
        card.addEventListener("dblclick", loadThisApp);
        card.querySelector(".btn-edit")?.addEventListener("click", (e) => {
          e.stopPropagation();
          loadThisApp();
        });

        card.querySelector(".btn-run").addEventListener("click", async (e) => {
          e.stopPropagation();
          const res = await fetch("/api/apps/activate", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ filename: app.filename, name: app.name })
          });
          const d = await res.json();
          if (!d.success) alert(d.error);
          await updateStatusPanel();
          loadSavedApps();
        });

        card.querySelector(".btn-stop").addEventListener("click", async (e) => {
          e.stopPropagation();
          const res = await fetch("/api/apps/stop", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ filename: app.filename, name: app.name })
          });
          const d = await res.json();
          if (!d.success) alert(d.error);
          await updateStatusPanel();
          loadSavedApps();
        });

        card.querySelector(".btn-del").addEventListener("click", async (e) => {
          e.stopPropagation();
          if (confirm(`Delete app '${app.name}' (${app.filename})?`)) {
            await fetch(`/api/apps/delete?filename=${encodeURIComponent(app.filename)}`, { method: "DELETE" });
            if (appEditor.savedFilename === app.filename) {
              appEditor.closeEditor();
            }
            loadSavedApps();
            updateStatusPanel();
          }
        });

        container.appendChild(card);
      });
    } catch (e) {}
  }

  let renderedPromptKey = null;

  function renderConsoleInteractionBar(list) {
    const bar = document.getElementById("consoleInteractionBar");
    if (!bar) return;

    const waitingApp = list.find(item => item.pending_prompt);
    if (waitingApp && waitingApp.pending_prompt) {
      const p = waitingApp.pending_prompt;
      if (renderedPromptKey === p.prompt_id) return;
      renderedPromptKey = p.prompt_id;

      bar.style.display = "flex";
      bar.className = "console-interaction-bar is-prompt";
      bar.innerHTML = `
        <div class="cib-label">
          <span class="cib-tag">Type 4 Input</span>
          <strong>${escHtml(waitingApp.app_name)}</strong>: ${escHtml(p.prompt)}
        </div>
        <div class="cib-controls">
          <input type="text" id="cibPromptInput" class="cib-input mono" value="${escHtml(p.default_value || '')}" placeholder="Value for {${escHtml(p.var_name)}}">
          <button type="button" id="cibPromptSubmit" class="btn btn-primary btn-xs">Submit Input</button>
        </div>
      `;
      const submitFn = async () => {
        const val = document.getElementById("cibPromptInput")?.value ?? "";
        await fetch("/api/apps/respond", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ filename: waitingApp.app_key || waitingApp.app_name, name: waitingApp.app_name, value: val })
        });
        renderedPromptKey = null;
        bar.style.display = "none";
        updateStatusPanel();
      };
      document.getElementById("cibPromptSubmit")?.addEventListener("click", submitFn);
      document.getElementById("cibPromptInput")?.addEventListener("keydown", (e) => {
        if (e.key === "Enter") submitFn();
      });
      return;
    }

    renderedPromptKey = null;
    const outputApp = list.find(item => item.last_output && item.last_output.message);
    if (outputApp) {
      const outKey = `${outputApp.app_key || outputApp.app_name}:${outputApp.last_output.time_str}:${outputApp.last_output.message}`;
      if (dismissedOutputKey === outKey) {
        bar.style.display = "none";
        return;
      }
      bar.style.display = "flex";
      bar.className = "console-interaction-bar is-output";
      bar.innerHTML = `
        <div class="cib-label">
          <span class="cib-tag out">Type 4 Output</span>
          <strong>${escHtml(outputApp.app_name)}</strong> [${escHtml(outputApp.last_output.time_str)}]: ${escHtml(outputApp.last_output.message)}
        </div>
        <button type="button" id="cibOutputDismiss" class="btn btn-secondary btn-xxs" title="Dismiss">&times;</button>
      `;
      document.getElementById("cibOutputDismiss")?.addEventListener("click", () => {
        dismissedOutputKey = outKey;
        bar.style.display = "none";
      });
      return;
    }

    bar.style.display = "none";
  }

  async function updateStatusPanel() {
    try {
      const r = await fetch("/api/status");
      const d = await r.json();
      const list = d.status_panel || [];
      const prevRunningKey = Array.from(activeRunningApps).sort().join("|");
      activeRunningApps = new Set(list.filter(x => x.status === "Active").map(x => x.app_key || x.app_name));
      const nextRunningKey = Array.from(activeRunningApps).sort().join("|");

      const activeCount = activeRunningApps.size;
      document.getElementById("activeAppCount").textContent = activeCount;
      const dot = document.getElementById("statusPulseDot");
      if (activeCount > 0) dot.classList.add("active");
      else dot.classList.remove("active");

      const consoleSimBadge = document.getElementById("consoleSimBadge");
      if (consoleSimBadge) {
        const anySim = list.some(x => x.simulated) || !!(spaceData && spaceData.meta && spaceData.meta.simulator_active);
        consoleSimBadge.style.display = anySim ? "inline-flex" : "none";
      }

      if (prevRunningKey !== nextRunningKey) {
        loadSavedApps();
      }

      renderConsoleInteractionBar(list);

      const tbody = document.getElementById("statusTableBody");
      if (!tbody) return;

      if (list.length === 0) {
        tbody.innerHTML = `<tr><td colspan="5" class="empty">No applications currently active.</td></tr>`;
        return;
      }

      tbody.innerHTML = list.map(item => {
        const startLabel = typeof item.start_time === "number"
          ? new Date(item.start_time * 1000).toLocaleTimeString([], { hour12: false })
          : (item.start_time || "—");
        const simPill = item.simulated ? ` <span class="func-sim-tag">SIM</span>` : "";
        const appKey = item.app_key || item.app_name;
        return `
        <tr>
          <td><strong>${escHtml(item.app_name)}</strong>${simPill}</td>
          <td><span class="badge-status ${item.status.toLowerCase()}">${escHtml(item.status_display || item.status)}</span></td>
          <td class="mono" style="font-size:11.5px; color:var(--muted);">${escHtml(startLabel)}</td>
          <td class="mono status-result-cell" title="${escHtml(item.last_result ? JSON.stringify(item.last_result) : '')}">${escHtml(item.last_result ? JSON.stringify(item.last_result) : '—')}</td>
          <td class="col-right">
            ${item.can_stop 
              ? `<button class="btn btn-danger btn-xs" onclick="stopApp('${escHtml(appKey)}')">Stop</button>`
              : `<span class="tone-muted" style="font-size:11.5px;">${item.status === "Completed" ? "Completed" : "Inactive"}</span>`}
          </td>
        </tr>
      `;
      }).join("");
    } catch (e) {}
  }

  window.stopApp = async (appKey) => {
    const res = await fetch("/api/apps/stop", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ filename: appKey, name: appKey })
    });
    const d = await res.json();
    if (!d.success) alert(d.error);
    await updateStatusPanel();
    loadSavedApps();
  };

  async function updateLogs() {
    try {
      const r = await fetch("/api/logs");
      const d = await r.json();
      const body = document.getElementById("traceBody");
      if (!body) return;

      const logs = d.logs || [];
      if (logs.length > 0) {
        body.innerHTML = logs.map(l => {
          let extraClass = "";
          if (l.level === "ERROR" || l.message.includes("[ERROR]")) extraClass = "error";
          else if (l.level === "START" || l.level === "DONE") extraClass = "success";
          return `
            <div class="log-row">
              <span class="log-t">[${escHtml(l.time_str)}]</span>
              <span class="log-m ${extraClass}">${escHtml(l.message)}</span>
            </div>
          `;
        }).join("");
        body.scrollTop = body.scrollHeight;
      } else if (!body.querySelector(".log-welcome")) {
        body.innerHTML = '<div class="log-welcome">System ready. Select or compose an app and click Run to observe live execution.</div>';
      }
    } catch (e) {}
  }

  // Initial fetch + Startup Freeze Splash scan (auto-unfreezes once Things & Services arrive, or after 3.5s)
  (async function runDiscoverySplash() {
    const startMs = Date.now();
    const maxScanMs = 3500;
    while (Date.now() - startMs < maxScanMs) {
      const snap = await fetchSpace();
      if (snap && snap.counts && snap.counts.things > 0 && (snap.counts.services > 0 || Date.now() - startMs >= 1500)) {
        unfreezeSplash();
        return;
      }
      await new Promise(res => setTimeout(res, 500));
    }
    if (splashSpinner) splashSpinner.style.display = "none";
    if (splashTitle) splashTitle.textContent = "No Atlas Things Discovered Yet";
    if (splashActions) splashActions.style.display = "flex";
  })();

  window.setGraphSource("space");
  loadSavedApps();
  updateStatusPanel();

  setInterval(() => {
    fetchSpace();
  }, 3000);

  setInterval(() => {
    updateStatusPanel();
    updateLogs();
  }, 1400);
});
