import type { PublicProvider } from "../../shared/settings";

interface ProviderListProps {
  busyId: string | null;
  confirmDeleteId: string | null;
  onActivate: (provider: PublicProvider) => void;
  onCancelDelete: () => void;
  onConfirmDelete: (provider: PublicProvider) => void;
  onEdit: (provider: PublicProvider) => void;
  onRequestDelete: (provider: PublicProvider) => void;
  providers: PublicProvider[];
}

const PROTOCOL_LABELS: Record<string, string> = {
  openai: "OpenAI-compatible",
  anthropic: "Anthropic Messages",
};

export function ProviderList({
  providers,
  busyId,
  confirmDeleteId,
  onActivate,
  onEdit,
  onRequestDelete,
  onConfirmDelete,
  onCancelDelete,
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
      {providers.map((provider) => {
        const isBusy = busyId === provider.id;
        const confirming = confirmDeleteId === provider.id;
        return (
          <li className="provider-item" key={provider.id}>
            <div className="provider-head">
              <div className="provider-title">
                <strong>{provider.name}</strong>
                {provider.isActive ? (
                  <span className="badge badge-accent">Aktif</span>
                ) : null}
                {provider.enabled ? null : (
                  <span className="badge">Nonaktif</span>
                )}
              </div>
              <span className="badge">
                {PROTOCOL_LABELS[provider.protocol]}
              </span>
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
              {confirming ? (
                <>
                  <span className="provider-confirm">Hapus provider ini?</span>
                  <button
                    className="btn btn-danger btn-small"
                    disabled={isBusy}
                    onClick={() => onConfirmDelete(provider)}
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
              ) : (
                <>
                  {!provider.isActive && (
                    <button
                      className="btn btn-ghost btn-small"
                      disabled={isBusy}
                      onClick={() => onActivate(provider)}
                      type="button"
                    >
                      {isBusy ? "Mengaktifkan…" : "Aktifkan"}
                    </button>
                  )}
                  <button
                    className="btn btn-ghost btn-small"
                    disabled={isBusy}
                    onClick={() => onEdit(provider)}
                    type="button"
                  >
                    Edit
                  </button>
                  <button
                    className="btn btn-ghost btn-small"
                    disabled={isBusy}
                    onClick={() => onRequestDelete(provider)}
                    type="button"
                  >
                    Hapus
                  </button>
                </>
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
