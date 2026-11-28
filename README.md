# Atlas IoT IDE (Lab 5)

Visual Integrated Development Environment for the Atlas 3.0 IoT Platform (B8019 — Prof. Sumi Helal).

## Quick Start

1. Start the IDE server:
   - **Real Smart Space Discovery Mode** (listens on UDP Multicast `232.1.1.1:1235` and HiveMQ MQTT `/Atlas/#`, Space ID `iotpjSmartSpace`):
     ```bash
     python3 run_ide.py
     ```
   - **Direct Physical Raspberry Pi Mode** (also supports `--space <SpaceID>` or `--all-spaces`):
     ```bash
     python3 run_ide.py <RPI_IP> 6668
     ```
   - **Offline Simulator Mode** (starts local `MockAtlasThingServer` on `127.0.0.1:6668` with explicit `SIMULATED` badges):
     ```bash
     python3 run_ide.py --sim
     ```
   - **Raspberry Pi IoT-DDL**: Reference copy in [`Atlas_IoTDDL.xml`](Atlas_IoTDDL.xml) (`Thing_SSID = iotpjSmartSpace`, 4 `<Relationships>` across Light & Temperature entities).

2. Open your browser at:
   ```
   http://localhost:5050
   ```

## Tabs Overview

- **Things**: Discovers and displays connected Atlas Things/Raspberry Pi devices, their entities, network metadata, and `Live Tweet` vs `Simulated` origin.
- **Services**: Alphabetical catalog of all offered microservices per Thing, categorized into Sensors and Actuators, with direct hardware testing.
- **Relationships**: Interactive SVG dependency graph showing Order-based, Condition-based, Sequential, Type 4 I/O, Type 5 AND/OR Logic, and Loop links (both from live Space tweets and from the active App).
- **Apps & Editor**: Hybrid drag-and-drop Visual + JSON editor for Type 1–5 constructs + Looping, configurable Atlas working directory, context-scoped `Save App` (`.iot`), `Upload`, `Run`, `Stop`, and `Delete`.
- **Status Panel**: Docked bottom panel visible across all tabs showing running apps, Start Time, status (`Active`, `Stopped (Inactive)`, `Completed`), Type 4 interactive prompts, and execution trace logs.
