# Lab 5 Project Memory & Context: Atlas IoT IDE

**Course**: B8019 - Programming the Internet of Things (Fall 2026)  
**Instructor**: Professor Sumi Helal  
**Teaching Assistant**: Junjie Li (`lijunjie@ufl.edu`)  
**Group (`iotpj`)**: Riccardo Carini · Nicola Ceccarini · Simone Pipola  
**Due Date**: 11:00 AM, 30 November 2026 (OneDrive `.zip` link emailed)  
**Presentations & Live Demos**: 4:30 PM – 7:30 PM, 30 November 2026 – Sala Reunione, DISI  

---

## 1. Architecture & Alignment Summary

- **Entrypoint**: [`run_ide.py`](run_ide.py) (port `5050`).
  - Default mode: **Real Discovery Mode** (UDP Multicast `232.1.1.1:1235` + HiveMQ MQTT `broker.hivemq.com:1883` `/Atlas/#`, filtered by `Space ID = "iotpjSmartSpace"`).
  - Offline demo mode: `python3 run_ide.py --sim` (starts `MockAtlasThingServer` on `127.0.0.1:6668` with explicit `"Simulated": True` responses and `SIMULATED` / `[SIM]` UI badges).
  - Direct RPi target mode: `python3 run_ide.py <RPI_IP> 6668` (or `--space <SpaceID>` / `--all-spaces` to override/disable `Space ID` filtering).
- **IoT-DDL Reference (`Atlas_IoTDDL.xml`)**:
  - Lab 5 single-RPi IoT-DDL synced with the Raspberry Pi (`AtlasThingMiddleware_RPI/ConfigurationFiles/Atlas_IoTDDL.xml`), defining `Thing_SSID = "iotpjSmartSpace"` and 4 real `<Relationships>` (`Rel_Darkness_Alert`, `Rel_Temp_Cooling_Order`, `Rel_Overheat_Cooling`, `Rel_Thermal_Hazard`).
- **Backend (`backend/`)**:
  - `atlas_core.py`: Thread-safe `SmartSpaceRegistry` tracking `source` (`discovered` vs `simulated`), case-insensitive alphabetical service sorting, and multi-Pi IP preservation.
  - `tweet_listener.py`: UDP Multicast & `paho-mqtt` 2.x background listeners.
  - `app_runtime.py`: Type 1–5 + Looping execution engine (TCP `6668` + Lab 4 HTTP `8080` fallback), strict JSON `Status` validation, immediate `STOP` via `stop_requested.wait()`, and safe recursive-descent Type 5 `LogicalExpressionEvaluator` (zero `eval()`).
  - `app_manager.py`: Scans configurable working directory (`apps_storage/`), indexes apps uniquely by `.iot` filename, enforces `.iot` suffix (`demo.txt` -> `demo.txt.iot`), and tracks `Active`, `Stopped (Inactive)`, and auto-finished `Completed` states.
  - `mock_space.py` & `server.py`: Explicit simulated Thing server, cross-platform ARP Pi scan, component-wise breadboard self-test, and REST APIs.
- **Frontend (`frontend/`)**:
  - `index.html`, `style.css`, `app.js`, `editor_canvas.js`, `assets/`: Startup Discovery Freeze Splash, 4 tabs (`Things`, `Services`, `Relationships` SVG, `Apps & Editor`), differential polling, drag-and-drop Visual/JSON hybrid editor with context-scoped `Save App`, and persistent bottom Status Panel.
- **Saved `.iot` Apps (`apps_storage/`)**:
  - `circadian_guard.iot` (5-step loop: Type 1, Type 2 Order, Type 3 Conditions, Type 5 AND hazard)
  - `lab4_demo.iot` (Lab 4 Part II baseline, auto-completes to `Completed`)
  - `interactive_guardian.iot` (Module 13 Type 4 User Input/Output + Type 5 compound `AND/OR`)
  - `smart_lab_showcase.iot` (`SmartLabShowcase`: all-in-one demo combining Type 4 dynamic thresholds `target_temp` & `min_light`, Type 2 Order, Type 3 Condition + ELSE, Type 5 compound `AND/OR`, nested `Group` block, Type 1, and Type 4 telemetry output summary)
- **Deliverables**:
  - `Atlas_IoT_IDE_Report.pdf` (4-page report with live screenshots, dialogue boxes, and open-source justifications)
  - `Atlas_IoT_IDE_Presentation.pptx` (5-slide deck with Presenter View speaker notes)
