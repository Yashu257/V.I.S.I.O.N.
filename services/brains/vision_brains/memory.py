"""Per-assistant local conversation memory - JSON file store, local only.

Namespaces: one per assistant id ('jarvis', 'friday', 'edith', 'wall_e',
'vision') plus a 'shared' namespace every assistant can read.
Stored as a single JSON file: {namespace: [{"role": ..., "text": ...}, ...]}
Nothing leaves the device, no keys, no network.
"""
import json
from pathlib import Path

NAMESPACES = ("jarvis", "friday", "edith", "wall_e", "vision", "shared")


class MemoryStore:
    def __init__(self, path="memory.json", max_turns=50):
        self.path = Path(path)
        self.max_turns = max_turns
        if self.path.exists():
            self._data = json.loads(self.path.read_text(encoding="utf-8"))
        else:
            self._data = {}
        for ns in NAMESPACES:
            self._data.setdefault(ns, [])

    def _check(self, namespace):
        if namespace not in NAMESPACES:
            raise ValueError(f"Unknown memory namespace: {namespace}")

    def add(self, namespace, role, text):
        """role: 'user' or 'assistant'."""
        self._check(namespace)
        self._data[namespace].append({"role": role, "text": text})
        self._data[namespace] = self._data[namespace][-self.max_turns * 2:]
        self._save()

    def history(self, namespace, include_shared=True, limit=10):
        """Recent turns for a namespace, with shared turns merged in time order
        is not tracked across namespaces, so shared turns come first (they are
        background), then the assistant's own recent turns."""
        self._check(namespace)
        turns = []
        if include_shared and namespace != "shared":
            turns += self._data["shared"]
        turns += self._data[namespace]
        return turns[-limit:]

    def history_text(self, namespace, limit=10):
        """History formatted as context text for the brain prompt."""
        turns = self.history(namespace, limit=limit)
        if not turns:
            return ""
        lines = [f"{t['role']}: {t['text']}" for t in turns]
        return "Recent conversation:\n" + "\n".join(lines)

    def clear(self, namespace):
        self._check(namespace)
        self._data[namespace] = []
        self._save()

    def _save(self):
        self.path.write_text(
            json.dumps(self._data, ensure_ascii=False, indent=1), encoding="utf-8"
        )
