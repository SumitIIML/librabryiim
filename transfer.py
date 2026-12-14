import base64
import binascii
import csv
import io
import json
import re
import sqlite3
from datetime import datetime
from xml.etree.ElementTree import ParseError
from zipfile import BadZipFile, ZipFile

from defusedxml.common import DefusedXmlException
from fastapi import File, HTTPException, UploadFile
from fastapi.responses import Response
from openpyxl import Workbook, load_workbook
from openpyxl.cell import WriteOnlyCell
from openpyxl.utils.exceptions import InvalidFileException
from pydantic import ValidationError

from .catalogue import BookInput, CategoryInput, admin, normalize_cover, write_book
from .db import FIELDS, connect, normalize_location

SHEET_SIZE = 5 * 1024 * 1024
BACKUP_SIZE = 64 * 1024 * 1024
COLUMNS = (*FIELDS, "demo")
REQUIRED = {"title", "floor", "room", "rack", "shelf"}
FORMULA_PREFIX = re.compile(r"^[\s']*[=+\-@]")


def download(data, name, media_type):
    return Response(data, media_type=media_type, headers={"Content-Disposition": f'attachment; filename="{name}"'})


def spreadsheet(rows, kind, name):
    if kind == "csv":
        csv_output = io.StringIO(newline="")
        writer = csv.writer(csv_output)
        writer.writerow(COLUMNS)
        for row in rows:
            writer.writerow(["'" + value if isinstance(value, str) and FORMULA_PREFIX.match(value) else value for value in row])
        return download(csv_output.getvalue().encode("utf-8-sig"), f"{name}.csv", "text/csv")
    if kind == "xlsx":
        workbook = Workbook(write_only=True)
        sheet = workbook.create_sheet("Catalogue")
        sheet.append(COLUMNS)
        for row in rows:
            cells = []
            for value in row:
                cell = WriteOnlyCell(sheet, value=value)
                if isinstance(value, str):
                    cell.data_type = "s"
                cells.append(cell)
            sheet.append(cells)
        output = io.BytesIO()
        workbook.save(output)
        return download(output.getvalue(), f"{name}.xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
    raise HTTPException(422, "Choose CSV or XLSX.")


@admin.get("/export/{kind}")
def export_catalogue(kind: str):
    projection = ",".join("c.name" if field == "category" else f"b.{field}" for field in COLUMNS)
    with connect() as db:
        rows = db.execute(f"SELECT {projection} FROM books b LEFT JOIN categories c ON b.category=c.id ORDER BY b.id").fetchall()
    return spreadsheet(rows, kind, "gyanodya-catalogue")


@admin.get("/template/{kind}")
def template(kind: str):
    example = {"title": "Example book", "author": "Example author", "category": "Management",
               "accession": "EXAMPLE-001", "floor": "Ground Floor", "room": "G01", "rack": "R-01",
               "shelf": "S-01", "demo": 1}
    return spreadsheet([[example.get(field, "") for field in COLUMNS]], kind, "gyanodya-import-template")


def input_rows(raw, suffix):
    if suffix == "csv":
        yield from csv.reader(io.StringIO(raw.decode("utf-8-sig"), newline=""), strict=True)
        return
    if suffix != "xlsx":
        raise HTTPException(422, "Upload a CSV or Excel (.xlsx) file.")
    with ZipFile(io.BytesIO(raw)) as archive:
        entries = archive.infolist()
        if len(entries) > 300 or sum(member.file_size for member in entries) > 30 * 1024 * 1024:
            raise HTTPException(422, "The workbook expands beyond the supported size.")
    workbook = load_workbook(io.BytesIO(raw), read_only=True, data_only=False, keep_links=False)
    try:
        sheet = workbook.worksheets[0]
        sheet.reset_dimensions()
        for cells in sheet.iter_rows(max_col=len(COLUMNS) + 1):
            if any(getattr(cell, "data_type", "") == "f" for cell in cells):
                raise HTTPException(422, "Replace Excel formulas with values before importing.")
            row = [cell.value for cell in cells]
            while row and row[-1] is None:
                row.pop()
            yield row
    finally:
        workbook.close()


def parse_import(raw, suffix):
    rows = input_rows(raw, suffix)
    try:
        columns = [str(value or "").strip().lower().replace(" ", "_") for value in next(rows, [])]
        if not REQUIRED.issubset(columns) or set(columns) - set(COLUMNS) or len(set(columns)) != len(columns):
            raise HTTPException(422, "Use the template headers, including title, floor, room, rack and shelf.")
        for index, row in enumerate(rows, start=2):
            if index > 5001:
                raise HTTPException(422, "Import up to 5,000 rows per file.")
            if all(value in ("", None) for value in row):
                continue
            if len(row) > len(columns):
                raise HTTPException(422, f"Row {index} contains more cells than the header.")
            data = {}
            for key, value in zip(columns, row):
                if value is None or value == "":
                    continue
                if suffix == "csv" and value.startswith("'") and FORMULA_PREFIX.match(value[1:]):
                    value = value[1:]
                data[key] = value if key == "year" else str(value)
            yield index, data
    finally:
        rows.close()


@admin.post("/import")
def import_catalogue(file: UploadFile = File(...)):
    raw = file.file.read(SHEET_SIZE + 1)
    if not raw or len(raw) > SHEET_SIZE:
        raise HTTPException(422, "Choose a CSV or XLSX file up to 5 MB.")
    suffix = (file.filename or "").lower().rsplit(".", 1)[-1]
    try:
        rows = list(parse_import(raw, suffix))
        if not rows:
            raise HTTPException(422, "The file has no book rows.")
        with connect(write=True) as db:
            for index, record in rows:
                try:
                    demo_value = record.pop("demo", "0").strip().lower()
                    if demo_value not in {"0", "1", "true", "false", "yes", "no"}:
                        raise HTTPException(422, "The demo column accepts 1 or 0.")
                    category = str(record.pop("category", "")).strip()
                    if category:
                        category = CategoryInput(name=category).name
                        db.execute("INSERT OR IGNORE INTO categories(name) VALUES (?)", (category,))
                        record["category"] = db.execute("SELECT id FROM categories WHERE name=?", (category,)).fetchone()[0]
                    write_book(db, BookInput.model_validate(record), demo=demo_value in {"1", "true", "yes"})
                except ValidationError as exc:
                    error = exc.errors()[0]
                    raise HTTPException(422, f"Row {index}, {error['loc'][0]}: {error['msg']}") from exc
                except HTTPException as exc:
                    raise HTTPException(exc.status_code, f"Row {index}: {exc.detail}") from exc
    except (csv.Error, BadZipFile, InvalidFileException, ParseError, DefusedXmlException, ValueError, TypeError,
            KeyError, IndexError, OSError) as exc:
        raise HTTPException(422, "This file could not be read. Use the supplied template.") from exc
    return {"imported": len(rows)}


@admin.get("/backup")
def backup():
    with connect() as db:
        db.execute("BEGIN")
        categories = [dict(row) for row in db.execute("SELECT * FROM categories ORDER BY id")]
        books = [dict(row) for row in db.execute("SELECT * FROM books ORDER BY id")]
        covers = {row[0]: base64.b64encode(row[1]).decode("ascii") for row in db.execute("SELECT book_id,image FROM covers")}
    data = json.dumps({"version": 1, "categories": categories, "books": books, "covers": covers},
                      ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    if len(data) > BACKUP_SIZE:
        raise HTTPException(422, "This catalogue exceeds the in-app backup size. Use the server backup procedure.")
    return download(data, "gyanodya-backup.json", "application/json")


def valid_id(value):
    if type(value) is not int or not 0 < value < 2**63:
        raise ValueError("Invalid ID")
    return value


@admin.post("/restore")
def restore(file: UploadFile = File(...)):
    raw = file.file.read(BACKUP_SIZE + 1)
    if not raw or len(raw) > BACKUP_SIZE:
        raise HTTPException(422, "Choose a catalogue backup up to 64 MB.")
    try:
        backup_data = json.loads(raw)
        if backup_data["version"] != 1:
            raise ValueError("Unknown version")
        categories = [(valid_id(row["id"]), CategoryInput(name=row["name"]).name) for row in backup_data["categories"]]
        books = []
        for row in backup_data["books"]:
            fields = {key: row[key] for key in FIELDS}
            fields["accession"] = fields["accession"] or ""
            data = BookInput.model_validate(fields).model_dump()
            data["accession"] = data["accession"] or None
            created, updated = row["created"], row["updated"]
            if any(not isinstance(stamp, str) or not re.fullmatch(r"\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z", stamp)
                   for stamp in (created, updated)):
                raise ValueError("Invalid date")
            datetime.fromisoformat(created)
            datetime.fromisoformat(updated)
            if row["demo"] not in (0, 1):
                raise ValueError("Invalid demo flag")
            data["floor"], data["room"] = normalize_location(data["floor"], data["room"], row["demo"])
            books.append((valid_id(row["id"]), *(data[name] for name in FIELDS), int(row["demo"]), created, updated))
        covers = [(valid_id(int(key)), normalize_cover(base64.b64decode(value, validate=True)))
                  for key, value in backup_data["covers"].items()]
        with connect(write=True) as db:
            db.execute("DELETE FROM books")
            db.execute("DELETE FROM categories")
            db.executemany("INSERT INTO categories(id,name) VALUES (?,?)", categories)
            names = ("id", *FIELDS, "demo", "created", "updated")
            db.executemany(f"INSERT INTO books({','.join(names)}) VALUES ({','.join('?' for _ in names)})", books)
            db.executemany("INSERT INTO covers(book_id,image) VALUES (?,?)", covers)
    except (ValueError, TypeError, KeyError, AttributeError, RecursionError, binascii.Error, sqlite3.IntegrityError) as exc:
        raise HTTPException(422, "This file is not a valid Gyanodya catalogue backup.") from exc
    return {"restored": len(books)}

