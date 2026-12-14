# Gyanodya e-Library

Gyanodya e-Library is a book discovery and shelf-location application for an IIM Lucknow library catalogue. Visitors search without an account. A separate administrator dashboard manages records, categories and locations.

The starter catalogue contains **24 demonstration records**. Their titles, authors and physical locations are illustrative and do not represent actual IIM Lucknow library holdings. The book icon in the header is a replaceable logo placeholder. The library photo is Gyanodaya.JPG by Mrc iiml, released into the public domain. [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Gyanodaya.JPG)

## Run locally

Extract the ZIP into a writable folder. Install Python 3.11 or newer. The ZIP includes the compiled frontend. Install Node.js 22.12 or newer if you want to change the frontend and rebuild it.

To enable administrator access, copy .env.example to .env and set GYANODYA_ADMIN_USERNAME and GYANODYA_ADMIN_PASSWORD. Use a unique password of at least 12 characters. The server hashes these credentials when it creates the first administrator. Existing accounts remain in SQLite. Change an existing password under **Admin → Settings**. Store the bootstrap password securely and remove it from the environment once the account exists.

**Windows PowerShell**

    Copy-Item .env.example .env
    notepad .env
    .\start.ps1

If local PowerShell policy blocks the script, use the manual commands below.

**macOS or Linux**

    cp .env.example .env
    # Open .env in your editor and fill in the credentials
    sh start.sh

Open <http://127.0.0.1:8000/>. Choose **Admin Login** to open the dashboard. Press Ctrl+C in the terminal to stop the server. The first startup installs Python packages. The running site uses local assets and needs no external APIs.

### Manual startup

On Windows use py -3 -m venv .venv and replace .venv/bin/python with .venv\Scripts\python.exe.

    python3 -m venv .venv
    .venv/bin/python -m pip install -r requirements.txt
    .venv/bin/python -m uvicorn backend.main:app --host 127.0.0.1 --port 8000

To build the frontend, run npm --prefix frontend ci and npm --prefix frontend run build. Restart FastAPI after the first build. For development, run npm --prefix frontend run dev while FastAPI listens on port 8000. Open the Vite URL printed in your terminal. Set GYANODYA_SECURE_COOKIE=0 for local HTTP testing.

## Catalogue administration

- **Manage books** lists records by title, author, accession number, category or floor. Add or edit a book, then use its edit page to upload or remove a cover. Title, floor, room, rack and shelf are required. Choose Ground Floor or 1st Floor. An optional accession number must be unique.
- **Categories** lets you add, rename and delete categories. Deleting a category keeps its books and makes them uncategorised.
- **Import & export** accepts UTF-8 CSV or Excel .xlsx files up to 5 MB and 5,000 rows. Replace the sample row in the downloaded template and keep its headers. Use Ground Floor or 0, and 1st Floor or 1, in the floor column. Store identifiers such as ISBNs and accession numbers as text to preserve leading zeroes. The demo column uses 1 for demonstration and 0 for a regular record. Import creates missing categories. Invalid rows or duplicate accession numbers reject the entire import.
- **Export** downloads tabular records. Use a **Catalogue backup** for book covers and categories. Restoring a dashboard backup replaces the catalogue and preserves administrator accounts and active sessions.
- **Settings** changes the administrator password and closes other administrator sessions.

## Persistent storage and deployment

### Deploy to iimllibrary.duckdns.org with Docker Compose

Use an Ubuntu VM with a public IPv4 address, Docker Engine and the Compose plugin. An available Always Free Ampere A1 instance from Oracle Cloud with 1 OCPU and 6 GB RAM fits this configuration. Select an Always Free-eligible boot volume. Keep the site and SQLite volume on that disk.

Allow inbound TCP 80 and 443 in the cloud network and server firewall for Caddy. Use SSH key authentication and allow port 22 from the deployment client's IP. Claim iimllibrary in Duck DNS, then set its IPv4 address in the Duck DNS dashboard to the VM's public address. Confirm the DNS record before testing HTTPS. Caddy requests and renews the certificate for iimllibrary.duckdns.org.

On the server, extract the archive, enter the project directory, and run the following.

    cp .env.production.example .env.production
    chmod 600 .env.production
    # Edit .env.production and set the initial administrator credentials.
    docker compose up --build -d
    docker compose ps
    curl --fail https://iimllibrary.duckdns.org/api/catalogue

The archive includes the built frontend. Build it again before creating the image if you edit the React source. The app container uses a persistent SQLite volume and bootstraps an empty catalogue. Caddy persists its certificates in its own volume. To migrate catalogue records, use the local dashboard to download a catalogue backup, then restore it through the hosted dashboard. The backup contains all current records, including any demo records still in the local catalogue.

Keep a catalogue backup off the VM. Oracle can reclaim idle Always Free instances, and new instance capacity varies by home region.

For an update, replace the source and compiled frontend on the same server, then run docker compose up --build -d in the same project directory. Keep the named catalogue and Caddy volumes. To inspect an unsuccessful rollout, run docker compose logs app caddy.

### Run behind an existing institutional reverse proxy

SQLite stores books, covers, categories, the administrator account and sessions in data/catalogue.sqlite3 by default. Keep this directory on a persistent local disk and restrict access to the service account. Set GYANODYA_DB to use a different path. Set GYANODYA_SEED_DEMO=0 before first startup of a production database to start with an empty catalogue.

For an institutional server, build the frontend once. Run Uvicorn under a process supervisor on loopback behind an HTTPS reverse proxy. Set GYANODYA_SECURE_COOKIE=1. Keep public and admin routes on the same origin. If the proxy passes the client address, configure Uvicorn's forwarded allowlist with the trusted proxy address so login limits use real client IPs. Allow requests up to 65 MiB at the proxy to support the full catalogue restore limit. Use a managed secret or private service environment for initial credentials.

Download catalogue backups regularly. For disaster recovery, use the SQLite CLI's .backup command for a consistent snapshot while the application is live.

    sqlite3 data/catalogue.sqlite3 ".backup 'gyanodya-server-backup.sqlite3'"
    sqlite3 gyanodya-server-backup.sqlite3 "PRAGMA integrity_check;"

A full snapshot includes administrator hashes and sessions. Store it in a restricted location. To restore it, stop all application processes, preserve the existing data directory and its SQLite files, and deploy the verified snapshot in a clean data directory. To revoke its old sessions before restarting, run sqlite3 data/catalogue.sqlite3 "DELETE FROM sessions;".

## Project layout

- **frontend/src** contains the React and TypeScript public catalogue and admin console. Styles use Tailwind CSS and icons use Lucide.
- **backend/catalogue.py** owns the catalogue API. **backend/auth.py** handles Argon2id passwords, sessions, CSRF tokens and login limits. **backend/transfer.py** handles spreadsheets and backups.
- **backend/db.py** owns SQLite connections and schema. A future PostgreSQL migration can replace the database connection and SQL while preserving the API contract.

To add the authorised institute logo, place the logo in frontend/public and replace the placeholder in the Brand component in frontend/src/ui.tsx. Configure FastAPI to serve the logo file and rebuild the frontend.

