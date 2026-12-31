# Smart Face Recognition Attendance Management System

A full-stack, role-based Face Recognition Attendance Management System with three completely separate portals:

- **Admin Portal**: `/admin` (`/admin/login`)
- **Teacher Portal**: `/teachers` (`/teachers/login`)
- **Student Portal**: `/students` (`/students/login`)

## Architecture

- **Frontend**: React 18 + Vite + TypeScript + Tailwind CSS (`frontend/`)
- **Backend**: Python FastAPI + OpenCV + ReportLab (`backend/`)
- **Database, Auth, Storage & Realtime**: Supabase PostgreSQL with Row Level Security (`supabase/migrations/`)

Security principles:
- Frontend uses ONLY `VITE_SUPABASE_ANON_KEY`. The `SUPABASE_SERVICE_ROLE_KEY` is strictly server-side in `backend/.env`.
- Facial embeddings are encrypted at rest with Fernet (`EMBEDDING_ENCRYPTION_KEY`) in PostgreSQL `bytea`.
- No plain-text passwords are stored; all authentication runs through Supabase Auth.
- Unidentified faces are never automatically marked absent — teachers review the pending list before submitting every stage.
- Every manual correction requires a reason, records an immutable row in `attendance_corrections`, logs to `teacher_activity_logs`, and pushes a live notification to `/admin` via Supabase Realtime.

## 1. Supabase Setup

1. Create a Supabase project.
2. Run the SQL migrations in order in the Supabase SQL Editor:
   - `supabase/migrations/001_initial_schema.sql` (16 tables, indexes, triggers, `submit_attendance_session` RPC, RLS policies, private `student-photos` storage bucket, Realtime publication)
   - `supabase/migrations/002_seed_dev_data.sql` (4 default attendance stages, system settings, classes LKG–12th, sections A–D)
3. Create your initial Admin user in **Supabase Auth → Users**, then insert their profile row:
   ```sql
   INSERT INTO public.profiles (id, role, login_id, full_name, email, is_active)
   VALUES ('<AUTH_USER_UUID>', 'admin', 'ADMIN01', 'School Administrator', 'admin@school.edu', TRUE);
   ```

## 2. Backend Setup (FastAPI)

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
copy .env.example .env
# Generate an encryption key:
python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"
# Edit backend/.env with SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY, EMBEDDING_ENCRYPTION_KEY
uvicorn app.main:app --reload --port 8000
```

Interactive API documentation is available at:
- Swagger UI: `http://localhost:8000/docs`
- ReDoc: `http://localhost:8000/redoc`

> **Optional Deep Embedding Model**: Place OpenCV's `face_recognition_sface_2021dec.onnx` inside `backend/models/` to automatically switch from the built-in OpenCV descriptor fallback to deep SFace 128-D embeddings.

## 3. Frontend Setup (React + Vite)

```powershell
cd frontend
npm install
copy .env.example .env
# Set VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY, and VITE_API_BASE_URL=http://localhost:8000/api
npm run dev
```

Open `http://localhost:5173`.
