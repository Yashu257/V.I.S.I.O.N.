"""Local knowledge library - layer 2 of the knowledge core.

Knowledge that does not fit in model weights lives here, on-device, in a
SQLite FTS5 index. Karna adds documents; all 4 assistants can search them.
Works in any language the documents are written in. No internet, no keys.
"""
import os
import sqlite3


class KnowledgeLibrary:
    def __init__(self, path="knowledge.db"):
        self.path = path
        self.db = sqlite3.connect(path)
        self.db.execute(
            "CREATE VIRTUAL TABLE IF NOT EXISTS docs USING fts5(title, body, lang, owner)"
        )
        self.db.commit()

    def add_document(self, title, body, lang="en", owner="shared"):
        """owner: 'shared' (all assistants) or an assistant id ('jarvis', ...)."""
        self.db.execute(
            "INSERT INTO docs (title, body, lang, owner) VALUES (?, ?, ?, ?)",
            (title, body, lang, owner),
        )
        self.db.commit()

    def search(self, query, owner=None, limit=3):
        """Return up to `limit` text snippets matching query.
        If owner is given, shared docs + that assistant's own docs are searched."""
        terms = " ".join(f'"{w}"' for w in query.split() if len(w) > 2)
        if not terms:
            return []
        if owner:
            rows = self.db.execute(
                "SELECT title, body FROM docs WHERE docs MATCH ? AND (owner='shared' OR owner=?) "
                "ORDER BY rank LIMIT ?",
                (terms, owner, limit),
            ).fetchall()
        else:
            rows = self.db.execute(
                "SELECT title, body FROM docs WHERE docs MATCH ? ORDER BY rank LIMIT ?",
                (terms, limit),
            ).fetchall()
        return [f"{t}: {b[:500]}" for t, b in rows]

    def close(self):
        self.db.close()
