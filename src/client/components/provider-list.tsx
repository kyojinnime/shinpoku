import type { ProviderTestResult, PublicProvider } from "../../shared/settings";
import { formatUsd } from "../lib/format";

interface ProviderListProps {
  busyId: string | null;
  confirmDeleteId: string | null;
  onActivate: (provider: PublicProvider) => void;
  onCancelDelete: () => void;
  onConfirmDelete: (provider: PublicProvider) => void;
  onEdit: (provider: PublicProvider) => void;
  onRequestDelete: (provider: PublicProvider) => void;
  onTest: (provider: PublicProvider) => void;
  providers: PublicProvider[];
  testingId: string | null;
  testResults: Record<string, ProviderTestResult | undefined>;
}

const PROTOCOL_LABELS: Record<string, string> = {
  openai: "OpenAI-compatible",
  anthropic: "Anthropic Messages",
};

function TestResultNote({ result }: { result: ProviderTestResult }) {
  if (result.ok) {
    return (
      <p className="provider-test provider-test-ok" role="status">
        Koneksi OK · {result.latencyMs} ms · {result.usage.tokensIn} in /{" "}
        {result.usage.tokensOut} out
        {result.usage.estimated ? " (estimasi)" : ""} · biaya{" "}
        {formatUsd(result.costMicros / 1_000_000)}
        {result.reply ? ` · balasan: "${result.reply}"` : ""}
      </p>
    );
  }
  return (
    <p className="provider-test provider-test-error" role="alert">
      Gagal ({result.error.code}
      {result.error.status ? ` ${result.error.status}` : ""}):{" "}
      {result.error.message} · {result.latencyMs} ms
    </p>
  );
}

interface ProviderActionsProps {
  confirming: boolean;
  isBusy: boolean;
  isTesting: boolean;
  onActivate: () => void;
  onCancelDelete: () => void;
  onConfirmDelete: () => void;
  onEdit: () => void;
  onRequestDelete: () => void;
  onTest: () => void;
  provider: PublicProvider;
}

function ProviderActions({
  provider,
  confirming,
  isBusy,
  isTesting,
  onActivate,
  onEdit,
  onRequestDelete,
  onConfirmDelete,
  onCancelDelete,
  onTest,
}: ProviderActionsProps) {
  if (confirming) {
    return (
      <>
        <span className="provider-confirm">Hapus provider ini?</span>
        <button
          className="btn btn-danger btn-small"
          disabled={isBusy}
          onClick={onConfirmDelete}
          type="button"
        >
          {isBusy ? "Menghapus…" : "Ya, hapus"}
        </button>
        <button
          className="btn btn-ghost btn-small"
          disabled={isBusy}
          onClick={onCancelDelete}
          type="button"
        >
          Batal
        </button>
      </>
    );
  }
  const locked = isBusy || isTesting;
  return (
    <>
      {provider.isActive ? null : (
        <button
          className="btn btn-ghost btn-small"
          disabled={locked}
          onClick={onActivate}
          type="button"
        >
          {isBusy ? "Mengaktifkan…" : "Aktifkan"}
        </button>
      )}
      <button
        className="btn btn-ghost btn-small"
        disabled={locked}
        onClick={onTest}
        type="button"
      >
        {isTesting ? "Menguji…" : "Tes koneksi"}
      </button>
      <button
        className="btn btn-ghost btn-small"
        disabled={locked}
        onClick={onEdit}
        type="button"
      >
        Edit
      </button>
      <button
        className="btn btn-ghost btn-small"
        disabled={locked}
        onClick={onRequestDelete}
        type="button"
      >
        Hapus
      </button>
    </>
  );
}

interface ProviderItemProps {
  busyId: string | null;
  confirmDeleteId: string | null;
  onActivate: (provider: PublicProvider) => void;
  onCancelDelete: () => void;
  onConfirmDelete: (provider: PublicProvider) => void;
  onEdit: (provider: PublicProvider) => void;
  onRequestDelete: (provider: PublicProvider) => void;
  onTest: (provider: PublicProvider) => void;
  provider: PublicProvider;
  testingId: string | null;
  testResult: ProviderTestResult | undefined;
}

function ProviderItem({
  provider,
  busyId,
  testingId,
  confirmDeleteId,
  onActivate,
  onEdit,
  onRequestDelete,
  onConfirmDelete,
  onCancelDelete,
  onTest,
  testResult,
}: ProviderItemProps) {
  return (
    <li className="provider-item">
      <div className="provider-head">
        <div className="provider-title">
          <strong>{provider.name}</strong>
          {provider.isActive ? (
            <span className="badge badge-accent">Aktif</span>
          ) : null}
          {provider.enabled ? null : <span className="badge">Nonaktif</span>}
        </div>
        <span className="badge">{PROTOCOL_LABELS[provider.protocol]}</span>
      </div>

      <dl className="provider-meta">
        <div>
          <dt>Model</dt>
          <dd>{provider.model}</dd>
        </div>
        <div>
          <dt>Base URL</dt>
          <dd className="mono-break">{provider.baseUrl}</dd>
        </div>
        <div>
          <dt>API key</dt>
          <dd>{provider.keySet ? provider.keyMasked : "belum diisi"}</dd>
        </div>
        <div>
          <dt>Harga / 1J token</dt>
          <dd>
            in {"$"}
            {provider.priceIn} · out {"$"}
            {provider.priceOut}
          </dd>
        </div>
        <div>
          <dt>Prioritas</dt>
          <dd>{provider.priority}</dd>
        </div>
      </dl>

      <div className="provider-actions">
        <ProviderActions
          confirming={confirmDeleteId === provider.id}
          isBusy={busyId === provider.id}
          isTesting={testingId === provider.id}
          onActivate={() => onActivate(provider)}
          onCancelDelete={onCancelDelete}
          onConfirmDelete={() => onConfirmDelete(provider)}
          onEdit={() => onEdit(provider)}
          onRequestDelete={() => onRequestDelete(provider)}
          onTest={() => onTest(provider)}
          provider={provider}
        />
      </div>

      {testResult ? <TestResultNote result={testResult} /> : null}
    </li>
  );
}

export function ProviderList({
  providers,
  busyId,
  confirmDeleteId,
  onActivate,
  onEdit,
  onRequestDelete,
  onConfirmDelete,
  onCancelDelete,
  onTest,
  testResults,
  testingId,
}: ProviderListProps) {
  if (providers.length === 0) {
    return (
      <p className="lede">
        Belum ada provider AI. Tambahkan satu supaya roadmap, sesi, dan chat
        bisa memanggil model.
      </p>
    );
  }

  return (
    <ul className="provider-list">
      {providers.map((provider) => (
        <ProviderItem
          busyId={busyId}
          confirmDeleteId={confirmDeleteId}
          key={provider.id}
          onActivate={onActivate}
          onCancelDelete={onCancelDelete}
          onConfirmDelete={onConfirmDelete}
          onEdit={onEdit}
          onRequestDelete={onRequestDelete}
          onTest={onTest}
          provider={provider}
          testingId={testingId}
          testResult={testResults[provider.id]}
        />
      ))}
    </ul>
  );
}
