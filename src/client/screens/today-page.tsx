import type { ReactNode } from "react";
import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router";
import type { TodayResponse, TodayRoadmapDto } from "../../shared/session";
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

function SessionCard({
  item,
  onStart,
}: {
  item: TodayRoadmapDto;
  onStart: () => void;
}) {
  const { goal, progress, session } = item;
  const recallCount = session.recall.length;
  const completed = session.status === "completed";
  const { concept } = session;

  return (
    <article className="card stack today-card">
      <p className="card-label">
        <span>{completed ? "SESI SELESAI" : "SESI HARI INI"}</span>
        <b>±{goal.minutesPerDay} MENIT</b>
      </p>

      <div className="today-card-head">
        <div>
          <p className="concept-label">Roadmap</p>
          <h2 className="session-title today-roadmap-title">{goal.title}</h2>
        </div>
        <span className="chip">
          {progress.mastered}/{progress.total} dipahami
        </span>
      </div>

      {completed ? (
        <>
          <p className="lede">
            Sesi hari ini sudah selesai. Review terjadwal akan muncul otomatis
            saat jatuh tempo; konsep berikutnya terbuka setelah prasyaratnya
            dikuasai.
          </p>
          <div className="form-actions">
            <Link className="btn btn-ghost" to="/roadmap">
              Lihat roadmap
            </Link>
          </div>
        </>
      ) : (
        <>
          {concept ? (
            <>
              <div>
                <p className="concept-label">Konsep hari ini</p>
                <h3 className="today-concept-title">{concept.title}</h3>
              </div>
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
              <p className="concept-label">
                Recall jatuh tempo ({recallCount})
              </p>
              <ul className="due-list">
                {session.recall.map((itemRecall) => (
                  <li className="due-item" key={itemRecall.reviewItemId}>
                    <span>
                      {itemRecall.conceptTitle}{" "}
                      <span className="source-meta">
                        ·{" "}
                        {itemRecall.kind === "application"
                          ? "aplikasi"
                          : "recall"}
                      </span>
                    </span>
                    <span className="source-meta">
                      interval {itemRecall.intervalDays} hari
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          <div className="form-actions">
            <button className="btn" onClick={onStart} type="button">
              {recallCount > 0 ? "Mulai sesi · Recall" : "Mulai sesi"}
            </button>
            <Link className="btn btn-ghost" to="/roadmap">
              Lihat roadmap
            </Link>
          </div>
          <p className="lede">
            Alur: review due → pelajari mini-lesson + contoh benar → quick check
            → teach-back dan tugas aplikasi → umpan balik AI → jadwal review
            berikutnya.
          </p>
        </>
      )}
    </article>
  );
}

export function TodayPage() {
  const [data, setData] = useState<TodayResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [runningRoadmapId, setRunningRoadmapId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    setNotFound(false);
    setRunningRoadmapId(null);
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
            <h2>Belum ada roadmap aktif</h2>
            <p>
              Buat goal belajar untuk memulai roadmap baru, atau buka Roadmap
              untuk melihat roadmap yang sudah selesai atau diarsipkan.
            </p>
            <div className="form-actions">
              <Link className="btn" to="/onboarding">
                Buat goal &amp; roadmap
              </Link>
              <Link className="btn btn-ghost" to="/roadmap">
                Lihat Roadmap
              </Link>
            </div>
          </div>
        </article>
      </PageFrame>
    );
  }

  const running = runningRoadmapId
    ? data.roadmaps.find(
        (item) =>
          item.roadmap.id === runningRoadmapId &&
          item.session.status === "active"
      )
    : undefined;

  if (running && runningRoadmapId) {
    return (
      <SessionFlow
        key={running.session.id}
        onExit={() => {
          setRunningRoadmapId(null);
        }}
        onFinished={() => {
          setRunningRoadmapId(null);
          notifyUsageChanged();
          void load();
        }}
        roadmapId={runningRoadmapId}
        session={running.session}
      />
    );
  }

  return (
    <section className="page page-enter">
      <header className="page-head">
        <div>
          <p className="eyebrow">Hari ini · {formatDate(data.localDate)}</p>
          <h1>Sesi hari ini</h1>
        </div>
        <div className="chip-row">
          <span className="chip">{data.roadmaps.length}/3 roadmap aktif</span>
        </div>
      </header>
      <p className="lede">
        Pilih roadmap yang mau dikerjakan dulu — tiap roadmap aktif punya satu
        sesi per hari.
      </p>
      <div className="today-grid">
        {data.roadmaps.map((item) => (
          <SessionCard
            item={item}
            key={item.roadmap.id}
            onStart={() => {
              setRunningRoadmapId(item.roadmap.id);
            }}
          />
        ))}
      </div>
    </section>
  );
}
