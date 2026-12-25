import type { FormEvent } from "react";
import { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router";
import type { GoalLevel } from "../../shared/roadmap";
import { api, formatApiError } from "../lib/api";
import { GOAL_LEVEL_LABELS } from "../lib/format";

const LEVEL_OPTIONS: GoalLevel[] = ["pemula", "pernah_belajar", "paham_dasar"];

const LEVEL_HINTS: Record<GoalLevel, string> = {
  pemula: "Belum punya dasar sama sekali",
  pernah_belajar: "Pernah belajar sedikit, perlu menyegarkan",
  paham_dasar: "Sudah paham dasar, siap ke konsep lanjutan",
};

function validate(outcome: string, minutes: string, days: string) {
  const trimmed = outcome.trim();
  if (trimmed.length < 10) {
    return "Ceritakan goal belajar minimal 10 karakter.";
  }
  const minutesValue = Number.parseInt(minutes, 10);
  if (
    !Number.isFinite(minutesValue) ||
    minutesValue < 5 ||
    minutesValue > 240
  ) {
    return "Menit per hari harus bilangan bulat 5–240.";
  }
  const daysValue = Number.parseInt(days, 10);
  if (!Number.isFinite(daysValue) || daysValue < 1 || daysValue > 7) {
    return "Hari per minggu harus bilangan bulat 1–7.";
  }
  return null;
}

export function OnboardingPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [outcome, setOutcome] = useState(() =>
    (searchParams.get("outcome") ?? "").slice(0, 1000)
  );
  const [level, setLevel] = useState<GoalLevel>("pemula");
  const [minutes, setMinutes] = useState("20");
  const [days, setDays] = useState("5");
  const [submitting, setSubmitting] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!submitting) {
      return;
    }
    setElapsed(0);
    const timer = window.setInterval(() => {
      setElapsed((value) => value + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [submitting]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    const validationError = validate(outcome, minutes, days);
    if (validationError) {
      setError(validationError);
      return;
    }
    setSubmitting(true);
    try {
      await api.createGoal({
        outcome: outcome.trim(),
        level,
        minutesPerDay: Number.parseInt(minutes, 10),
        daysPerWeek: Number.parseInt(days, 10),
      });
      navigate("/roadmap", { replace: true });
    } catch (caught) {
      setError(formatApiError(caught));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section className="page page-enter">
      <header className="page-head">
        <div>
          <p className="eyebrow">Mulai</p>
          <h1>Buat goal belajarmu</h1>
        </div>
      </header>
      <p className="lede">
        Jawab empat hal singkat. AI menyusun judul goal dan roadmap berisi
        konsep, prasyarat, alasan, kriteria mastery, dan sumber (jika riset web
        aktif). Maksimal 3 roadmap aktif — selesaikan atau arsipkan salah satu
        dulu bila slot penuh.
      </p>

      <article className="card">
        <form className="stack" onSubmit={handleSubmit}>
          <label className="field" htmlFor="goal-outcome">
            <span>Apa yang ingin kamu kuasai?</span>
            <textarea
              className="input"
              disabled={submitting}
              id="goal-outcome"
              maxLength={1000}
              onChange={(event) => setOutcome(event.target.value)}
              placeholder="Contoh: Bisa menulis fungsi generik TypeScript untuk proyek nyata"
              required
              rows={3}
              value={outcome}
            />
            <small>
              Tulis hasil yang ingin bisa kamu lakukan, bukan sekadar nama
              topik.
            </small>
          </label>

          <div className="form-grid">
            <label className="field" htmlFor="goal-level">
              <span>Level awal</span>
              <select
                className="input"
                disabled={submitting}
                id="goal-level"
                onChange={(event) => setLevel(event.target.value as GoalLevel)}
                value={level}
              >
                {LEVEL_OPTIONS.map((option) => (
                  <option key={option} value={option}>
                    {GOAL_LEVEL_LABELS[option]} — {LEVEL_HINTS[option]}
                  </option>
                ))}
              </select>
            </label>

            <div className="form-grid form-grid-tight">
              <label className="field" htmlFor="goal-minutes">
                <span>Menit / hari</span>
                <input
                  className="input"
                  disabled={submitting}
                  id="goal-minutes"
                  max="240"
                  min="5"
                  onChange={(event) => setMinutes(event.target.value)}
                  step="5"
                  type="number"
                  value={minutes}
                />
              </label>
              <label className="field" htmlFor="goal-days">
                <span>Hari / minggu</span>
                <input
                  className="input"
                  disabled={submitting}
                  id="goal-days"
                  max="7"
                  min="1"
                  onChange={(event) => setDays(event.target.value)}
                  step="1"
                  type="number"
                  value={days}
                />
              </label>
            </div>
          </div>

          {submitting ? (
            <div className="progress-card" role="status">
              <span aria-hidden="true" className="spinner" />
              <div>
                <strong>Menyusun roadmap kamu…</strong>
                <p>
                  Sudah {elapsed} detik. Biasanya 15–40 detik — AI sedang
                  memilih konsep, urutan prasyarat, dan kriteria mastery.
                </p>
              </div>
            </div>
          ) : null}

          {error ? (
            <p className="notice notice-error" role="alert">
              {error}
            </p>
          ) : null}

          <div className="form-actions">
            <button className="btn" disabled={submitting} type="submit">
              {submitting ? "Menyusun roadmap…" : "Buat roadmap"}
            </button>
            {submitting ? null : (
              <span className="lede">
                Membutuhkan provider AI aktif di Pengaturan.
              </span>
            )}
          </div>
        </form>
      </article>
    </section>
  );
}
