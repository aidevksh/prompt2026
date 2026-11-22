"""Local preview community. Only deliberately published review fields are shared."""
import hashlib
import hmac
import os
import secrets
import sqlite3
from pathlib import Path

def connection():
    folder = Path(os.getenv("LOCALAPPDATA") or Path.home()) / "Majung"
    folder.mkdir(exist_ok=True)
    db = sqlite3.connect(folder / "reviews.sqlite3", timeout=5)
    db.row_factory = sqlite3.Row
    db.execute("CREATE TABLE IF NOT EXISTS reviews (id TEXT PRIMARY KEY, owner TEXT, place TEXT, stars INTEGER, body TEXT, country TEXT, age TEXT)")
    return db

def owner(token):
    return hashlib.sha256(token.encode()).hexdigest()

def recent(token):
    db = connection()
    try:
        rows = db.execute("SELECT * FROM reviews ORDER BY rowid DESC LIMIT 200")
        return [{"id": r["id"], "place": r["place"], "stars": r["stars"], "text": r["body"],
                 "country":r["country"], "age":r["age"], "mine": bool(token) and hmac.compare_digest(r["owner"],owner(token))}
                for r in rows]
    finally:
        db.close()

def change(data, token):
    db = connection()
    try:
        rowid = data.get("id") or secrets.token_hex(16)
        with db:
            existing = db.execute("SELECT owner FROM reviews WHERE id=?", (rowid,)).fetchone()
            if data.get("id") and (not existing or not hmac.compare_digest(existing["owner"],owner(token))):
                raise PermissionError()
            if data.get("remove"):
                db.execute("DELETE FROM reviews WHERE id=?", (rowid,))
            else:
                body,place = str(data["text"]).strip(),str(data["place"])
                stars=int(data["stars"])
                if not body or len(body)>800 or stars not in range(1,6) or place not in {"palace","market","gallery","rest","show","fan","museum","sema","national","history","chang","deok","lee"}:
                    raise ValueError()
                db.execute("INSERT INTO reviews VALUES(?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET place=excluded.place, stars=excluded.stars, body=excluded.body, country=excluded.country, age=excluded.age",
                    (rowid,owner(token),place,stars,body,str(data.get("country",""))[:7],str(data.get("age",""))[:12]))
        return rowid
    finally:
        db.close()
