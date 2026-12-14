import os
import sqlite3
from contextlib import contextmanager
from pathlib import Path

from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parents[1]
load_dotenv(ROOT / ".env")
DB_PATH = Path(os.getenv("GYANODYA_DB", str(ROOT / "data" / "catalogue.sqlite3")))
if not DB_PATH.is_absolute():
    DB_PATH = ROOT / DB_PATH

FIELDS = (
    "title", "author", "isbn", "publisher", "year", "edition", "category",
    "subject", "accession", "call_number", "floor", "room", "rack", "shelf",
    "description", "keywords", "directions",
)
FLOORS = ("0", "1")
FLOOR_ALIASES = {
    "0": "0", "ground": "0", "ground floor": "0", "g": "0", "gf": "0", "floor 0": "0",
    "1": "1", "first": "1", "first floor": "1", "1st": "1", "1st floor": "1", "floor 1": "1",
}
DEMO_LOCATIONS = (
    ("1", "101"), ("1", "102"), ("0", "G01"), ("0", "G02"), ("0", "G03"), ("1", "103"),
)
LEGACY_DEMO_LOCATIONS = dict(zip(
    (("1", "101"), ("1", "102"), ("2", "201"), ("2", "202"), ("3", "301"), ("3", "302")),
    DEMO_LOCATIONS,
))


def floor_code(value):
    return FLOOR_ALIASES.get(" ".join(value.casefold().split()))


def normalize_location(floor, room, demo):
    code = floor_code(floor)
    if code is not None:
        return code, room
    if demo:
        return LEGACY_DEMO_LOCATIONS.get((floor, room), (floor, room))
    return floor, room

SCHEMA = """
CREATE TABLE IF NOT EXISTS categories (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL COLLATE NOCASE UNIQUE
);
CREATE TABLE IF NOT EXISTS books (
    id INTEGER PRIMARY KEY,
    title TEXT NOT NULL,
    author TEXT NOT NULL DEFAULT '',
    isbn TEXT NOT NULL DEFAULT '',
    publisher TEXT NOT NULL DEFAULT '',
    year INTEGER,
    edition TEXT NOT NULL DEFAULT '',
    category INTEGER REFERENCES categories(id) ON DELETE SET NULL,
    subject TEXT NOT NULL DEFAULT '',
    accession TEXT COLLATE NOCASE UNIQUE,
    call_number TEXT NOT NULL DEFAULT '',
    floor TEXT NOT NULL, room TEXT NOT NULL, rack TEXT NOT NULL, shelf TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    keywords TEXT NOT NULL DEFAULT '',
    directions TEXT NOT NULL DEFAULT '',
    demo INTEGER NOT NULL DEFAULT 0,
    created TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    updated TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS books_category ON books(category);
CREATE INDEX IF NOT EXISTS books_created ON books(created);
CREATE TABLE IF NOT EXISTS covers (
    book_id INTEGER PRIMARY KEY REFERENCES books(id) ON DELETE CASCADE,
    image BLOB NOT NULL
);
CREATE TABLE IF NOT EXISTS admins (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    username TEXT NOT NULL COLLATE NOCASE,
    password_hash TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
    token TEXT PRIMARY KEY,
    admin_id INTEGER NOT NULL REFERENCES admins(id) ON DELETE CASCADE,
    csrf TEXT NOT NULL,
    expires INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS login_attempts (client TEXT NOT NULL, at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS login_attempts_client ON login_attempts(client, at);
CREATE TABLE IF NOT EXISTS metadata (key TEXT PRIMARY KEY, value TEXT NOT NULL);
"""


@contextmanager
def connect(write=False):
    connection = sqlite3.connect(DB_PATH, timeout=10)
    connection.row_factory = sqlite3.Row
    connection.create_function("fold", 1, str.casefold, deterministic=True)
    connection.execute("PRAGMA foreign_keys=ON")
    try:
        if write:
            connection.execute("BEGIN IMMEDIATE")
        yield connection
        connection.commit()
    except BaseException:
        connection.rollback()
        raise
    finally:
        connection.close()


