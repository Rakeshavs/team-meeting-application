# 🚀 Shnoor Meetings: Ultimate Video Collaboration Suite

**Live Demo:** https://team-meeting-application-1.onrender.com/

![Shnoor Meetings](https://img.shields.io/badge/Status-Production--Ready-brightgreen)
![Tech](https://img.shields.io/badge/Tech-React%20%7C%20FastAPI%20%7C%20WebRTC-blue)
![License](https://img.shields.io/badge/License-MIT-yellow)


**Shnoor Meetings** is a premium, low-latency video conferencing platform built for high-performance collaboration. This single document contains everything you need to build, deploy, and scale the application.

---

## ✨ Key Features

- **🛡️ Industrial WebRTC Stability**: Implements "Perfect Negotiation" and ICE candidate buffering to ensure 99.9% connectivity across all firewalls.
- **⚡ Direct-Join Experience**: Instant meeting entry via URL, optimized for seamless "Google Meet" style joining.
- **🎙️ Real-time Live Captions**: High-accuracy instant transcription overlay.
- **📱 Premium Responsive UI**: Modern glassmorphic design for all devices.
- **💬 Integrated Real-time Chat**: Low-latency communication synchronized across all participants.

---

## 🛠️ Technology Stack

- **Frontend**: React 18, Vite, Vanilla CSS, Lucide Icons.
- **Backend**: FastAPI (Python), WebSockets for signaling.
- **Real-Time**: WebRTC P2P with global STUN/TURN support.
- **Database**: Supabase (PostgreSQL) for user management and authentication.

---

## 🚀 Full Project Setup

### Prerequisites
- [Node.js](https://nodejs.org/) (v16+)
- [Python 3.8+](https://www.python.org/)

---

### 🐍 Step 1: Backend Setup (Signaling & Auth)

1. **Navigate & Install**:
   ```bash
   cd backend
   pip install -r requirements.txt
   ```

2. **Environment Configuration**:
   Create `backend/.env` (see `backend/.env.example`):
   ```env
   # Leave DATABASE_URL empty to use local SQLite (local_storage.db),
   # or set your PostgreSQL / Supabase connection string:
   DATABASE_URL=
   FRONTEND_ORIGINS=http://localhost:5173,http://127.0.0.1:5173
   BACKEND_HOST=0.0.0.0
   BACKEND_PORT=8000
   ```

3. **Launch Server**:
   ```bash
   python main.py
   ```
   *Starting on `http://127.0.0.1:8000` (health check at `GET /api/health`)*

---

### ⚛️ Step 2: Frontend Setup (Web UI)

1. **Navigate & Install**:
   ```bash
   cd frontend
   npm install
   ```

2. **Environment Configuration**:
   Create `frontend/.env` (see `frontend/.env.example`):
   ```env
   VITE_API_BASE_URL=http://127.0.0.1:8000
   VITE_WS_BASE_URL=ws://127.0.0.1:8000
   VITE_GOOGLE_CLIENT_ID=your_google_oauth_client_id
   # Optional TURN relay for restrictive NATs/firewalls:
   # VITE_TURN_URL=turn:your-turn-server:3478
   # VITE_TURN_USERNAME=
   # VITE_TURN_CREDENTIAL=
   ```

3. **Launch Application**:
   ```bash
   npm run dev
   ```
   *Visit `http://localhost:5173`*

---

## 🏗️ Architecture Details

- **Signaling**: WebSockets orchestrate the peer handshake.
- **Handshake**: "Perfect Negotiation" solves the "Glare" problem (simultaneous offers).
- **Resiliency**: Heartbeat monitoring prevents timeouts on Render.com.
- **UI Fallbacks**: Integrated avatar support if camera is disabled.

---

## ☁️ Deployment Guide (Render.com)

### 1. Backend (Web Service)
- Build Command: `pip install -r requirements.txt`
- Start Command: `uvicorn main:app --host 0.0.0.0 --port $PORT`
- Env Vars:
  - `FRONTEND_ORIGINS` = Your deployed frontend URL (comma-separated if multiple)
  - `DATABASE_URL` = Your PostgreSQL / Supabase connection string (optional; falls back to local SQLite if omitted)

### 2. Frontend (Static Site)
- Build Command: `npm install && npm run build`
- Publish Directory: `dist`
- Env Vars: `VITE_API_BASE_URL`, `VITE_WS_BASE_URL`, `VITE_GOOGLE_CLIENT_ID`
- **Critical**: Set rewrite rules for SPA (`/*` -> `/index.html`).

---

## 🤝 Contributing & License

Distributed under the MIT License. Contributions are welcome via Pull Requests.

Developed with ❤️ by the Shnoor Meetings Team.
