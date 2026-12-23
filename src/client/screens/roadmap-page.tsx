import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router";
import type { RoadmapProposalDto } from "../../shared/chat";
import type { ConceptDto, RoadmapDto } from "../../shared/roadmap";
import { ProposalList } from "../components/proposal-list";
import { ApiError, api, formatApiError } from "../lib/api";
import {
  CONCEPT_STATUS_LABELS,
  formatDate,
  GOAL_LEVEL_LABELS,
} from "../lib/format";

function isNotFound(error: unknown): boolean {
  return error instanceof ApiError && error.code === "roadmap_not_found";
}

function ConceptCard({ concept }: { concept: ConceptDto }) {
  const number = String(concept.position).padStart(2, "0");
  return (
    <li className="concept-card" data-state={concept.status}>
      <div className="concept-head">
        <span aria-hidden="true" className="concept-num">
          {number}
        </span>
        <h2>{concept.title}</h2>
        <span className="badge concept-badge">
          {CONCEPT_STATUS_LABELS[concept.status]}
        </span>
      </div>

      <p className="concept-why">{concept.why}</p>

      <div className="concept-section">
        <p className="concept-label">Kriteria mastery</p>
        <ul className="criteria-list">
          {concept.masteryCriteria.map((criterion) => (
            <li key={criterion}>{criterion}</li>
          ))}
        </ul>
      </div>

      <p className="concept-prereq">
        <span className="concept-label">Prasyarat:</span>{" "}
        {concept.prerequisites.length > 0
          ? concept.prerequisites.map((item) => item.title).join(", ")
          : "—"}
      </p>

      {concept.sources.length > 0 ? (
        <div className="concept-section">
          <p className="concept-label">Sumber</p>
          <ul className="source-list">
            {concept.sources.map((source) => (
              <li className="source-item" key={source.url}>
                <a
                  className="source-link"
                  href={source.url}
                  rel="noopener noreferrer"
                  target="_blank"
                >
                  {source.title}
                </a>
                <span className="source-meta">
                  {source.publisher}
                  {source.fetchedAt
                    ? ` · diambil ${formatDate(source.fetchedAt)}`
                    : " · dari hasil pencarian"}
                </span>
                {source.quote ? (
                  <span className="source-quote">“{source.quote}”</span>
                ) : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </li>
  );
}

export function RoadmapPage() {
  const [roadmap, setRoadmap] = useState<RoadmapDto | null>(null);
  const [proposals, setProposals] = useState<RoadmapProposalDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    setNotFound(false);
    try {
      const [nextRoadmap, nextProposals] = await Promise.all([
        api.getRoadmap(),
        api.getProposals(),
      ]);
      setRoadmap(nextRoadmap);
      setProposals(nextProposals);
    } catch (caught) {
      if (isNotFound(caught)) {
        setNotFound(true);
        setRoadmap(null);
        setProposals([]);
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
            <p className="eyebrow">Belajar</p>
            <h1>Roadmap</h1>
          </div>
        </header>
        <article className="card">
          <p className="lede">Memuat roadmap…</p>
        </article>
      </section>
    );
  }

  if (error) {
    return (
      <section className="page page-enter">
        <header className="page-head">
          <div>
            <p className="eyebrow">Belajar</p>
            <h1>Roadmap</h1>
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

  if (notFound || !roadmap) {
    return (
      <section className="page page-enter">
        <header className="page-head">
          <div>
            <p className="eyebrow">Belajar</p>
            <h1>Roadmap</h1>
          </div>
        </header>
        <article className="card">
          <div className="placeholder">
            <h2>Belum ada roadmap</h2>
            <p>
              Buat goal belajarmu dulu — AI akan menyusun konsep, prasyarat,
              kriteria mastery, dan sumbernya.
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
  const hasAnySource = roadmap.concepts.some(
    (concept) => concept.sources.length > 0
  );

  return (
    <section className="page page-enter">
      <header className="page-head">
        <div>
          <p className="eyebrow">
            Roadmap v{roadmap.version}
            {roadmap.approvedAt
              ? ` · disetujui ${formatDate(roadmap.approvedAt)}`
              : ""}
          </p>
          <h1>{roadmap.goal.title}</h1>
        </div>
        <Link className="btn btn-ghost btn-small" to="/onboarding">
          + Goal baru
        </Link>
      </header>

      <p className="lede">{roadmap.summary}</p>

      <div className="chip-row">
        <span className="chip">{GOAL_LEVEL_LABELS[roadmap.goal.level]}</span>
        <span className="chip">{roadmap.goal.minutesPerDay} menit/hari</span>
        <span className="chip">{roadmap.goal.daysPerWeek} hari/minggu</span>
        <span className="chip">
          {masteredCount}/{roadmap.concepts.length} dipahami
        </span>
      </div>

      {proposals.length > 0 ? (
        <ProposalList
          onChanged={async () => {
            await load();
          }}
          proposals={proposals}
        />
      ) : null}

      <ol className="roadmap-list">
        {roadmap.concepts.map((concept) => (
          <ConceptCard concept={concept} key={concept.id} />
        ))}
      </ol>

      {hasAnySource ? null : (
        <p className="lede">
          Belum ada sumber eksternal di roadmap ini — riset web (Tavily) tidak
          aktif, jadi AI menyusun roadmap dari pengetahuannya sendiri.
        </p>
      )}
    </section>
  );
}
