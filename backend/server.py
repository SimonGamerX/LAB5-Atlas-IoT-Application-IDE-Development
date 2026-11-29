"""
Atlas IoT Application IDE Web & REST Server
Course: B8019 - Programming the Internet of Things

Serves the Web-based IDE frontend and handles REST APIs for:
- Space meta-information and tabs (Things, Services, Relationships, Apps)
- App Manager (Save, Upload, Activate, Stop, Delete)
- Tweet Discovery & Virtual Space Simulator
- Status Panel & Live Log Stream
"""

import os
import sys
import json
import time
import socket
import logging
from http.server import HTTPServer, SimpleHTTPRequestHandler
from socketserver import ThreadingMixIn
import urllib.parse

from backend.atlas_core import SmartSpaceRegistry
from backend.tweet_listener import TweetListener
from backend.mock_space import MockAtlasThingServer, inject_mock_space
from backend.app_manager import AppManager

logger = logging.getLogger("AtlasServer")

def get_local_ip() -> str:
    """Detects primary network address where IDE is launched (works offline too)."""
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        s.connect(("8.8.8.8", 80))
        ip = s.getsockname()[0]
    except Exception:
        ip = "127.0.0.1"
        try:
            hostname_ip = socket.gethostbyname(socket.gethostname())
            if hostname_ip and not hostname_ip.startswith("127."):
                ip = hostname_ip
        except Exception:
            pass
    finally:
        s.close()
    return ip

class ThreadedHTTPServer(ThreadingMixIn, HTTPServer):
    daemon_threads = True

