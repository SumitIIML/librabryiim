import io
import re
import sqlite3
import warnings
from typing import Annotated

from fastapi import APIRouter, Depends, File, HTTPException, Path, Query, UploadFile
from fastapi.responses import Response
from PIL import Image, ImageOps, UnidentifiedImageError
from pydantic import BaseModel, ConfigDict, Field, field_validator

from .auth import require_admin
from .db import FIELDS, FLOORS, connect, floor_code

public = APIRouter(prefix="/api")
admin = APIRouter(prefix="/api/admin", dependencies=[Depends(require_admin)])
Short = Annotated[str, Field(max_length=180)]
Location = Annotated[str, Field(min_length=1, max_length=100)]
MAX_IMAGE = 4 * 1024 * 1024
MAX_ID = 2**63 - 1
RecordId = Annotated[int, Path(ge=1, le=MAX_ID)]
CONTROL_CHARS = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\ufffe\uffff]")
Image.MAX_IMAGE_PIXELS = 20_000_000


class BookInput(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")
    title: Annotated[str, Field(min_length=1, max_length=250)]
    author: Short = ""
    isbn: Annotated[str, Field(max_length=32)] = ""
    publisher: Short = ""
    year: Annotated[int, Field(ge=1, le=9999)] | None = None
    edition: Short = ""
    category: Annotated[int, Field(gt=0, le=MAX_ID)] | None = None
    subject: Short = ""
    accession: Short = ""
    call_number: Short = ""
    floor: Location
    room: Location
    rack: Location
    shelf: Location
    description: Annotated[str, Field(max_length=6000)] = ""
    keywords: Annotated[str, Field(max_length=500)] = ""
    directions: Annotated[str, Field(max_length=2000)] = ""

    @field_validator("*")
    @classmethod
    def reject_control_characters(cls, value):
        if isinstance(value, str) and CONTROL_CHARS.search(value):
            raise ValueError("Remove unsupported control characters.")
        return value


class CategoryInput(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")
    name: Annotated[str, Field(min_length=1, max_length=100)]

    @field_validator("name")
    @classmethod
    def reject_control_characters(cls, value):
        if CONTROL_CHARS.search(value):
            raise ValueError("Remove unsupported control characters.")
        return value


SELECT = """SELECT b.*, c.name AS category_name, covers.book_id IS NOT NULL AS has_cover
            FROM books b LEFT JOIN categories c ON c.id=b.category
            LEFT JOIN covers ON covers.book_id=b.id"""
SORTS = {
    "recent": "b.created DESC, b.id DESC",
    "title": "b.title COLLATE NOCASE, b.id",
    "author": "b.author='' ASC, b.author COLLATE NOCASE, b.title COLLATE NOCASE, b.id",
    "updated": "b.updated DESC, b.id DESC",
    "year": "b.year DESC NULLS LAST, b.id DESC",
}


def book_json(row):
    book = dict(row)
    book["demo"] = bool(book["demo"])
    book["cover_url"] = f"/api/books/{book['id']}/cover?v={book['updated']}" if book.pop("has_cover") else None
    return book


def find_book(db, book_id):
    row = db.execute(SELECT + " WHERE b.id=?", (book_id,)).fetchone()
    if row is None:
        raise HTTPException(404, "This book could not be found.")
    return book_json(row)


@public.get("/catalogue")
def catalogue():
    with connect() as db:
        db.execute("BEGIN")
        totals = db.execute("SELECT count(*), coalesce(sum(demo),0) FROM books").fetchone()
        categories = [dict(row) for row in db.execute(
            """SELECT c.id,c.name,count(b.id) AS count FROM categories c LEFT JOIN books b ON b.category=c.id
               GROUP BY c.id ORDER BY c.name COLLATE NOCASE"""
        )]
        recent = [book_json(row) for row in db.execute(SELECT + " ORDER BY " + SORTS["recent"] + " LIMIT 4")]
    return {"total": totals[0], "demo_total": totals[1], "categories": categories, "floors": FLOORS, "recent": recent}


@public.get("/books")
def books(q: str = Query("", max_length=250), category: int | None = Query(None, ge=1, le=MAX_ID),
          floor: str = Query("", max_length=100), sort: str = "recent",
          page: int = Query(1, ge=1, le=1_000_000), limit: int = Query(16, ge=1, le=100)):
    conditions, values = [], []
    text = """fold(b.title || ' ' || b.author || ' ' || b.isbn || ' ' || b.subject || ' ' ||
              coalesce(c.name,'') || ' ' || b.keywords || ' ' || b.description || ' ' ||
              coalesce(b.accession,'') || ' ' || b.call_number)"""
    for term in q.casefold().split():
        normalized = re.sub(r"[-\s]", "", term)
        if re.fullmatch(r"[0-9]+x?", normalized):
            conditions.append(f"(instr({text}, ?) > 0 OR instr(replace(replace(fold(b.isbn),'-',''),' ',''), ?) > 0)")
            values.extend([term, normalized])
        else:
            conditions.append(f"instr({text}, ?) > 0")
            values.append(term)
    if category is not None:
        conditions.append("b.category=?")
        values.append(category)
    if floor:
        code = floor_code(floor)
        if code is None:
            raise HTTPException(422, "Choose Ground Floor or 1st Floor.")
        conditions.append("b.floor=?")
        values.append(code)
    where = (" WHERE " + " AND ".join(conditions)) if conditions else ""
    with connect() as db:
        db.execute("BEGIN")
        total = db.execute("SELECT count(*) FROM books b LEFT JOIN categories c ON c.id=b.category" + where, values).fetchone()[0]
        rows = db.execute(SELECT + where + " ORDER BY " + SORTS.get(sort, SORTS["recent"]) +
                          " LIMIT ? OFFSET ?", [*values, limit, (page - 1) * limit]).fetchall()
    return {"items": [book_json(row) for row in rows], "total": total, "page": page, "limit": limit}


@public.get("/books/{book_id}")
def get_book(book_id: RecordId):
    with connect() as db:
        return find_book(db, book_id)


@public.get("/books/{book_id}/cover")
def cover(book_id: RecordId):
    with connect() as db:
        row = db.execute("SELECT image FROM covers WHERE book_id=?", (book_id,)).fetchone()
    if not row:
        raise HTTPException(404, "This book has no cover image.")
    return Response(row[0], media_type="image/webp", headers={"Cache-Control": "no-cache"})


def write_book(db, book, book_id=None, demo=False):
    data = book.model_dump()
    data["accession"] = data["accession"] or None
    code = floor_code(data["floor"])
    if code is None:
        raise HTTPException(422, "Choose Ground Floor or 1st Floor.")
    data["floor"] = code
    if data["category"] and not db.execute("SELECT 1 FROM categories WHERE id=?", (data["category"],)).fetchone():
        raise HTTPException(422, "Select an existing category.")
    params = [data[name] for name in FIELDS]
    try:
        if book_id is None:
            fields = ",".join((*FIELDS, "demo"))
            placeholders = ",".join("?" for _ in range(len(FIELDS) + 1))
            return db.execute(f"INSERT INTO books({fields}) VALUES ({placeholders})", [*params, int(demo)]).lastrowid
        assignments = ",".join(f"{name}=?" for name in FIELDS)
        result = db.execute(
            f"UPDATE books SET {assignments}, updated=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=?",
            [*params, book_id],
        )
        if not result.rowcount:
            raise HTTPException(404, "This book could not be found.")
        return book_id
    except sqlite3.IntegrityError as exc:
        raise HTTPException(409, f"Accession number {data['accession']} already exists.") from exc


def normalize_cover(raw):
    if not raw or len(raw) > MAX_IMAGE:
        raise HTTPException(422, "Choose an image up to 4 MB.")
    try:
        with warnings.catch_warnings():
            warnings.simplefilter("error", Image.DecompressionBombWarning)
            with Image.open(io.BytesIO(raw), formats=["JPEG", "PNG", "WEBP"]) as source:
                if getattr(source, "is_animated", False):
                    raise HTTPException(422, "Choose a still cover image.")
                image = ImageOps.exif_transpose(source).convert("RGB")
                image.thumbnail((1200, 1200))
                result = io.BytesIO()
                image.save(result, format="WEBP", quality=85)
                return result.getvalue()
    except (UnidentifiedImageError, OSError, ValueError, Image.DecompressionBombError, Image.DecompressionBombWarning) as exc:
        raise HTTPException(422, "Choose a valid JPG, PNG, or WebP image under 20 megapixels.") from exc


def touch_book(db, book_id):
    db.execute("UPDATE books SET updated=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=?", (book_id,))


@admin.get("/dashboard")
def dashboard():
    with connect() as db:
        db.execute("BEGIN")
        books_count, authors = db.execute("SELECT count(*),count(DISTINCT nullif(fold(author),'')) FROM books").fetchone()
        categories = db.execute("SELECT count(*) FROM categories").fetchone()[0]
        counts = dict(db.execute("SELECT floor,count(*) FROM books GROUP BY floor").fetchall())
        floors = [{"floor": floor, "count": counts.get(floor, 0)} for floor in FLOORS]
        recent = [book_json(row) for row in db.execute(SELECT + " ORDER BY " + SORTS["recent"] + " LIMIT 6")]
        updated = [book_json(row) for row in db.execute(
            SELECT + " WHERE b.updated>b.created ORDER BY " + SORTS["updated"] + " LIMIT 6")]
    return {"books": books_count, "authors": authors, "categories": categories, "floors": floors,
            "unverified_floors": books_count - sum(item["count"] for item in floors),
            "recent": recent, "updated": updated}


@admin.post("/books", status_code=201)
def add_book(book: BookInput):
    with connect(write=True) as db:
        return find_book(db, write_book(db, book))


@admin.put("/books/{book_id}")
def edit_book(book_id: RecordId, book: BookInput):
    with connect(write=True) as db:
        return find_book(db, write_book(db, book, book_id))


@admin.delete("/books/{book_id}")
def delete_book(book_id: RecordId):
    with connect(write=True) as db:
        if not db.execute("DELETE FROM books WHERE id=?", (book_id,)).rowcount:
            raise HTTPException(404, "This book could not be found.")
    return {"ok": True}


@admin.put("/books/{book_id}/cover")
def upload_cover(book_id: RecordId, file: UploadFile = File(...)):
    image = normalize_cover(file.file.read(MAX_IMAGE + 1))
    with connect(write=True) as db:
        find_book(db, book_id)
        db.execute("INSERT OR REPLACE INTO covers(book_id,image) VALUES (?,?)", (book_id, image))
        touch_book(db, book_id)
        return find_book(db, book_id)


@admin.delete("/books/{book_id}/cover")
def delete_cover(book_id: RecordId):
    with connect(write=True) as db:
        find_book(db, book_id)
        db.execute("DELETE FROM covers WHERE book_id=?", (book_id,))
        touch_book(db, book_id)
        return find_book(db, book_id)


@admin.post("/categories", status_code=201)
def create_category(body: CategoryInput):
    return save_category(body)


@admin.put("/categories/{category_id}")
def rename_category(category_id: RecordId, body: CategoryInput):
    return save_category(body, category_id)


def save_category(body, category_id=None):
    try:
        with connect(write=True) as db:
            if category_id is None:
                category_id = db.execute("INSERT INTO categories(name) VALUES (?)", (body.name,)).lastrowid
            elif not db.execute("UPDATE categories SET name=? WHERE id=?", (body.name, category_id)).rowcount:
                raise HTTPException(404, "Category could not be found.")
    except sqlite3.IntegrityError as exc:
        raise HTTPException(409, "A category with this name already exists.") from exc
    return {"id": category_id, "name": body.name}


@admin.delete("/categories/{category_id}")
def delete_category(category_id: RecordId):
    with connect(write=True) as db:
        db.execute("UPDATE books SET updated=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE category=?", (category_id,))
        if not db.execute("DELETE FROM categories WHERE id=?", (category_id,)).rowcount:
            raise HTTPException(404, "Category could not be found.")
    return {"ok": True}

