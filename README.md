# NitroStream 🚀

**NitroStream** is a lightweight, self-hosted home media server and private cloud storage system built with **Django**, **PostgreSQL**, **Waitress**, **Nginx**, and **Huey**. It gives you a modern Google Drive-style web interface, native desktop network drive mounting via WebDAV, granular user-level and link sharing, asynchronous thumbnail and video hover preview generation, and zero-copy media streaming — all on your own hardware without third-party cloud lock-in.

![Python](https://img.shields.io/badge/Python-3.11+-3776AB?style=for-the-badge&logo=python&logoColor=white)
![Django](https://img.shields.io/badge/Django-5.2+-092E20?style=for-the-badge&logo=django&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-14+-4169E1?style=for-the-badge&logo=postgresql&logoColor=white)
![Nginx](https://img.shields.io/badge/Nginx-1.24+-009639?style=for-the-badge&logo=nginx&logoColor=white)
![GPU Acceleration](https://img.shields.io/badge/NVIDIA_NVENC-Optional-76B900?style=for-the-badge&logo=nvidia&logoColor=white)
![WebDAV](https://img.shields.io/badge/WebDAV-RFC_4918-blue?style=for-the-badge)

---

## 📋 Table of Contents

- [Key Features](#-key-features)
- [Architecture Overview](#-architecture-overview)
- [Tech Stack](#-tech-stack)
- [Prerequisites](#-prerequisites)
- [Step-by-Step Setup (Windows, Linux & macOS)](#-step-by-step-setup-windows-linux--macos)
  - [1. Clone the Repository](#1-clone-the-repository)
  - [2. Create Virtual Environment & Install Dependencies](#2-create-virtual-environment--install-dependencies)
  - [3. Set Up PostgreSQL Database](#3-set-up-postgresql-database)
  - [4. Configure Environment Variables (`.env`)](#4-configure-environment-variables-env)
  - [5. Configure Django Host & CSRF Settings](#5-configure-django-host--csrf-settings)
  - [6. Run Migrations, Create Admin User & Collect Static Files](#6-run-migrations-create-admin-user--collect-static-files)
  - [7. Configure Nginx Reverse Proxy](#7-configure-nginx-reverse-proxy)
- [Running the Server Stack](#-running-the-server-stack)
- [Networking Configuration: With vs. Without Cloudflare](#-networking-configuration-with-vs-without-cloudflare)
  - [Option A: Without Cloudflare (Same Local Network / Wi-Fi / LAN)](#option-a-without-cloudflare-same-local-network--wi-fi--lan)
  - [Option B: With Cloudflare Tunnel (Secure Internet Access)](#option-b-with-cloudflare-tunnel-secure-internet-access)
- [Desktop Network Drive Mounting Guide (WebDAV)](#-desktop-network-drive-mounting-guide-webdav)
- [Key URLs & Endpoints](#-key-urls--endpoints)
- [Repository Structure](#-repository-structure)
- [CI/CD & Code Quality](#-cicd--code-quality)
- [Troubleshooting](#-troubleshooting)
- [Contributing & License](#-contributing--license)

---

## ✨ Key Features

- **🖥️ Delta-Synced WebDAV Network Drive (Desktop Mount):** Mount NitroStream directly as a native network drive (`Z:` on Windows File Explorer, Finder on macOS, or `davfs2` on Linux) via the built-in RFC 4918 `/webdav/` endpoint with HTTP Basic Auth. Supports CRUD, locking (`LOCK`/`UNLOCK`), `MOVE`/`COPY`, quota enforcement, and automatic background thumbnail/preview generation on upload.
- **🎬 Video Scrubbing Strips (Hover Previews):** Automatically generates low-bitrate animated WebP preview strips via FFmpeg with optional NVIDIA CUDA/NVENC hardware acceleration and automatic CPU fallback. Hover over any video card in the Drive UI to preview it instantly.
- **🖼️ Continuous Lightbox Gallery & Mobile Swipe:** Browse images and videos sequentially with Next/Prev buttons, keyboard arrow shortcuts (`←` / `→`), and touch swipe gestures on mobile devices.
- **👥 Dedicated Shared Drive Section:** Sidebar entry that organizes all folders and files shared with your account, grouped by sharer with avatars, item counts, breadcrumbs, and deep subfolder traversal.
- **🔒 Granular Account-Specific & Link Sharing:** Share individual files or entire folder subtrees using 128-bit UUID share tokens (`/share/<uuid>/`) with three access modes:
  - 🔒 **Private:** Owner access only.
  - 👥 **Restricted (Selected Accounts):** Share with specific NitroStream users via live autocomplete search (`/api/users/search/`) and multi-select chips.
  - 🌐 **Anyone with Link:** Accessible to any authenticated NitroStream user with the link.
- **🛡️ Strict Subtree Security & Protected Streaming:** Tree-walking boundary checks prevent directory traversal outside shared folders. Media files and hover previews are served securely through Nginx `X-Accel-Redirect` (zero-copy `sendfile` with byte-range video seeking) only after Django verifies ownership or share permissions.
- **💾 Per-User Storage Quotas:** Each user has a configurable `storage_quota_mb` (default `5000` MB / ~5 GB), enforced on web uploads and WebDAV uploads, and editable via Django Admin (`/admin/`).
- **📱 Mobile Responsive & Quick Upload FAB:** Collapsible off-canvas sidebar drawer (`☰`) and fixed floating action upload button (`+`) for phones and tablets.
- **⚡ Batch Uploads, Pagination & Fast Large Folders:** Drag-and-drop multi-file uploads, create/rename/delete folders, rename/move/delete files, folder tree sidebar caching, server-side pagination (60 files per page) with infinite scroll and skeleton loaders, `DocumentFragment` rendering with CSS `content-visibility: auto`, and 300ms debounced server-side search for smooth mobile browsing even in folders with thousands of files.
- **🔄 Background Media Conversion & Thumbnails:** Generates image thumbnails (JPEG, 300×300) and converts iPhone `.heic`/`.heif` photos via Pillow + `pillow-heif`. Legacy `serverapp` also includes optional `.mkv` → `.mp4` conversion controlled by `ENABLE_MP4_CONVERSION`.
- **⚡ Hot-Reload Enabled WSGI:** `Waitress` is wrapped with `hupper` in `run.py` so Python code edits reload automatically.

---

## 🏗️ Architecture Overview

```text
  [ Without Cloudflare — LAN ]
  Browser / Phone / WebDAV Client (same Wi-Fi)
          │
          ▼  http://<YOUR-SERVER-IP>:80
       [ Nginx ]  ──► /static/           ──► staticfiles/
          │       ──► /protected_media/  ──► media_storage/ (internal X-Accel-Redirect)
          ▼  http://127.0.0.1:8000
      [ Waitress (Django WSGI) ] ──► [ PostgreSQL ] (users, folders, metadata, shares)
          │
          ▼  enqueues background jobs
      [ Huey Worker ] (huey_queue.sqlite3) ──► Pillow / pillow-heif / FFmpeg


  [ With Cloudflare Tunnel — Internet Access ]
  Remote Device (anywhere)
          │
          ▼  https://your-domain.com
    [ Cloudflare Edge (TLS/HTTPS) ]
          │
          ▼  encrypted tunnel (no router port forwarding!)
     [ cloudflared ]
          │
          ▼  http://127.0.0.1:80
       [ Nginx ] ──► [ Waitress (Django WSGI) ] ──► [ PostgreSQL ] + [ Huey Worker ]
```

> **Important:** `stream_media` and `stream_preview` rely on Nginx `X-Accel-Redirect` (`/protected_media/`). Always run **Nginx** in front of Waitress (and point Cloudflare Tunnel to **Nginx on port 80**, not directly to Waitress on port 8000) so video streaming, byte-range seeking, and hover previews work properly.

---

## 🛠️ Tech Stack

| Layer | Technology |
| :--- | :--- |
| **Backend Framework** | Django 5.2 (Python 3.11+) |
| **Database** | PostgreSQL (via `psycopg2-binary`) |
| **WSGI Server** | Waitress 3.0 (with `hupper` auto-reloader) |
| **Reverse Proxy & Streaming** | Nginx (with `X-Accel-Redirect`, `sendfile`, 10 GB upload limit) |
| **Background Task Queue** | Huey 3.3 (`SqliteHuey` stored in `huey_queue.sqlite3`, 2 worker threads) |
| **Caching** | Django `LocMemCache` (folder tree caching with signal invalidation) |
| **Media Processing** | FFmpeg (optional CUDA/NVENC), Pillow 12, `pillow-heif` |
| **Protocols** | HTTP/1.1, WebDAV (RFC 4918) |
| **Remote Tunnel (Optional)** | Cloudflare Tunnel (`cloudflared`) |

> **Note:** `requirements.txt` also lists `redis` and `django-redis`, though the current `serverproject/settings.py` uses `LocMemCache` and SQLite-backed `Huey`, so a running Redis server is not required out of the box.

---

## ⚙️ Prerequisites

Install the following before setting up NitroStream:

| Software | Windows | Linux (Ubuntu/Debian) | macOS (Homebrew) |
| :--- | :--- | :--- | :--- |
| **Python 3.11+** | [python.org](https://www.python.org/downloads/) (check *"Add Python to PATH"*) | `sudo apt install python3 python3-venv python3-pip` | `brew install python@3.11` |
| **Git** | [git-scm.com](https://git-scm.com/) | `sudo apt install git` | `brew install git` |
| **PostgreSQL 14+** | [postgresql.org](https://www.postgresql.org/download/windows/) | `sudo apt install postgresql postgresql-contrib` | `brew install postgresql@16 && brew services start postgresql@16` |
| **FFmpeg** | `winget install Gyan.FFmpeg` (or extract to `C:\ffmpeg\bin` and add to `PATH`) | `sudo apt install ffmpeg` | `brew install ffmpeg` |
| **Nginx** | Download Windows zip from [nginx.org](https://nginx.org/en/download.html) & extract to `C:\nginx` | `sudo apt install nginx` | `brew install nginx` |
| **cloudflared** *(only if using Cloudflare)* | `winget install Cloudflare.cloudflared` (or download exe) | See [Cloudflare section](#option-b-with-cloudflare-tunnel-secure-internet-access) | `brew install cloudflared` |

> **Tip (FFmpeg fallback):** `media_manager/tasks.py` checks `ffmpeg` on `PATH`, then optional `imageio-ffmpeg` (`pip install imageio-ffmpeg`, not listed in `requirements.txt`), then `C:\ffmpeg\bin\ffmpeg.exe` and `C:\Program Files\ffmpeg\bin\ffmpeg.exe`. Installing FFmpeg directly onto your system `PATH` is recommended.

---

## 🚀 Step-by-Step Setup (Windows, Linux & macOS)

### 1. Clone the Repository

```bash
git clone <your-repo-url>
cd homeserver
```

*(Replace `<your-repo-url>` with your GitHub repository URL and adjust the folder name if different.)*

---

### 2. Create Virtual Environment & Install Dependencies

**Windows (PowerShell):**
```powershell
python -m venv venv
.\venv\Scripts\Activate.ps1
python -m pip install --upgrade pip
python -m pip install -r requirements.txt
```
*(If PowerShell blocks script execution, run `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned` once, or use Command Prompt with `.\venv\Scripts\activate.bat`.)*

**Linux / macOS:**
```bash
python3 -m venv venv
source venv/bin/activate
python -m pip install --upgrade pip
python -m pip install -r requirements.txt
```

> On Linux, if `psycopg2-binary` or `pillow-heif` fails to build on a less common architecture (e.g. ARM), install build headers first: `sudo apt install libpq-dev python3-dev libheif-dev`.

---

### 3. Set Up PostgreSQL Database

Create a dedicated database and user for NitroStream.

**Open `psql`:**
- **Windows:** Open **SQL Shell (psql)** from Start Menu and log in as `postgres`.
- **Linux:** `sudo -u postgres psql`
- **macOS:** `psql postgres`

**Run these SQL commands** (replace `your_strong_password` with your own password):
```sql
CREATE DATABASE nitrostream;
CREATE USER nitrostream WITH PASSWORD 'your_strong_password';
ALTER ROLE nitrostream SET client_encoding TO 'utf8';
ALTER ROLE nitrostream SET default_transaction_isolation TO 'read committed';
ALTER ROLE nitrostream SET timezone TO 'UTC';
GRANT ALL PRIVILEGES ON DATABASE nitrostream TO nitrostream;
\c nitrostream
GRANT ALL ON SCHEMA public TO nitrostream;
\q
```

---

### 4. Configure Environment Variables (`.env`)

Copy `env_sample` to `.env` in the project root (next to `manage.py`):

**Windows (PowerShell):**
```powershell
Copy-Item env_sample .env
```

**Linux / macOS:**
```bash
cp env_sample .env
```

Generate a secure Django secret key (with your virtual environment activated):
```bash
python -c "from django.core.management.utils import get_random_secret_key; print(get_random_secret_key())"
```

Edit `.env` and fill in your values (no spaces around `=` is safest across platforms):

```env
DJANGO_SECRET=<paste-generated-secret-key-here>
ALLOWED_HOSTS=127.0.0.1,localhost,<YOUR-SERVER-IP>
ENABLE_MP4_CONVERSION=False

DB_NAME=nitrostream
DB_USER=nitrostream
DB_PASSWORD=your_strong_password
DB_HOST=127.0.0.1
DB_PORT=5432
```

| Variable | Required | Description |
| :--- | :---: | :--- |
| `DJANGO_SECRET` | Yes | Cryptographic secret key used by Django sessions and CSRF protection. |
| `ALLOWED_HOSTS` | Yes | Comma-separated hostnames/IPs allowed to serve requests (no `http://` or trailing slashes). See [Networking Configuration](#-networking-configuration-with-vs-without-cloudflare). |
| `DB_NAME` | Yes | PostgreSQL database name (default in `settings.py`: `nitrostream`). |
| `DB_USER` | Yes | PostgreSQL username (default in `settings.py`: `nitrostream`). |
| `DB_PASSWORD` | Yes | PostgreSQL user password. |
| `DB_HOST` | No | PostgreSQL host (default: `127.0.0.1`). |
| `DB_PORT` | No | PostgreSQL port (default: `5432`). |
| `ENABLE_MP4_CONVERSION` | No | Optional flag (`True`/`False`) used by the legacy `serverapp/tasks.py` MKV-to-MP4 task. |

---

### 5. Configure Django Host & CSRF Settings

Review `serverproject/settings.py` before starting:

1. **`CSRF_TRUSTED_ORIGINS`:** Currently contains hardcoded sample entries. Replace them with **your actual origins** (including scheme `http://` or `https://`):
   - **LAN only:**
     ```python
     CSRF_TRUSTED_ORIGINS = [
         "http://localhost",
         "http://127.0.0.1",
         "http://<YOUR-SERVER-IP>",
     ]
     ```
   - **With Cloudflare domain (and LAN):**
     ```python
     CSRF_TRUSTED_ORIGINS = [
         "https://your-domain.com",
         "https://www.your-domain.com",
         "http://localhost",
         "http://127.0.0.1",
         "http://<YOUR-SERVER-IP>",
     ]
     ```
   *(For temporary Cloudflare Quick Tunnels, add `"https://<random-name>.trycloudflare.com"` or `"https://*.trycloudflare.com"`.)*

2. **`DEBUG`:** Set `DEBUG = False` in `serverproject/settings.py` before exposing NitroStream to the internet or untrusted users.
3. **Proxy headers:** `USE_X_FORWARDED_HOST = True` and `SECURE_PROXY_SSL_HEADER = ("HTTP_X_FORWARDED_PROTO", "https")` are already configured for Nginx and Cloudflare.
4. **Optional hardening in `run.py`:** `run.py` binds Waitress to `0.0.0.0:8000` by default. If you always access NitroStream through Nginx (port 80) or Cloudflare Tunnel, you can change `host='0.0.0.0'` to `host='127.0.0.1'` so port `8000` is only reachable locally by Nginx.

---

### 6. Run Migrations, Create Admin User & Collect Static Files

With your virtual environment activated:

```bash
python manage.py migrate
python manage.py createsuperuser
python manage.py collectstatic --noinput
```

Verify the Django configuration has no errors:
```bash
python manage.py check
```

*(You can also create regular user accounts via `/signup/` or manage users and storage quotas inside `/admin/`.)*

---

### 7. Configure Nginx Reverse Proxy

Use `nginx.conf.sample` as a starting point, **with two important adjustments**:
1. Point `/static/` to **`staticfiles/`** (Django's `STATIC_ROOT`), *not* `serverapp/static/`.
2. Add WebDAV-friendly headers (`proxy_request_buffering off`, `proxy_buffering off`, and `Destination`).

Replace `<ABSOLUTE-PATH-TO-PROJECT>` with your real path using forward slashes `/` (e.g. `D:/projects/homeserver` on Windows, `/home/user/homeserver` on Linux, or `/Users/user/homeserver` on macOS).

```nginx
server {
    listen 80;
    server_name _;

    # Allow up to 10 GB file uploads (matches Waitress / Django limits)
    client_max_body_size 10G;

    # Serve collected static files directly
    location /static/ {
        alias <ABSOLUTE-PATH-TO-PROJECT>/staticfiles/;
        expires 30d;
        add_header Cache-Control "public, no-transform";
    }

    # Internal protected media location (Django X-Accel-Redirect)
    # Direct external requests to /protected_media/ are blocked.
    location /protected_media/ {
        internal;
        alias <ABSOLUTE-PATH-TO-PROJECT>/media_storage/;

        sendfile on;
        tcp_nopush on;
        tcp_nodelay on;
        # Note: On Windows, comment out 'aio threads;' if Nginx reports it is unsupported.
        # aio threads;
    }

    # Proxy web app, REST APIs, and WebDAV to Waitress on port 8000
    location / {
        proxy_pass http://127.0.0.1:8000;
        proxy_set_header Host $http_host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header Destination $http_destination;

        # Better large upload & WebDAV streaming behavior
        proxy_request_buffering off;
        proxy_buffering off;

        # Extended timeouts for large uploads and streaming
        proxy_read_timeout 600s;
        proxy_connect_timeout 600s;
        proxy_send_timeout 600s;
    }
}
```

#### Where to place this config on each OS:

- **Windows (`C:\nginx\conf\nginx.conf`):**
  Open `C:\nginx\conf\nginx.conf` and replace the default `server { ... }` block inside `http { ... }` with the block above (keep `events { ... }`, `include mime.types;`, etc., and keep `aio threads;` commented out on Windows). Test with:
  ```powershell
  cd C:\nginx
  .\nginx.exe -t
  ```

- **Linux (Ubuntu / Debian):**
  ```bash
  sudo nano /etc/nginx/sites-available/nitrostream
  # Paste the server block above, then enable it:
  sudo ln -s /etc/nginx/sites-available/nitrostream /etc/nginx/sites-enabled/
  sudo rm -f /etc/nginx/sites-enabled/default
  sudo nginx -t
  sudo systemctl reload nginx
  ```
  *(Ensure Nginx user `www-data` has read/traverse permission on `<ABSOLUTE-PATH-TO-PROJECT>/staticfiles/` and `media_storage/` — e.g., `chmod o+x /home/<user>` or place the project in `/srv/nitrostream`.)*

- **macOS (Homebrew):**
  - **Apple Silicon:** `/opt/homebrew/etc/nginx/servers/nitrostream.conf`
  - **Intel Mac:** `/usr/local/etc/nginx/servers/nitrostream.conf`
  ```bash
  nginx -t
  brew services restart nginx
  ```
  *(Note: Homebrew Nginx listens on port `8080` by default unless you run with `listen 80;` and root/appropriate permissions, or change your access URLs/tunnel target to `http://127.0.0.1:8080`.)*

---

## 🏃 Running the Server Stack

NitroStream runs **3 processes**: the **Huey Worker**, the **Waitress WSGI Server**, and **Nginx**.

### Windows

#### Manual (3 terminals)

**Terminal 1 — Huey Background Worker:**
```powershell
cd <path-to-project>
.\venv\Scripts\Activate.ps1
python manage.py run_huey
```

**Terminal 2 — Waitress WSGI Server:**
```powershell
cd <path-to-project>
.\venv\Scripts\Activate.ps1
python run.py
```

**Terminal 3 — Nginx Reverse Proxy:**
```powershell
cd C:\nginx
start nginx
```

Useful Nginx commands on Windows:
```powershell
.\nginx.exe -s reload     # Reload config
.\nginx.exe -s quit       # Graceful stop
taskkill /f /im nginx.exe # Force stop
```

#### One-Click Launcher (`start_server.bat` / `stop_server.bat`)
The repository includes `start_server.bat` and `stop_server.bat` for Windows. Open `start_server.bat` first and update `PROJECT_DIR` (and `C:\nginx` if installed elsewhere) to match your machine, then double-click it to launch all 3 services.

---

### Linux / macOS

**Terminal 1 — Huey Background Worker:**
```bash
cd <path-to-project>
source venv/bin/activate
python manage.py run_huey
```

**Terminal 2 — Waitress WSGI Server:**
```bash
cd <path-to-project>
source venv/bin/activate
python run.py
```

**Terminal 3 — Nginx:**
- **Linux:** `sudo systemctl enable --now nginx` (runs in background)
- **macOS:** `brew services start nginx` (runs in background)

Once running, open `http://localhost/` in your browser (or `http://localhost:8080/` on macOS if you kept Homebrew's default port).

---

## 🌐 Networking Configuration: With vs. Without Cloudflare

Choose how you want to reach NitroStream:

| Feature | Option A: Without Cloudflare (LAN) | Option B: With Cloudflare Tunnel |
| :--- | :--- | :--- |
| **Access scope** | Devices on the same Wi-Fi / home network | Anywhere over the internet |
| **Protocol** | `http://` | Automatic `https://` |
| **Router port forwarding** | Not needed | Not needed |
| **Firewall port 80** | Must be allowed on LAN | Can stay closed externally |
| **Single file upload limit** | Up to **10 GB** | Limited by Cloudflare plan (~100 MB on Free plan) |
| **Cost / Domain** | Free, no domain needed | Free account (domain required for permanent URL) |

---

### Option A: Without Cloudflare (Same Local Network / Wi-Fi / LAN)

Follow these steps so phones, tablets, laptops, and desktop WebDAV clients on the **same Wi-Fi/router** can access NitroStream:

#### 1. Find Your Server's Local IPv4 Address
- **Windows (PowerShell / CMD):**
  ```powershell
  ipconfig
  ```
  Look for **IPv4 Address** under your active Wi-Fi or Ethernet adapter (e.g., `192.168.1.50`).
- **Linux:**
  ```bash
  hostname -I
  # or: ip -4 addr show
  ```
- **macOS:**
  ```bash
  ipconfig getifaddr en0
  ```
  *(Use `en1` if connected via Ethernet/secondary interface.)*

> **Tip:** Log into your router admin page and set a **DHCP Reservation / Static IP** for your server laptop/PC so `<YOUR-SERVER-IP>` never changes after a reboot.

#### 2. Update `.env` and `CSRF_TRUSTED_ORIGINS`
In `.env`:
```env
ALLOWED_HOSTS=127.0.0.1,localhost,<YOUR-SERVER-IP>
```
In `serverproject/settings.py`:
```python
CSRF_TRUSTED_ORIGINS = [
    "http://localhost",
    "http://127.0.0.1",
    "http://<YOUR-SERVER-IP>",
]
```
Restart Waitress (`python run.py`) after changing `.env` or `settings.py`.

#### 3. Allow Port 80 Through Your OS Firewall

- **Windows (PowerShell as Administrator):**
  ```powershell
  New-NetFirewallRule -DisplayName "NitroStream Nginx (Port 80)" -Direction Inbound -Protocol TCP -LocalPort 80 -Action Allow -Profile Private
  ```
  *(Or open `wf.msc` → Inbound Rules → New Rule → Port → TCP → `80` → Allow → **Private** profile only.)*

- **Linux (UFW — Ubuntu/Debian):**
  ```bash
  sudo ufw allow from 192.168.0.0/16 to any port 80 proto tcp
  # (Or allow on any subnet: sudo ufw allow 80/tcp)
  sudo ufw reload
  ```
  *(On Fedora/RHEL/CentOS with `firewalld`: `sudo firewall-cmd --permanent --add-service=http && sudo firewall-cmd --reload`.)*

- **macOS:**
  Open **System Settings → Network → Firewall** and ensure incoming connections are allowed for `nginx` (or temporarily check if the firewall is blocking port `80`/`8080`).

#### 4. Access from Other Devices on the Same Wi-Fi
Make sure the client device is connected to the **same network** (not a guest Wi-Fi with AP isolation enabled):
- **Web Interface:** `http://<YOUR-SERVER-IP>/`
- **Drive App:** `http://<YOUR-SERVER-IP>/drive/`
- **WebDAV Endpoint:** `http://<YOUR-SERVER-IP>/webdav/`

*(If your phone cannot connect: verify your server network profile is set to **Private** on Windows, confirm Nginx is listening on port 80, and check your router does not have "Client/AP Isolation" turned on.)*

---

### Option B: With Cloudflare Tunnel (Secure Internet Access)

Cloudflare Tunnel (`cloudflared`) securely exposes your local **Nginx** server over HTTPS without opening router ports or exposing your home IP address.

> **Always point `cloudflared` to Nginx (`http://127.0.0.1:80`)**, *not* directly to Waitress (`8000`). *(On macOS Homebrew default config, use `http://127.0.0.1:8080` if you didn't switch Nginx to port 80.)*

#### 1. Install `cloudflared`

- **Windows (PowerShell):**
  ```powershell
  winget install Cloudflare.cloudflared
  cloudflared --version
  ```
  *(Alternatively, download the Windows AMD64 binary from [Cloudflare Downloads](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/), rename it to `cloudflared.exe`, and place it in `C:\cloudflared\`.)*

- **Linux (Ubuntu / Debian):**
  ```bash
  curl -L https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-amd64.deb -o cloudflared.deb
  sudo dpkg -i cloudflared.deb
  cloudflared --version
  ```
  *(For ARM64 / Raspberry Pi, download `cloudflared-linux-arm64.deb` instead.)*

- **macOS (Homebrew):**
  ```bash
  brew install cloudflared
  cloudflared --version
  ```

#### 2A. Quick Tunnel (Fastest — Temporary Testing URL)

No Cloudflare account or domain required. With Huey, Waitress, and Nginx already running:

```bash
cloudflared tunnel --url http://127.0.0.1:80
```

Cloudflare will print a temporary public URL such as:
```text
https://random-words-here.trycloudflare.com
```

Add that hostname to `.env` and `serverproject/settings.py`:
```env
ALLOWED_HOSTS=127.0.0.1,localhost,random-words-here.trycloudflare.com
```
```python
CSRF_TRUSTED_ORIGINS = [
    "https://random-words-here.trycloudflare.com",
    "http://localhost",
    "http://127.0.0.1",
]
```
Restart Waitress (`python run.py`), then open the `https://...trycloudflare.com` URL from any device on the internet.

#### 2B. Named Tunnel (Permanent Custom Domain — Recommended)

Requires a free Cloudflare account with a domain managed on Cloudflare DNS.

1. **Authenticate `cloudflared`:**
   ```bash
   cloudflared tunnel login
   ```
   A browser link opens — select your domain and authorize it.

2. **Create a named tunnel:**
   ```bash
   cloudflared tunnel create nitrostream
   ```
   Note the printed **Tunnel ID** (`<TUNNEL-UUID>`) and credentials JSON path.

3. **Route your domain/subdomain to the tunnel:**
   ```bash
   cloudflared tunnel route dns nitrostream your-domain.com
   ```
   *(You can also use a subdomain like `drive.your-domain.com`.)*

4. **Create the tunnel config file:**
   - **Windows:** `%USERPROFILE%\.cloudflared\config.yml`
   - **Linux / macOS:** `~/.cloudflared/config.yml`

   ```yaml
   tunnel: <TUNNEL-UUID>
   credentials-file: <PATH-TO-CREDENTIALS-JSON>

   ingress:
     - hostname: your-domain.com
       service: http://127.0.0.1:80
     - hostname: www.your-domain.com
       service: http://127.0.0.1:80
     - service: http_status:404
   ```

5. **Update `.env` and `serverproject/settings.py`:**
   ```env
   ALLOWED_HOSTS=127.0.0.1,localhost,<YOUR-SERVER-IP>,your-domain.com,www.your-domain.com
   ```
   ```python
   # In serverproject/settings.py:
   DEBUG = False

   CSRF_TRUSTED_ORIGINS = [
       "https://your-domain.com",
       "https://www.your-domain.com",
       "http://localhost",
       "http://127.0.0.1",
       "http://<YOUR-SERVER-IP>",
   ]
   ```
   *(Keeping `<YOUR-SERVER-IP>` lets you continue using LAN access at full speed while also serving HTTPS over Cloudflare!)*

6. **Run the tunnel (Terminal 4):**
   ```bash
   cloudflared tunnel run nitrostream
   ```

   *(Optional — run as a background service: `sudo cloudflared service install` on Linux/macOS or `cloudflared service install` in an elevated PowerShell on Windows.)*

#### Cloudflare Notes & Limitations
- **Upload size limit:** Cloudflare's Free plan caps single HTTP request bodies at ~**100 MB**. For multi-gigabyte video uploads, upload over LAN (`http://<YOUR-SERVER-IP>/` or WebDAV on LAN).
- **WebDAV over Cloudflare:** Use `https://your-domain.com/webdav/` as the server URL in Windows Explorer, macOS Finder, or Linux `davfs2`.
- **Security:** Before exposing NitroStream publicly, set `DEBUG = False`, use a strong `DJANGO_SECRET`, and use strong account passwords (or restrict signups if it's strictly personal).

---

## 🖥️ Desktop Network Drive Mounting Guide (WebDAV)

NitroStream exposes a native RFC 4918 WebDAV endpoint at:
- **LAN:** `http://<YOUR-SERVER-IP>/webdav/`
- **Cloudflare:** `https://your-domain.com/webdav/`

Authenticate using your standard NitroStream username and password.

### 🪟 Windows (File Explorer / PowerShell)

**Command Line (PowerShell / CMD):**
```cmd
net use Z: http://<YOUR-SERVER-IP>/webdav /user:your_username your_password
```
*(With Cloudflare: `net use Z: https://your-domain.com/webdav /user:your_username your_password`.)*

**File Explorer GUI:**
1. Open **File Explorer** → Right-click **This PC** → **Map network drive**.
2. Choose Drive Letter: `Z:` (or any free letter).
3. Enter Folder: `http://<YOUR-SERVER-IP>/webdav/` (or `https://your-domain.com/webdav/`).
4. Check **"Connect using different credentials"** and enter your NitroStream username and password.

> **Windows HTTP Basic Auth tip:** Windows Explorer blocks Basic Auth over plain `http://` LAN URLs by default. Either connect over Cloudflare `https://`, or (only on a trusted home LAN) set registry value `HKEY_LOCAL_MACHINE\SYSTEM\CurrentControlSet\Services\WebClient\Parameters\BasicAuthLevel` (DWORD) to `2` and restart the **WebClient** service (`net stop webclient && net start webclient`).

### 🍎 macOS (Finder)
1. Open **Finder** → Press `Cmd + K` (or **Go → Connect to Server**).
2. Enter Server Address: `http://<YOUR-SERVER-IP>/webdav/` (or `https://your-domain.com/webdav/`).
3. Click **Connect**, choose **Registered User**, and enter your NitroStream username and password.

### 🐧 Linux (`davfs2`)
```bash
sudo apt install davfs2
sudo mkdir -p /mnt/nitrostream
sudo mount -t davfs http://<YOUR-SERVER-IP>/webdav/ /mnt/nitrostream
```
*(Enter your NitroStream username and password when prompted. Replace the URL with `https://your-domain.com/webdav/` when connecting through Cloudflare.)*

---

## 🔗 Key URLs & Endpoints

| Path | Purpose |
| :--- | :--- |
| `/` | Public landing page |
| `/drive/` | Main Drive SPA file manager |
| `/signup/`, `/login/`, `/logout/` | User authentication |
| `/admin/` | Django Admin (manage users, storage quotas, folders, files) |
| `/share/<uuid>/` | Shared file/folder gallery view |
| `/stream/<file_id>/` | Protected media streaming (`X-Accel-Redirect`) |
| `/preview/<file_id>/` | Protected animated WebP video hover preview |
| `/webdav/` | Native RFC 4918 WebDAV mount endpoint |
| `/api/folders/...`, `/api/files/...` | Folder & file CRUD REST APIs |
| `/api/shares/...`, `/api/shared-with-me/...` | Sharing & Shared Drive REST APIs |

---

## 📁 Repository Structure

```text
homeserver/
├── media_manager/                  # Primary Cloud Drive & Media Management App
│   ├── admin.py                    # Admin panels (User quota, Folder, MediaFile)
│   ├── forms.py                    # SignUp & Login forms
│   ├── models.py                   # User (quota), Folder, MediaFile & sharing M2M
│   ├── signals.py                  # Cache invalidation signals for folder tree
│   ├── tasks.py                    # Huey thumbnail & FFmpeg WebP preview tasks
│   ├── urls.py                     # Web SPA, REST APIs, sharing, & WebDAV routes
│   ├── views.py                    # APIs, auth, subtree share checks, streaming
│   ├── webdav.py                   # Native RFC 4918 WebDAV controller
│   ├── templates/media_manager/
│   │   ├── landing.html            # Public landing page with WebDAV mount guide
│   │   ├── drive.html              # Single Page Application (SPA) file manager
│   │   ├── shared_view.html        # Shared item viewer & lightbox gallery
│   │   ├── login.html              # Login page
│   │   └── signup.html             # Sign up page
│   └── static/media_manager/
│       ├── css/drive.css           # Dark theme UI & mobile responsive styles
│       └── js/drive.js             # SPA navigation, uploads, & swipe gallery JS
├── serverapp/                      # Legacy upload & HEIC/MKV conversion tasks
│   ├── models.py
│   ├── tasks.py                    # Optional MKV -> MP4 via ENABLE_MP4_CONVERSION
│   ├── urls.py
│   └── views.py
├── serverproject/                  # Django project configuration
│   ├── settings.py                 # DB, Huey, cache, static/media, proxy/CSRF config
│   ├── urls.py                     # Root URL configuration
│   └── wsgi.py                     # WSGI entrypoint
├── .github/workflows/sonarqube.yml # GitHub Actions SonarQube scan workflow
├── env_sample                      # Sample environment variables file
├── nginx.conf.sample               # Sample Nginx reverse proxy config
├── requirements.txt                # Python dependencies
├── manage.py                       # Django management CLI
├── run.py                          # Waitress WSGI server runner with hupper
├── start_server.bat                # Windows all-in-one launcher (edit paths first)
├── stop_server.bat                 # Windows stack stopper
├── setup.txt                       # Legacy Windows quick notes
├── homeserver.txt                  # Architecture & operations notes
├── sonar-project.properties        # SonarQube configuration
├── CONTRIBUTING.md                 # Pull request & code style guidelines
├── LICENSE                         # MIT License
└── README.md                       # Project documentation
```

---

## 🧪 CI/CD & Code Quality

This repository uses **GitHub Actions** and **SonarQube** (`.github/workflows/sonarqube.yml` and `sonar-project.properties`) to scan pushes and Pull Requests targeting `main`.

See [CONTRIBUTING.md](CONTRIBUTING.md) for the branch/PR workflow and coding conventions.

---

## 🛠️ Troubleshooting

| Issue | Likely Cause & Fix |
| :--- | :--- |
| **`400 Bad Request` (`DisallowedHost`)** | Add the hostname/IP you are visiting (no `http://` prefix) to `ALLOWED_HOSTS` in `.env`, then restart Waitress. |
| **`403 Forbidden` (CSRF verification failed)** | Add the full origin (including `http://` or `https://`) to `CSRF_TRUSTED_ORIGINS` in `serverproject/settings.py`, then restart Waitress. |
| **Videos/images load blank or broken** | Waitress is being accessed directly on port `8000` instead of through **Nginx**, or `/protected_media/` alias in Nginx doesn't point to `media_storage/`. Check Nginx config and access via port `80` (or Cloudflare URL). |
| **Thumbnails or hover previews aren't generated** | Ensure `python manage.py run_huey` is running in a separate terminal and FFmpeg is installed (`ffmpeg -version`). |
| **PostgreSQL `OperationalError: connection refused`** | Ensure the PostgreSQL service is running and `DB_NAME`, `DB_USER`, `DB_PASSWORD`, `DB_HOST`, and `DB_PORT` in `.env` match what you created. |
| **Phone can't reach `http://<YOUR-SERVER-IP>/`** | Confirm the firewall allows TCP port `80` (Windows Private profile / Linux `ufw`), server and phone are on the same Wi-Fi (not guest network), and AP/client isolation is off in router settings. |
| **Windows WebDAV rejects login over `http://`** | See the [Windows HTTP Basic Auth note](#-windows-file-explorer--powershell) above, or connect over Cloudflare `https://`. |
| **Upload fails >100 MB on Cloudflare** | Cloudflare's Free plan limits single request body size to ~100 MB. Use LAN (`http://<YOUR-SERVER-IP>/` or WebDAV) for large files. |
| **Port 80 already in use** | Another service (e.g., Apache, IIS on Windows, or existing Nginx) is bound to port 80. Stop it or configure Nginx on another port. |

---

## 🤝 Contributing & License

Contributions are welcome! Please read [CONTRIBUTING.md](CONTRIBUTING.md) before opening a Pull Request.

Distributed under the **MIT License**. See [LICENSE](LICENSE) for full details.
