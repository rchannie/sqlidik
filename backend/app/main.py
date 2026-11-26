import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI, Header, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy import func, select, text

from . import models  # noqa: F401  (mendaftarkan tabel)
from .config import ASAL_DIIZINKAN, CRON_SECRET, DI_VERCEL, JWT_SEMENTARA, KODE_DAFTAR_GURU
from .db import Base, SesiLokal, engine
from .models import Pengguna
from .konten import isi_konten_bawaan
from .rute import auth, guru, kelas, sinkron

log = logging.getLogger("sqlidik")


def siapkan_basis_data():
    Base.metadata.create_all(engine)
    if engine.dialect.name == "postgresql":
        # Supabase membuka tabel di schema public lewat API-nya. RLS tanpa policy menutup akses itu,
        # sedangkan server ini tetap bisa membaca karena terhubung sebagai pemilik tabel.
        # Hanya tabel yang RLS-nya belum menyala yang diubah, supaya tidak mengunci tabel setiap server bangun.
        with engine.begin() as con:
            belum = con.execute(text(
                "SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace "
                "WHERE n.nspname = current_schema() AND c.relkind = 'r' AND NOT c.relrowsecurity"
            )).scalars().all()
            for nama in belum:
                con.execute(text(f'ALTER TABLE "{nama}" ENABLE ROW LEVEL SECURITY'))
    with SesiLokal() as db:
        isi_konten_bawaan(db)


@asynccontextmanager
async def siklus(app: FastAPI):
    if DI_VERCEL and engine.dialect.name == "sqlite":
        raise RuntimeError("DATABASE_URL belum diisi di Vercel. Isi dengan alamat Transaction pooler dari Supabase.")
    if DI_VERCEL and JWT_SEMENTARA:
        # Di Vercel server bisa berjalan di beberapa salinan sekaligus. Tanpa kunci tetap, token dari satu salinan
        # ditolak salinan lain dan siswa akan terus terlempar keluar.
        raise RuntimeError("JWT_SECRET belum diisi di Vercel. Isi dengan teks acak yang panjang.")
    siapkan_basis_data()
    if JWT_SEMENTARA:
        log.warning("JWT_SECRET belum diisi. Semua pengguna harus masuk ulang setiap server dinyalakan ulang.")
    if not KODE_DAFTAR_GURU:
        log.warning("KODE_DAFTAR_GURU belum diisi. Pendaftaran guru ditutup.")
    yield


app = FastAPI(title="SQLidik API", version="1.0.0", lifespan=siklus)
app.add_middleware(CORSMiddleware, allow_origins=ASAL_DIIZINKAN, allow_methods=["*"], allow_headers=["*"])


@app.middleware("http")
async def tanpa_cache(request: Request, call_next):
    respon = await call_next(request)
    if request.url.path.startswith("/api"):
        respon.headers["Cache-Control"] = "no-store"
    return respon


@app.exception_handler(RequestValidationError)
async def isian_salah(request: Request, exc: RequestValidationError):
    return JSONResponse(status_code=422, content={"detail": "Isian belum lengkap atau formatnya salah."})


@app.get("/")
def akar():
    return {"nama": "SQLidik API", "status": "jalan"}


@app.get("/api/sehat")
def sehat():
    return {"ok": True}


@app.get("/api/jaga")
def jaga(authorization: str | None = Header(default=None)):
    """Dipanggil Vercel Cron sekali sehari supaya project Supabase gratis tidak dijeda karena sepi."""
    if CRON_SECRET and authorization != f"Bearer {CRON_SECRET}":
        raise HTTPException(401, "Tidak diizinkan.")
    with SesiLokal() as db:
        db.scalar(select(func.count()).select_from(Pengguna))
    return {"ok": True}


for r in (auth.rute, sinkron.rute, kelas.rute, guru.rute):
    app.include_router(r)
