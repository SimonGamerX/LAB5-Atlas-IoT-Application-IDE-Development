"""
Atlas IoT Application Manager
Course: B8019 - Programming the Internet of Things

Implements Requirement 4:
- SAVE APP: Saves composed app as .iot JSON in the working directory
- UPLOAD APP: Loads saved .iot from working directory or file stream
- ACTIVATE: Initiates AppExecutionContext lifecycle, updates status panel
- STOP: Halts active execution context gracefully
- DELETE: Removes app from memory and disk storage
- Manages fixed (but changeable) "Atlas working directory"
"""

import os
import re
import json
import time
import logging
from typing import Dict, Any, List, Optional
from backend.app_runtime import AppExecutionContext

logger = logging.getLogger("AppManager")

class AppManager:
    def __init__(self, working_dir: str, registry, on_event_callback=None,
                 default_host: str = "127.0.0.1", default_port: int = 6668):
        self.working_dir = os.path.abspath(working_dir)
        self.registry = registry
        self.on_event_callback = on_event_callback
        self.default_host = default_host or "127.0.0.1"
        self.default_port = int(default_port or 6668)
        self.active_contexts: Dict[str, AppExecutionContext] = {}  # keyed by filename (or app_key)
        self.cached_apps: Dict[str, Dict[str, Any]] = {}          # keyed by filename (.iot)

        os.makedirs(self.working_dir, exist_ok=True)
        self.scan_working_directory()

    def set_default_target(self, host: str, port: int):
        """Updates fallback target IP/port for apps when services have not tweeted yet."""
        self.default_host = host or "127.0.0.1"
        self.default_port = int(port or 6668)

    def set_working_directory(self, new_path: str):
        """Allows changing the Atlas working directory."""
        if not new_path or not str(new_path).strip():
            raise ValueError("Working directory path cannot be empty.")
        abs_p = os.path.abspath(str(new_path).strip())
        os.makedirs(abs_p, exist_ok=True)
        self.working_dir = abs_p
        self.scan_working_directory()

    def sanitize_filename(self, name: str) -> str:
        """Requirement 4: Short name and no special characters, always ends with .iot"""
        raw = os.path.basename(name.strip()).replace("..", "_")
        base = re.sub(r'[^a-zA-Z0-9_\-\.]', '_', raw).lstrip(".")
        if not base:
            base = "atlas_app"
        if not base.endswith(".iot"):
            base = f"{base}.iot"
        return base

    def scan_working_directory(self) -> List[Dict[str, Any]]:
        """Requirement 4: Scans working directory to discover any apps stored."""
        found_apps = []
        new_cache: Dict[str, Dict[str, Any]] = {}
        if not os.path.exists(self.working_dir):
            self.cached_apps = new_cache
            return found_apps

        for fname in sorted(os.listdir(self.working_dir)):
            if fname.endswith(".iot"):
                fpath = os.path.join(self.working_dir, fname)
                try:
                    with open(fpath, "r", encoding="utf-8") as f:
                        data = json.load(f)
                        data["filename"] = fname
                        data["filepath"] = fpath
                        app_name = data.get("name", fname[:-4])
                        data["name"] = app_name
                        new_cache[fname] = data
                        found_apps.append(data)
                except Exception as e:
                    logger.warning(f"Error reading app file {fname}: {e}")
        self.cached_apps = new_cache
        found_apps.sort(key=lambda a: (str(a.get("name", "")).lower(), str(a.get("filename", "")).lower()))
        return found_apps

    def _resolve_key(self, identifier: str) -> Optional[str]:
        """Resolves a filename or app name to the unique filename key in cached_apps / active_contexts."""
        if not identifier:
            return None
        if identifier in self.cached_apps:
            return identifier
        # Try normalized .iot filename
        sanitized = self.sanitize_filename(identifier)
        if sanitized in self.cached_apps:
            return sanitized
        # Fallback: match by app['name']
        for fname, data in self.cached_apps.items():
            if data.get("name") == identifier:
                return fname
        if identifier in self.active_contexts:
            return identifier
        for key, ctx in self.active_contexts.items():
            if ctx.name == identifier:
                return key
        return None

    def save_app(self, app_def: Dict[str, Any], custom_filename: Optional[str] = None) -> Dict[str, Any]:
        """Requirement 4: SAVE APP into local file (.iot) based on working directory."""
        if not isinstance(app_def, dict):
            return {"success": False, "error": "Invalid application definition."}
        raw_name = str(app_def.get("name", "atlas_app")).strip()
        if raw_name.endswith(".iot"):
            raw_name = raw_name[:-4]
        clean_name = re.sub(r'[^a-zA-Z0-9_\-]', '_', raw_name)[:40].strip("_") or "atlas_app"
        app_def["name"] = clean_name

        filename = self.sanitize_filename(custom_filename or clean_name)
        filepath = os.path.join(self.working_dir, filename)

        app_def["last_saved"] = time.time()
        app_def["filename"] = filename
        app_def["filepath"] = filepath

        with open(filepath, "w", encoding="utf-8") as f:
            json.dump(app_def, f, indent=2)

        self.cached_apps[filename] = app_def
        logger.info(f"Saved IoT app '{clean_name}' to {filepath}")
        return {
            "success": True,
            "filename": filename,
            "filepath": filepath,
            "app": app_def
        }

    def load_app(self, app_name_or_filename: str) -> Optional[Dict[str, Any]]:
        """Requirement 4: UPLOAD APP (load from working directory)."""
        key = self._resolve_key(app_name_or_filename)
        if key and key in self.cached_apps:
            return self.cached_apps[key]

        filename = self.sanitize_filename(app_name_or_filename)
        filepath = os.path.join(self.working_dir, filename)
        if os.path.exists(filepath):
            with open(filepath, "r", encoding="utf-8") as f:
                data = json.load(f)
                data["filename"] = filename
                data["filepath"] = filepath
                self.cached_apps[filename] = data
                return data
        return None

    def activate_app(self, identifier: str) -> Dict[str, Any]:
        """Requirement 4: ACTIVATE app from list of apps, starts lifecycle."""
        key = self._resolve_key(identifier) or self.sanitize_filename(identifier)
        app_def = self.load_app(key) or self.load_app(identifier)
        if not app_def:
            return {"success": False, "error": f"App '{identifier}' not found."}

        ctx_key = app_def.get("filename") or key
        if ctx_key in self.active_contexts:
            ctx = self.active_contexts[ctx_key]
            if ctx.status == "Active":
                return {"success": False, "error": f"App '{app_def.get('name', ctx_key)}' is already Active."}

        ctx = AppExecutionContext(
            app_def,
            self.registry,
            on_event=self.on_event_callback,
            default_host=self.default_host,
            default_port=self.default_port
        )
        self.active_contexts[ctx_key] = ctx
        ctx.start()

        return {
            "success": True,
            "app_key": ctx_key,
            "app_name": ctx.name,
            "status": ctx.status,
            "start_time": ctx.start_time
        }

    def stop_app(self, identifier: str) -> Dict[str, Any]:
        """Requirement 4: STOP app execution, clean up resources, set inactive."""
        key = self._resolve_key(identifier)
        if not key or key not in self.active_contexts:
            return {"success": False, "error": f"App '{identifier}' is not running."}

        ctx = self.active_contexts[key]
        if ctx.status == "Completed":
            return {"success": False, "error": f"App '{ctx.name}' has already Completed and cannot be stopped."}
        if ctx.status != "Active":
            return {"success": False, "error": f"App '{ctx.name}' is already {ctx.status}."}

        ctx.stop()
        return {
            "success": True,
            "app_key": key,
            "app_name": ctx.name,
            "status": ctx.status
        }

    def respond_to_app(self, identifier: str, value: str) -> Dict[str, Any]:
        """Module 13 Type 4: Deliver runtime user input to an awaiting active app."""
        key = self._resolve_key(identifier)
        if not key or key not in self.active_contexts:
            return {"success": False, "error": f"App '{identifier}' is not active."}
        ctx = self.active_contexts[key]
        ok = ctx.submit_user_input(value)
        if not ok:
            return {"success": False, "error": f"App '{ctx.name}' is not awaiting input."}
        return {"success": True, "app_key": key, "app_name": ctx.name, "value": value}

    def delete_app(self, identifier: str) -> Dict[str, Any]:
        """Requirement 4: DELETE app from IDE and local storage."""
        key = self._resolve_key(identifier) or self.sanitize_filename(identifier)
        if key in self.active_contexts:
            ctx = self.active_contexts[key]
            if ctx.status == "Active":
                ctx.stop()
            del self.active_contexts[key]

        app_def = self.cached_apps.get(key)
        filepath = app_def.get("filepath") if app_def else os.path.join(self.working_dir, self.sanitize_filename(key))

        if filepath and os.path.exists(filepath):
            try:
                os.remove(filepath)
            except Exception as e:
                return {"success": False, "error": f"Could not remove file: {e}"}

        if key in self.cached_apps:
            del self.cached_apps[key]

        return {"success": True, "app_key": key}

    def clear_logs(self):
        """Clears execution trace logs across all contexts."""
        for ctx in self.active_contexts.values():
            ctx.trace_log.clear()

    def get_status_panel_summary(self) -> List[Dict[str, Any]]:
        """Returns rows for the bottom Status Panel."""
        summary = []
        for ctx_key, ctx in self.active_contexts.items():
            start_str = time.strftime("%H:%M:%S", time.localtime(ctx.start_time)) if ctx.start_time else "N/A"
            summary.append({
                "app_key": ctx_key,
                "app_name": ctx.name,
                "status": ctx.status,  # "Active", "Stopped", "Completed"
                "status_display": "Stopped (Inactive)" if ctx.status == "Stopped" else ctx.status,
                "start_time": start_str,
                "last_result": ctx.last_results,
                "can_stop": ctx.status == "Active",
                "simulated": ctx.used_simulated,
                "pending_prompt": ctx.pending_prompt if ctx.status == "Active" else None,
                "last_output": ctx.last_output
            })
        return summary
