import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router";
import type { RoadmapProposalDto } from "../../shared/chat";
import type {
  ConceptDto,
  RoadmapDto,
  RoadmapListDto,
  RoadmapListItemDto,
} from "../../shared/roadmap";
import { ProposalList } from "../components/proposal-list";
import { SourceList } from "../components/source-list";
import { api, formatApiError } from "../lib/api";
import {
  CONCEPT_STATUS_LABELS,
  formatDate,
  GOAL_LEVEL_LABELS,
} from "../lib/format";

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

      {concept.objective ? (
        <div className="concept-section">
          <p className="concept-label">Tujuan</p>
          <p className="concept-why">{concept.objective}</p>
        </div>
      ) : null}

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

      <SourceList sources={concept.sources} />
    </li>
  );
}

function RoadmapHeader({ version }: { version?: number }) {
  return (
    <header className="page-head">
      <div>
        <p className="eyebrow">
          {version === undefined ? "Belajar" : `Roadmap v${version}`}
        </p>
        <h1>Roadmap</h1>
      </div>
    </header>
  );
}

function RoadmapSwitcher({
  busy,
  items,
  onSelect,
  selectedRoadmapId,
}: {
  busy: boolean;
  items: RoadmapListItemDto[];
  onSelect: (roadmapId: string) => void;
  selectedRoadmapId: string | null;
}) {
  if (items.length === 0) {
    return null;
  }
  return (
    <nav aria-label="Pilih roadmap aktif" className="roadmap-switcher">
      {items.map((item) => {
        const selected = item.roadmap.id === selectedRoadmapId;
        return (
          <button
            aria-pressed={selected}
            className={`roadmap-tab ${selected ? "roadmap-tab-selected" : ""}`}
            disabled={busy}
            key={item.roadmap.id}
            onClick={() => {
              onSelect(item.roadmap.id);
            }}
            type="button"
          >
            <span className="roadmap-tab-title">{item.goal.title}</span>
            <span className="source-meta">
              {item.progress.mastered}/{item.progress.total} dipahami
              {selected ? " · terpilih untuk Chat" : ""}
            </span>
          </button>
        );
      })}
    </nav>
  );
}

function ArchiveConfirm({
  busy,
  onCancel,
  onConfirm,
  title,
}: {
  busy: boolean;
  onCancel: () => void;
  onConfirm: () => void;
  title: string;
}) {
  return (
    <article className="notice notice-warning stack" role="alert">
      <p>
        <strong>Arsipkan roadmap &ldquo;{title}&rdquo;?</strong> Roadmap keluar
        dari Today, review terjadwalnya berhenti ditagih, dan usulan pending
        ditolak. Data tetap tersimpan dan ikut export JSON.
      </p>
      <div className="form-actions">
        <button
          className="btn"
          disabled={busy}
          onClick={onConfirm}
          type="button"
        >
          {busy ? "Mengarsipkan…" : "Ya, arsipkan"}
        </button>
        <button
          className="btn btn-ghost"
          disabled={busy}
          onClick={onCancel}
          type="button"
        >
          Batal
        </button>
      </div>
    </article>
  );
}

function ActiveRoadmapContent({
  onChanged,
  proposals,
  roadmap,
}: {
  onChanged: () => Promise<void> | void;
  proposals: RoadmapProposalDto[];
  roadmap: RoadmapDto;
}) {
  const masteredCount = roadmap.concepts.filter(
    (concept) => concept.status === "mastered"
  ).length;
  return (
    <>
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
        <ProposalList onChanged={onChanged} proposals={proposals} />
      ) : null}

      <ol className="roadmap-list">
        {roadmap.concepts.map((concept) => (
          <ConceptCard concept={concept} key={concept.id} />
        ))}
      </ol>
    </>
  );
}

