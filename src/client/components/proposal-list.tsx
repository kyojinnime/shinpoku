import { useState } from "react";
import type {
  RoadmapPatchOperation,
  RoadmapProposalDto,
} from "../../shared/chat";
import { api, formatApiError } from "../lib/api";
import { formatDate } from "../lib/format";

export function describeOperation(op: RoadmapPatchOperation): string {
  if (op.op === "add_concept") {
    return `Tambah konsep "${op.title}"${
      op.after_concept_id
        ? ` setelah konsep ${op.after_concept_id.slice(0, 8)}…`
        : " di akhir roadmap"
    }`;
  }
  if (op.op === "remove_concept") {
    return `Hapus konsep ${op.concept_id.slice(0, 8)}…`;
  }
  const changes: string[] = [];
  if (op.title !== undefined) {
    changes.push(`judul → "${op.title}"`);
  }
  if (op.objective !== undefined) {
    changes.push(`tujuan → "${op.objective}"`);
  }
  if (op.why !== undefined) {
    changes.push("alasan");
  }
  if (op.mastery_criteria !== undefined) {
    changes.push("kriteria mastery");
  }
  return `Ubah konsep ${op.concept_id.slice(0, 8)}… (${changes.join(", ") || "tanpa field"})`;
}

interface ProposalListProps {
  onChanged: () => Promise<void> | void;
  proposals: RoadmapProposalDto[];
}

export function ProposalList({ proposals, onChanged }: ProposalListProps) {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  if (proposals.length === 0) {
    return null;
  }

  async function handle(id: string, action: "approve" | "reject") {
    setBusyId(id);
    setError(null);
    setNotice(null);
    try {
      if (action === "approve") {
        const result = await api.approveProposal(id);
        setNotice(
          `Usulan diterapkan. Roadmap sekarang versi ${result.roadmap?.version ?? "baru"}.`
        );
      } else {
        await api.rejectProposal(id);
        setNotice("Usulan ditolak. Roadmap tidak berubah.");
      }
      await onChanged();
    } catch (caught) {
      setError(formatApiError(caught));
    } finally {
      setBusyId(null);
    }
  }

  return (
    <article className="card stack">
      <p className="card-label">
        <span>USULAN PERUBAHAN ROADMAP</span>
        <b>{proposals.length} MENUNGGU</b>
      </p>
      {notice ? (
        <p className="notice notice-ok" role="status">
          {notice}
        </p>
      ) : null}
      {error ? (
        <p className="notice notice-error" role="alert">
          {error}
        </p>
      ) : null}
      <ul className="proposal-list">
        {proposals.map((proposal) => (
          <li className="proposal-item" key={proposal.id}>
            <div className="proposal-head">
              <strong>{proposal.summary}</strong>
              <span className="source-meta">
                {proposal.channel === "telegram" ? "Telegram" : "Chat"} ·{" "}
                {formatDate(proposal.createdAt)}
              </span>
            </div>
            <ul className="criteria-list">
              {proposal.patch.operations.map((op) => (
                <li key={`${proposal.id}-${op.op}-${describeOperation(op)}`}>
                  {describeOperation(op)}
                </li>
              ))}
            </ul>
            <div className="form-actions">
              <button
                className="btn btn-small"
                disabled={busyId !== null}
                onClick={() => {
                  void handle(proposal.id, "approve");
                }}
                type="button"
              >
                {busyId === proposal.id ? "Memproses…" : "Terapkan"}
              </button>
              <button
                className="btn btn-ghost btn-small"
                disabled={busyId !== null}
                onClick={() => {
                  void handle(proposal.id, "reject");
                }}
                type="button"
              >
                Tolak
              </button>
            </div>
          </li>
        ))}
      </ul>
    </article>
  );
}
