import type { ReactNode } from "react";
import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router";
import type { TodayResponse } from "../../shared/session";
import { SessionFlow } from "../components/session-flow";
import { ApiError, api, formatApiError, notifyUsageChanged } from "../lib/api";
import { formatDate } from "../lib/format";

function isNoRoadmap(error: unknown): boolean {
  return error instanceof ApiError && error.code === "roadmap_not_found";
}

function PageFrame({
  children,
  eyebrow = "Hari ini",
  title = "Hari ini",
}: {
  children: ReactNode;
  eyebrow?: string;
  title?: string;
}) {
  return (
    <section className="page page-enter">
      <header className="page-head">
        <div>
          <p className="eyebrow">{eyebrow}</p>
          <h1>{title}</h1>
        </div>
      </header>
      {children}
    </section>
  );
}

export function TodayPage() {
  const [data, setData] = useState<TodayResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [running, setRunning] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    setNotFound(false);
    try {
      setData(await api.getToday());
    } catch (caught) {
      if (isNoRoadmap(caught)) {
        setNotFound(true);
        setData(null);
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
      <PageFrame>
        <article className="card">
          <p className="lede">Memuat sesi hari ini…</p>
        </article>
      </PageFrame>
    );
  }

  if (error) {
    return (
      <PageFrame>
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
      </PageFrame>
    );
  }

  if (notFound || !data) {
    return (
      <PageFrame eyebrow="Mulai di sini">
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
      </PageFrame>
    );
  }

  const { goal, progress, session } = data;

  if (running && session.status === "active") {
    return (
      <SessionFlow
        key={session.id}
        onExit={() => {
          setRunning(false);
        }}
        onFinished={() => {
          setRunning(false);
          notifyUsageChanged();
          void load();
        }}
        session={session}
      />
    );
  }

  const header = (
    <header className="page-head">
      <div>
        <p className="eyebrow">Hari ini · {formatDate(data.localDate)}</p>
        <h1>{goal.title}</h1>
      </div>
      <div className="chip-row">
        <span className="chip">
          {progress.mastered}/{progress.total} dipahami
        </span>
      </div>
    </header>
  );

  if (session.status === "completed") {
    return (
      <section className="page page-enter">
        {header}
        <article className="card stack">
          <p className="card-label">
            <span>SESI SELESAI</span>
            <b>SAMPAI JUMPA BESOK</b>
          </p>
          <h2 className="session-title">Sesi hari ini sudah selesai</h2>
          <p className="lede">
            Review terjadwal akan muncul otomatis saat jatuh tempo. Konsep
            berikutnya terbuka setelah prasyaratnya dikuasai.
          </p>
          <div className="form-actions">
            <Link className="btn" to="/roadmap">
              Lihat roadmap
            </Link>
          </div>
        </article>
      </section>
    );
  }

  const { concept, recall } = session;
  const recallCount = recall.length;

  return (
    <section className="page page-enter">
      {header}
      <article className="card stack">
        <p className="card-label">
          <span>SESI HARI INI</span>
          <b>±{goal.minutesPerDay} MENIT</b>
        </p>

        {concept ? (
          <>
            <h2 className="session-title">{concept.title}</h2>
            <p className="lede">{concept.why}</p>
            {concept.objective ? (
              <div>
                <p className="concept-label">Tujuan</p>
                <p className="feedback-text">{concept.objective}</p>
              </div>
            ) : null}
            <div>
              <p className="concept-label">Kriteria mastery</p>
              <ul className="criteria-list">
                {concept.masteryCriteria.map((criterion) => (
                  <li key={criterion}>{criterion}</li>
                ))}
              </ul>
            </div>
          </>
        ) : (
          <>
            <h2 className="session-title">Review saja hari ini</h2>
            <p className="lede">
              Tidak ada konsep baru yang bisa dibuka — fokus selesaikan review
              yang jatuh tempo.
            </p>
          </>
        )}

        {recallCount > 0 ? (
          <div>
            <p className="concept-label">Recall jatuh tempo ({recallCount})</p>
            <ul className="due-list">
              {session.recall.map((item) => (
                <li className="due-item" key={item.reviewItemId}>
                  <span>
                    {item.conceptTitle}{" "}
                    <span className="source-meta">
                      · {item.kind === "application" ? "aplikasi" : "recall"}
                    </span>
                  </span>
                  <span className="source-meta">
                    interval {item.intervalDays} hari
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        <div className="form-actions">
          <button
            className="btn"
            onClick={() => {
              setRunning(true);
            }}
            type="button"
          >
            {recallCount > 0 ? "Mulai sesi · Recall" : "Mulai sesi"}
          </button>
          <Link className="btn btn-ghost" to="/roadmap">
            Lihat roadmap
          </Link>
        </div>
        <p className="lede">
          Alur: review due → pelajari mini-lesson + contoh benar → quick check →
          teach-back dan tugas aplikasi → umpan balik AI → jadwal review
          berikutnya.
        </p>
      </article>
    </section>
  );
}