function FinishedSection({ items }: { items: RoadmapListItemDto[] }) {
  if (items.length === 0) {
    return null;
  }
  return (
    <section aria-labelledby="finished-heading" className="finished-section">
      <div className="section-head">
        <div>
          <p className="eyebrow">Tuntas &amp; arsip</p>
          <h2 id="finished-heading">Selesai</h2>
        </div>
        <span className="chip">{items.length} roadmap</span>
      </div>
      <ul className="finished-list">
        {items.map((item) => (
          <li className="finished-item" key={item.roadmap.id}>
            <div>
              <strong>{item.goal.title}</strong>
              <p className="source-meta">{item.goal.outcome}</p>
            </div>
            <div className="chip-row">
              <span className="badge">
                {item.roadmap.finishedReason === "completed"
                  ? "Selesai"
                  : "Diarsipkan"}
              </span>
              <span className="chip">
                {item.progress.mastered}/{item.progress.total} dipahami
              </span>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

function EmptyActiveState({ hasFinished }: { hasFinished: boolean }) {
  return (
    <article className="card">
      <div className="placeholder">
        <h2>Belum ada roadmap aktif</h2>
        <p>
          {hasFinished
            ? "Semua roadmap sudah selesai atau diarsipkan. Buat goal baru untuk mulai belajar lagi."
            : "Buat goal belajarmu dulu — AI akan menyusun konsep, prasyarat, kriteria mastery, dan sumbernya."}
        </p>
        <div className="form-actions">
          <Link className="btn" to="/onboarding">
            Buat goal &amp; roadmap
          </Link>
        </div>
      </div>
    </article>
  );
}

export function RoadmapPage() {
  const [overview, setOverview] = useState<RoadmapListDto | null>(null);
  const [roadmap, setRoadmap] = useState<RoadmapDto | null>(null);
  const [proposals, setProposals] = useState<RoadmapProposalDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmingArchive, setConfirmingArchive] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const nextOverview = await api.getRoadmaps();
      setOverview(nextOverview);
      const selectedId = nextOverview.selectedRoadmapId;
      const hasSelected =
        selectedId !== null &&
        nextOverview.active.some((item) => item.roadmap.id === selectedId);
      if (selectedId && hasSelected) {
        const [nextRoadmap, nextProposals] = await Promise.all([
          api.getRoadmap(selectedId),
          api.getProposals(selectedId),
        ]);
        setRoadmap(nextRoadmap);
        setProposals(nextProposals);
      } else {
        setRoadmap(null);
        setProposals([]);
      }
      setConfirmingArchive(false);
    } catch (caught) {
      setError(formatApiError(caught));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function handleSelect(roadmapId: string) {
    if (busy || roadmapId === overview?.selectedRoadmapId) {
      return;
    }
    setBusy(true);
    setActionError(null);
    setNotice(null);
    setConfirmingArchive(false);
    try {
      await api.selectRoadmap(roadmapId);
      await load();
    } catch (caught) {
      setActionError(formatApiError(caught));
    } finally {
      setBusy(false);
    }
  }

  async function handleArchive() {
    if (!roadmap || busy) {
      return;
    }
    setBusy(true);
    setActionError(null);
    setNotice(null);
    const { title } = roadmap.goal;
    try {
      await api.archiveRoadmap(roadmap.id);
      setNotice(`Roadmap "${title}" diarsipkan.`);
      await load();
    } catch (caught) {
      setActionError(formatApiError(caught));
      setConfirmingArchive(false);
    } finally {
      setBusy(false);
    }
  }

  if (loading && !overview) {
    return (
      <section className="page page-enter">
        <RoadmapHeader />
        <article className="card">
          <p className="lede">Memuat roadmap…</p>
        </article>
      </section>
    );
  }

  if (error && !overview) {
    return (
      <section className="page page-enter">
        <RoadmapHeader />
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

  if (!overview) {
    return null;
  }

  return (
    <section className="page page-enter">
      <header className="page-head">
        <div>
          <p className="eyebrow">
            {roadmap ? `Roadmap v${roadmap.version}` : "Belajar"}
            {roadmap?.approvedAt
              ? ` · disetujui ${formatDate(roadmap.approvedAt)}`
              : ""}
          </p>
          <h1>{roadmap ? roadmap.goal.title : "Roadmap"}</h1>
        </div>
        <div className="form-actions">
          {roadmap ? (
            <button
              className="btn btn-ghost btn-small"
              disabled={busy || confirmingArchive}
              onClick={() => {
                setConfirmingArchive(true);
                setNotice(null);
                setActionError(null);
              }}
              type="button"
            >
              Arsipkan roadmap
            </button>
          ) : null}
          <Link className="btn btn-ghost btn-small" to="/onboarding">
            + Goal baru
          </Link>
        </div>
      </header>

      {notice ? (
        <p className="notice notice-ok" role="status">
          {notice}
        </p>
      ) : null}
      {actionError ? (
        <p className="notice notice-error" role="alert">
          {actionError}
        </p>
      ) : null}

      <RoadmapSwitcher
        busy={busy}
        items={overview.active}
        onSelect={(roadmapId) => {
          void handleSelect(roadmapId);
        }}
        selectedRoadmapId={overview.selectedRoadmapId}
      />

      {confirmingArchive && roadmap ? (
        <ArchiveConfirm
          busy={busy}
          onCancel={() => {
            setConfirmingArchive(false);
          }}
          onConfirm={() => {
            void handleArchive();
          }}
          title={roadmap.goal.title}
        />
      ) : null}

      {roadmap ? (
        <ActiveRoadmapContent
          onChanged={load}
          proposals={proposals}
          roadmap={roadmap}
        />
      ) : (
        <EmptyActiveState hasFinished={overview.finished.length > 0} />
      )}

      <FinishedSection items={overview.finished} />
    </section>
  );
}