class AtlasRequestHandler(SimpleHTTPRequestHandler):
    registry: SmartSpaceRegistry
    listener: TweetListener
    mock_server: MockAtlasThingServer
    app_manager: AppManager
    frontend_dir: str
    network_ip: str
    server_port: int
    simulator_enabled: bool = True

    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=self.frontend_dir, **kwargs)

    def end_headers(self):
        self.send_header("Cache-Control", "no-cache, no-store, must-revalidate")
        super().end_headers()

    def do_GET(self):
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path
        query = urllib.parse.parse_qs(parsed.query)

        if path.startswith("/api/"):
            self._handle_api_get(path, query)
        else:
            # Default to index.html for root
            if path == "/" or path == "":
                self.path = "/index.html"
            super().do_GET()

    def do_POST(self):
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path

        if path.startswith("/api/"):
            content_length = int(self.headers.get("Content-Length", 0))
            post_data = self.rfile.read(content_length) if content_length > 0 else b"{}"
            try:
                data = json.loads(post_data.decode("utf-8"))
            except Exception:
                data = {}
            self._handle_api_post(path, data)
        else:
            self._send_json({"error": "Method not allowed"}, status=405)

    def do_DELETE(self):
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path
        query = urllib.parse.parse_qs(parsed.query)

        if path == "/api/apps/delete":
            identifier = query.get("filename", [""])[0] or query.get("name", [""])[0]
            if not identifier:
                content_length = int(self.headers.get("Content-Length", 0))
                if content_length > 0:
                    try:
                        data = json.loads(self.rfile.read(content_length).decode("utf-8"))
                        identifier = data.get("filename") or data.get("name", "")
                    except Exception:
                        pass
            res = self.app_manager.delete_app(identifier)
            self._send_json(res)
        else:
            self._send_json({"error": "Not Found"}, status=404)

    def _handle_api_get(self, path: str, query: dict):
        if path == "/api/space":
            # Space Meta-Information & tabs data
            snapshot = self.registry.get_space_snapshot()
            snapshot["meta"] = {
                "ide_network_address": f"{self.network_ip}:{self.server_port}",
                "host_ip": self.network_ip,
                "port": self.server_port,
                "simulator_active": self.simulator_enabled,
                "target_ip": getattr(self, "target_ip", "127.0.0.1"),
                "target_port": getattr(self, "target_port", 6668),
                "working_dir": self.app_manager.working_dir,
                "multicast_active": getattr(self.listener, "multicast_active", False),
                "mqtt_connected": getattr(self.listener, "mqtt_connected", False),
                "space_filter_enabled": getattr(self.registry, "filter_space_id", True),
                "has_real_things": any(t.source == "discovered" for t in self.registry.things.values()),
                "has_simulated_things": any(t.source == "simulated" for t in self.registry.things.values())
            }
            self._send_json(snapshot)

        elif path == "/api/tweets":
            with self.registry._lock:
                self._send_json({"tweets": self.registry.tweet_log})

        elif path == "/api/apps":
            apps = self.app_manager.scan_working_directory()
            self._send_json({"apps": apps, "working_dir": self.app_manager.working_dir})

        elif path == "/api/apps/load":
            name = query.get("name", [""])[0]
            app = self.app_manager.load_app(name)
            if app:
                self._send_json({"success": True, "app": app})
            else:
                self._send_json({"success": False, "error": f"App '{name}' not found"}, status=404)

        elif path == "/api/status":
            summary = self.app_manager.get_status_panel_summary()
            self._send_json({"status_panel": summary})

        elif path == "/api/logs":
            # Aggregate traces across active contexts
            all_logs = []
            for ctx in self.app_manager.active_contexts.values():
                all_logs.extend(ctx.trace_log)
            all_logs.sort(key=lambda x: x["timestamp"])
            self._send_json({"logs": all_logs[-100:]})

        elif path == "/api/config":
            self._send_json({"working_dir": self.app_manager.working_dir})

        elif path == "/api/target/scan":
            self._send_json({"detected": self._scan_arp_pis()})

        else:
            self._send_json({"error": "Unknown API endpoint"}, status=404)

    def _scan_arp_pis(self) -> list:
        """Auto-discovers Raspberry Pi nodes on the local subnet via ARP table (cross-platform)."""
        import subprocess, re
        detected_pis = []
        rpi_ouis = {"d4:91:0f", "b8:27:eb", "dc:a6:32", "e4:5f:01", "28:cd:c1", "d8:3a:dd", "2c:cf:67"}
        try:
            res = subprocess.run(["arp", "-a"], capture_output=True, text=True, timeout=3.0)
            for line in res.stdout.splitlines():
                ip_match = re.search(r'\b(\d{1,3}(?:\.\d{1,3}){3})\b', line)
                mac_match = re.search(r'((?:[0-9a-fA-F]{1,2}[:-]){5}[0-9a-fA-F]{1,2})', line)
                if ip_match and mac_match:
                    ip_str = ip_match.group(1)
                    raw_mac = mac_match.group(1).lower().replace("-", ":")
                    norm_mac = ":".join(part.zfill(2) for part in raw_mac.split(":"))
                    if norm_mac[:8] in rpi_ouis:
                        detected_pis.append({"ip": ip_str, "mac": norm_mac})
        except Exception as e:
            logger.warning(f"ARP scan failed: {e}")
        return detected_pis

    def _handle_api_post(self, path: str, data: dict):
        if path == "/api/apps/save":
            try:
                app_def = data.get("app", data)
                custom_filename = data.get("filename")
                res = self.app_manager.save_app(app_def, custom_filename)
                self._send_json(res)
            except Exception as e:
                self._send_json({"success": False, "error": str(e)}, status=400)

        elif path == "/api/apps/activate":
            identifier = data.get("filename") or data.get("name")
            res = self.app_manager.activate_app(identifier)
            self._send_json(res)

        elif path == "/api/apps/stop":
            identifier = data.get("filename") or data.get("name")
            res = self.app_manager.stop_app(identifier)
            self._send_json(res)

        elif path == "/api/apps/respond":
            identifier = data.get("filename") or data.get("name", "")
            value = data.get("value", "")
            res = self.app_manager.respond_to_app(identifier, value)
            self._send_json(res)

        elif path == "/api/logs/clear":
            self.app_manager.clear_logs()
            self._send_json({"success": True})

        elif path == "/api/target/set":
            target_ip = data.get("ip", "127.0.0.1").strip()
            target_port = int(data.get("port", 6668))
            thing_id = data.get("thing_id", "")
            is_simulator = bool(data.get("simulator", False))
            AtlasRequestHandler.simulator_enabled = is_simulator

            if is_simulator:
                AtlasRequestHandler.target_ip = "127.0.0.1"
                AtlasRequestHandler.target_port = 6668
                self.mock_server.start()
                inject_mock_space(self.registry, rpi_ip="127.0.0.1", port=6668)
            else:
                AtlasRequestHandler.target_ip = target_ip
                AtlasRequestHandler.target_port = target_port
                self.mock_server.stop()
                self.registry.clear_simulated()
                self.registry.update_target_hardware(target_ip, target_port, thing_id)

            self.app_manager.set_default_target(AtlasRequestHandler.target_ip, AtlasRequestHandler.target_port)

            self._send_json({
                "success": True,
                "target_ip": AtlasRequestHandler.target_ip,
                "target_port": AtlasRequestHandler.target_port,
                "thing_id": thing_id,
                "simulator_active": is_simulator
            })

        elif path == "/api/target/test":
            from backend.app_runtime import send_atlas_service_call
            target_ip = data.get("ip", "127.0.0.1").strip()
            target_port = int(data.get("port", 6668))
            thing_id = data.get("thing_id", "MySmartThing01")
            thing_services = [s for s in self.registry.services.values() if s.thing_id == thing_id]
            sensor_srv = next((s for s in thing_services if s.is_sensor()), None)
            if sensor_srv:
                test_service = sensor_srv.name
            elif thing_services:
                test_service = thing_services[0].name
            else:
                test_service = "Read_Light_Level" if thing_id == "MySmartThing01" else "Read_Temperature"
            res = send_atlas_service_call(target_ip, target_port, thing_id, self.registry.space_id or "iotpjSmartSpace", test_service, "()", timeout=3.0)
            if not res.get("success") and target_port != 8080:
                # Fallback check to port 8080 (Lab 4 Part One server)
                res_8080 = send_atlas_service_call(target_ip, 8080, thing_id, self.registry.space_id or "iotpjSmartSpace", test_service, "()", timeout=2.0)
                if res_8080.get("success"):
                    res = res_8080
                    res["suggested_port"] = 8080
            self._send_json(res)

        elif path == "/api/target/scan":
            self._send_json({"detected": self._scan_arp_pis()})

        elif path == "/api/target/selftest":
            # Complete hardware self-test sequence
            from backend.app_runtime import send_atlas_service_call
            target_ip = data.get("ip", "127.0.0.1").strip()
            target_port = int(data.get("port", 6668))
            thing_id = "MySmartThing01"
            space_id = self.registry.space_id or "iotpjSmartSpace"

            results = {}
            # 1. Red LED test
            r_red1 = send_atlas_service_call(target_ip, target_port, thing_id, space_id, "Set_Alarm_LED", "(1)", timeout=2.5)
            time.sleep(0.4)
            r_red0 = send_atlas_service_call(target_ip, target_port, thing_id, space_id, "Set_Alarm_LED", "(0)", timeout=2.0)
            results["red_led"] = r_red1.get("success", False)

            # 2. Green LED test
            r_grn1 = send_atlas_service_call(target_ip, target_port, thing_id, space_id, "Set_Cooling_Indicator", "(1)", timeout=2.0)
            time.sleep(0.4)
            r_grn0 = send_atlas_service_call(target_ip, target_port, thing_id, space_id, "Set_Cooling_Indicator", "(0)", timeout=2.0)
            results["green_led"] = r_grn1.get("success", False)

            # 3. Read Light
            r_light = send_atlas_service_call(target_ip, target_port, thing_id, space_id, "Read_Light_Level", "()", timeout=2.5)
            results["light"] = r_light.get("Return")
            results["light_ok"] = r_light.get("success", False)

            # 4. Read Temp
            r_temp = send_atlas_service_call(target_ip, target_port, thing_id, space_id, "Read_Temperature", "()", timeout=2.5)
            results["temp"] = r_temp.get("Return")
            results["temp_ok"] = r_temp.get("success", False)

            overall = bool(results["red_led"] and results["green_led"] and results["light_ok"] and results["temp_ok"])
            partial = bool(results["red_led"] or results["green_led"] or results["light_ok"] or results["temp_ok"])
            self._send_json({
                "success": overall,
                "partial": partial,
                "results": results,
                "active_port": r_light.get("active_port", target_port)
            })

        elif path == "/api/simulator/toggle":
            enabled = bool(data.get("enabled", not self.simulator_enabled))
            AtlasRequestHandler.simulator_enabled = enabled
            if enabled:
                inject_mock_space(self.registry)
                self.mock_server.start()
            else:
                self.mock_server.stop()
                self.registry.clear_simulated()
            self._send_json({"simulator_active": self.simulator_enabled})

        elif path == "/api/config":
            try:
                new_dir = data.get("working_dir")
                if new_dir is not None:
                    self.app_manager.set_working_directory(new_dir)
                self._send_json({"success": True, "working_dir": self.app_manager.working_dir})
            except Exception as e:
                self._send_json({"success": False, "error": str(e)}, status=400)

        elif path == "/api/service/call":
            # Direct manual service invocation
            from backend.app_runtime import send_atlas_service_call
            sname = data.get("service_name")
            req_thing_id = data.get("thing_id", "")
            inputs = data.get("inputs", "()")
            # Resolve target Thing (preferring explicit thing_id when provided)
            host, port, tid, sid = getattr(self, "target_ip", "127.0.0.1"), getattr(self, "target_port", 6668), req_thing_id or "MySmartThing01", self.registry.space_id or "iotpjSmartSpace"
            matched = None
            if req_thing_id:
                for s in self.registry.services.values():
                    if s.thing_id == req_thing_id and s.name == sname:
                        matched = s
                        break
            if not matched:
                for s in self.registry.services.values():
                    if s.name == sname:
                        matched = s
                        break
            if matched:
                tid = matched.thing_id
                sid = matched.space_id
                t = self.registry.things.get(tid)
                if t:
                    host, port = t.ip, t.port
            res = send_atlas_service_call(host, port, tid, sid, sname, inputs)
            self._send_json(res)

        else:
            self._send_json({"error": "Unknown API endpoint"}, status=404)

    def _send_json(self, payload: dict, status: int = 200):
        body = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Access-Control-Allow-Origin", "*")
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, format, *args):
        # Silence standard HTTP logs unless error
        if args and str(args[1]).startswith("4"):
            logger.warning(f"HTTP: {format % args}")