DEMO = {
    "Management": [
        ("The Art of Strategy", "Aarav Mehra", "Competitive strategy"),
        ("Leading With Intent", "Naina Kaul", "Leadership"),
        ("The Adaptive Enterprise", "Rohan Seth", "Organizational design"),
        ("Decisions Under Uncertainty", "Ira Narang", "Decision science"),
    ],
    "Finance": [
        ("Foundations of Corporate Finance", "Meera Sanyal", "Corporate finance"),
        ("The Valuation Practice", "Dev Khanna", "Valuation"),
        ("Capital and Risk", "Anika Dutta", "Risk management"),
        ("Finance for Public Value", "Neel Arora", "Public finance"),
    ],
    "Marketing": [
        ("Principles of Modern Marketing", "Kabir Menon", "Consumer behaviour"),
        ("Markets in Motion", "Riya Batra", "Market research"),
        ("Designing Brand Meaning", "Sana Bakshi", "Brand management"),
        ("The Customer Experiment", "Vikram Sethi", "Marketing analytics"),
    ],
    "Economics": [
        ("Economics of Institutions", "Ishaan Rao", "Institutional economics"),
        ("Microeconomics in Practice", "Tara Anand", "Microeconomics"),
        ("Trade and Development", "Priya Sen", "Development economics"),
        ("Cities and the Economy", "Aryan Bose", "Urban economics"),
    ],
    "Operations": [
        ("The Resilient Supply Chain", "Aditya Gill", "Supply chains"),
        ("Operations by Design", "Maya Kothari", "Process design"),
        ("Service Systems", "Rhea Shah", "Service operations"),
        ("Planning for Variability", "Neil Kapoor", "Inventory planning"),
    ],
    "Research": [
        ("Research Methods in Business", "Leena Iyer", "Research design"),
        ("Evidence and Inference", "Arjun Roy", "Statistics"),
        ("Fieldwork in Organizations", "Diya Sood", "Qualitative methods"),
        ("Working With Data", "Nikhil Das", "Business analytics"),
    ],
}


def initialize():
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    with connect() as db:
        db.execute("PRAGMA journal_mode=WAL")
        db.executescript(SCHEMA)
    with connect(write=True) as db:
        if db.execute("SELECT 1 FROM metadata WHERE key='catalogue_initialized'").fetchone():
            for book in db.execute("SELECT id,floor,room,demo FROM books WHERE floor NOT IN ('0','1')").fetchall():
                floor, room = normalize_location(book["floor"], book["room"], book["demo"])
                if (floor, room) != (book["floor"], book["room"]):
                    db.execute("UPDATE books SET floor=?,room=? WHERE id=?", (floor, room, book["id"]))
            return
        if os.getenv("GYANODYA_SEED_DEMO", "1") == "1":
            for section, (category, books) in enumerate(DEMO.items()):
                category_id = db.execute("INSERT INTO categories(name) VALUES (?)", (category,)).lastrowid
                for index, (title, author, subject) in enumerate(books):
                    number = section * 4 + index + 1
                    floor, room = DEMO_LOCATIONS[section]
                    db.execute(
                        """INSERT INTO books(title, author, publisher, year, edition, category, subject,
                        accession, call_number, floor, room, rack, shelf, description, keywords, directions,
                        demo, created, updated) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,1,?,?)""",
                        (title, author, "Gyanodya Demo Press", 2023 + (3 - index) % 3, "1st",
                         category_id, subject, f"DEMO-{number:03}", f"{330+section}.{index:02}",
                         floor, room, f"R-{section+1:02}", f"S-{index+1:02}",
                         f"An illustrative catalogue record for a fictional book on {subject.lower()}.",
                         f"{category}, {subject}", "Example shelf location for the demonstration catalogue.",
                         f"2025-02-{(3-index)*6+section+1:02}T09:00:00.000Z",
                         f"2025-02-{(3-index)*6+section+1:02}T09:00:00.000Z"),
                    )
        db.execute("INSERT INTO metadata VALUES ('catalogue_initialized','1')")

