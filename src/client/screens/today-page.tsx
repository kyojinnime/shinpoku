import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router";
import type { RoadmapDto } from "../../shared/roadmap";
import { ApiError, api, formatApiError } from "../lib/api";

function isNotFound(error: unknown): boolean {
  return error instanceof ApiError && error.code === "roadmap_not_found";
}

export function TodayPage() {
  const [roadmap, setRoadmap] = useState<RoadmapDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setRoadmap(await api.getRoadmap());
    } catch (caught) {
      if (isNotFound(caught)) {
        setRoadmap(null);
      } else {
        setError(formatApiError(caught));
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  if (loading) {
    return (
      <section className="page page-enter">
        <header className="page-head">
          <div>
            <p className="eyebrow">Hari ini</p>
            <h1>Hari ini</h1>
          </div>
        </header>
        <article className="card">
          <p className="lede">Memuat…</p>
        </article>
      </section>
    );
  }

  if (error) {
    return (
      <section className="page page-enter">
        <header className="page-head">
          <div>
            <p className="eyebrow">Hari ini</p>
            <h1>Hari ini</h1>
          </div>
        </header>
        <article className="card stack">
          <p className="notice notice-error" role="alert">
            {error}
          </p>
          <div className="form-actions">
            <button
              className="btn"
              onClick={() => {
                void load();
              }}
              type="button"
            >
              Coba lagi
            </button>
          </div>
        </article>
      </section>
    );
  }

  if (!roadmap) {
    return (
      <section className="page page-enter">
        <header className="page-head">
          <div>
            <p className="eyebrow">Mulai di sini</p>
            <h1>Hari ini</h1>
          </div>
        </header>
        <article className="card">
          <div className="placeholder">
            <h2>Belum ada goal belajar</h2>
            <p>
              Ubah satu goal menjadi roadmap, lalu jalani sesi belajar harian
              ±20 menit.
            </p>
            <div className="form-actions">
              <Link className="btn" to="/onboarding">
                Buat goal &amp; roadmap
              </Link>
            </div>
          </div>
        </article>
      </section>
    );
  }

  const masteredCount = roadmap.concepts.filter(
    (concept) => concept.status === "mastered"
  ).length;
  const nextConcept =
    roadmap.concepts.find((concept) => concept.status === "available") ??
    roadmap.concepts.find((concept) => concept.status === "learning") ??
    null;

  return (
    <section className="page page-enter">
      <header className="page-head">
        <div>
          <p className="eyebrow">Hari ini</p>
          <h1>{roadmap.goal.title}</h1>
        </div>
      </header>

      <article className="card stack">
        <p className="card-label">
          <span>GOAL AKTIF</span>
          <b>
            {masteredCount}/{roadmap.concepts.length} DIPAHAMI
          </b>
        </p>
        <p className="lede">{roadmap.summary}</p>
        {nextConcept ? (
          <p className="concept-next">
            <span className="concept-label">Konsep berikutnya:</span>{" "}
            {nextConcept.title}
          </p>
        ) : null}
        <div className="form-actions">
          <Link className="btn" to="/roadmap">
            Lihat roadmap
          </Link>
        </div>
        <p className="lede">
          Sesi harian (recall, konsep, teach-back, umpan balik AI, jadwal
          review) menyusul di tahap berikutnya.
        </p>
      </article>
    </section>
  );
}
