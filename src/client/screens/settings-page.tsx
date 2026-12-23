import type { FormEvent } from "react";
import { useCallback, useEffect, useState } from "react";
import type {
  ProviderTestResult,
  PublicProvider,
  SettingsDto,
} from "../../shared/settings";
import type { UsageSummary } from "../../shared/usage";
import { ProviderForm } from "../components/provider-form";
import { ProviderList } from "../components/provider-list";
import { UsageSummaryCard } from "../components/usage-summary";
import { api, formatApiError, notifyUsageChanged } from "../lib/api";

const TIMEZONE_SUGGESTIONS = [
  "Asia/Jakarta",
  "Asia/Makassar",
  "Asia/Jayapura",
  "Asia/Singapore",
  "UTC",
];

function syncGeneralForm(
  settings: SettingsDto,
  setters: {
    setActiveId: (value: string) => void;
    setBudget: (value: string) => void;
    setTimezone: (value: string) => void;
  }
) {
  setters.setBudget(String(settings.budgetCapUsd));
  setters.setTimezone(settings.timezone);
  setters.setActiveId(settings.activeProviderId ?? "");
}

export function SettingsPage() {
  const [settings, setSettings] = useState<SettingsDto | null>(null);
  const [providers, setProviders] = useState<PublicProvider[]>([]);
  const [usage, setUsage] = useState<UsageSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [editing, setEditing] = useState<"new" | string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [testingId, setTestingId] = useState<string | null>(null);
  const [testResults, setTestResults] = useState<
    Record<string, ProviderTestResult | undefined>
  >({});

  const [activeId, setActiveId] = useState("");
  const [budget, setBudget] = useState("5");
  const [timezone, setTimezone] = useState("Asia/Jakarta");
  const [tavilyKey, setTavilyKey] = useState("");
  const [savingGeneral, setSavingGeneral] = useState(false);
  const [generalError, setGeneralError] = useState<string | null>(null);
  const [generalNotice, setGeneralNotice] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    setLoadError(null);
    try {
      const [nextSettings, nextProviders, nextUsage] = await Promise.all([
        api.getSettings(),
        api.listProviders(),
        api.getUsage(),
      ]);
      setSettings(nextSettings);
      setProviders(nextProviders);
      setUsage(nextUsage);
      syncGeneralForm(nextSettings, {
        setActiveId,
        setBudget,
        setTimezone,
      });
    } catch (error) {
      setLoadError(formatApiError(error));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  async function handleSaved(provider: PublicProvider, message: string) {
    setEditing(null);
    setNotice(message);
    setActionError(null);
    setConfirmDeleteId(null);
    setTestResults({});
    await loadAll();
    if (provider.isActive) {
      setActiveId(provider.id);
    }
  }

  async function handleTest(provider: PublicProvider) {
    setTestingId(provider.id);
    setActionError(null);
    try {
      const result = await api.testProvider(provider.id);
      setTestResults((previous) => ({ ...previous, [provider.id]: result }));
      if (result.ok) {
        setUsage(await api.getUsage());
        notifyUsageChanged();
      }
    } catch (error) {
      setActionError(formatApiError(error));
    } finally {
      setTestingId(null);
    }
  }

  async function handleActivate(provider: PublicProvider) {
    setBusyId(provider.id);
    setActionError(null);
    setNotice(null);
    try {
      await api.activateProvider(provider.id);
      await loadAll();
      setNotice(`Provider "${provider.name}" sekarang aktif.`);
    } catch (error) {
      setActionError(formatApiError(error));
    } finally {
      setBusyId(null);
    }
  }

  async function handleDelete(provider: PublicProvider) {
    setBusyId(provider.id);
    setActionError(null);
    setNotice(null);
    try {
      await api.deleteProvider(provider.id);
      setConfirmDeleteId(null);
      await loadAll();
      setNotice(`Provider "${provider.name}" dihapus.`);
    } catch (error) {
      setActionError(formatApiError(error));
    } finally {
      setBusyId(null);
    }
  }

  async function handleSaveGeneral(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setGeneralError(null);
    setGeneralNotice(null);
    const budgetValue = Number.parseFloat(budget);
    if (!Number.isFinite(budgetValue) || budgetValue < 0) {
      setGeneralError("Budget cap harus angka ≥ 0.");
      return;
    }
    const timezoneValue = timezone.trim();
    if (!timezoneValue) {
      setGeneralError("Zona waktu wajib diisi.");
      return;
    }
    setSavingGeneral(true);
    try {
      const updated = await api.updateSettings({
        activeProviderId: activeId === "" ? null : activeId,
        budgetCapUsd: budgetValue,
        timezone: timezoneValue,
        ...(tavilyKey.trim() ? { tavilyKey: tavilyKey.trim() } : {}),
      });
      setSettings(updated);
      setTavilyKey("");
      syncGeneralForm(updated, { setActiveId, setBudget, setTimezone });
      setUsage(await api.getUsage());
      notifyUsageChanged();
      setGeneralNotice("Pengaturan disimpan.");
    } catch (error) {
      setGeneralError(formatApiError(error));
    } finally {
      setSavingGeneral(false);
    }
  }

  if (loading) {
    return (
      <section className="page page-enter">
        <header className="page-head">
          <div>
            <p className="eyebrow">Personal</p>
            <h1>Pengaturan</h1>
          </div>
        </header>
        <article className="card">
          <p className="lede">Memuat pengaturan…</p>
        </article>
      </section>
    );
  }

  if (loadError || !settings) {
    return (
      <section className="page page-enter">
        <header className="page-head">
          <div>
            <p className="eyebrow">Personal</p>
            <h1>Pengaturan</h1>
          </div>
        </header>
        <article className="card">
          <p className="notice notice-error" role="alert">
            {loadError ?? "Pengaturan tidak tersedia."}
          </p>
          <div className="form-actions">
            <button
              className="btn"
              onClick={() => {
                setLoading(true);
                void loadAll();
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

  const activeProvider = providers.find((item) => item.isActive) ?? null;
  const editingProvider =
    editing && editing !== "new"
      ? (providers.find((item) => item.id === editing) ?? null)
      : null;

  return (
    <section className="page page-enter">
      <header className="page-head">
        <div>
          <p className="eyebrow">Personal</p>
          <h1>Pengaturan</h1>
        </div>
      </header>
      <p className="lede">
        Provider AI, budget bulanan, dan zona waktu. API key dienkripsi
        (AES-GCM) di D1 dan tidak pernah dikirim balik ke browser.
      </p>

      {notice ? (
        <p className="notice notice-ok" role="status">
          {notice}
        </p>
      ) : null}

      <article className="card stack">
        <p className="card-label">
          <span>PROVIDER AI</span>
          <b>
            {providers.length} terdaftar ·{" "}
            {activeProvider
              ? `aktif: ${activeProvider.name}`
              : "belum ada aktif"}
          </b>
        </p>

        {actionError ? (
          <p className="notice notice-error" role="alert">
            {actionError}
          </p>
        ) : null}

        {editing === null ? (
          <div className="form-actions">
            <button
              className="btn btn-ghost"
              onClick={() => {
                setEditing("new");
                setNotice(null);
              }}
              type="button"
            >
              + Tambah provider
            </button>
          </div>
        ) : (
          <ProviderForm
            editing={editingProvider}
            key={editing}
            onCancel={() => {
              setEditing(null);
            }}
            onSaved={handleSaved}
          />
        )}

        <ProviderList
          busyId={busyId}
          confirmDeleteId={confirmDeleteId}
          onActivate={handleActivate}
          onCancelDelete={() => setConfirmDeleteId(null)}
          onConfirmDelete={handleDelete}
          onEdit={(provider) => {
            setEditing(provider.id);
            setNotice(null);
          }}
          onRequestDelete={(provider) => setConfirmDeleteId(provider.id)}
          onTest={handleTest}
          providers={providers}
          testingId={testingId}
          testResults={testResults}
        />
      </article>

      <article className="card">
        <form className="stack" onSubmit={handleSaveGeneral}>
          <p className="card-label">
            <span>BUDGET &amp; UMUM</span>
            <b>BERLAKU UNTUK SEMUA PROVIDER</b>
          </p>

          <div className="form-grid">
            <label
              className="field field-wide"
              htmlFor="settings-active-provider"
            >
              <span>Provider aktif</span>
              <select
                className="input"
                id="settings-active-provider"
                onChange={(event) => setActiveId(event.target.value)}
                value={activeId}
              >
                <option value="">— belum ada —</option>
                {providers.map((provider) => (
                  <option key={provider.id} value={provider.id}>
                    {provider.name} ({provider.model})
                  </option>
                ))}
              </select>
            </label>

            <label className="field" htmlFor="settings-budget">
              <span>Budget cap bulanan (USD)</span>
              <input
                className="input"
                id="settings-budget"
                min="0"
                onChange={(event) => setBudget(event.target.value)}
                step="any"
                type="number"
                value={budget}
              />
              <small>Peringatan di 80%, panggilan AI diblokir di 100%.</small>
            </label>

            <label className="field" htmlFor="settings-timezone">
              <span>Zona waktu</span>
              <input
                className="input"
                id="settings-timezone"
                list="settings-timezone-list"
                onChange={(event) => setTimezone(event.target.value)}
                value={timezone}
              />
              <datalist id="settings-timezone-list">
                {TIMEZONE_SUGGESTIONS.map((zone) => (
                  <option key={zone} value={zone} />
                ))}
              </datalist>
            </label>

            <label className="field field-wide" htmlFor="settings-tavily">
              <span>Tavily API key (opsional)</span>
              <input
                autoComplete="off"
                className="input"
                id="settings-tavily"
                onChange={(event) => setTavilyKey(event.target.value)}
                placeholder={
                  settings.tavilyKeySet
                    ? `Tersimpan (${settings.tavilyKeyMasked}) — kosongkan untuk mempertahankan`
                    : "Belum ada — aplikasi tetap jalan tanpa riset web"
                }
                type="password"
                value={tavilyKey}
              />
              <small>
                Tanpa Tavily, AI memakai pengetahuannya sendiri dan tidak
                mengklaim materi terbaru.
              </small>
            </label>
          </div>

          {generalError ? (
            <p className="notice notice-error" role="alert">
              {generalError}
            </p>
          ) : null}
          {generalNotice ? (
            <p className="notice notice-ok" role="status">
              {generalNotice}
            </p>
          ) : null}

          <div className="form-actions">
            <button className="btn" disabled={savingGeneral} type="submit">
              {savingGeneral ? "Menyimpan…" : "Simpan pengaturan"}
            </button>
          </div>
        </form>
      </article>

      {usage ? <UsageSummaryCard summary={usage} /> : null}

      <article className="card stack">
        <p className="card-label">
          <span>DATA PRIBADI</span>
          <b>TANPA SECRET</b>
        </p>
        <p className="lede">
          Unduh semua data belajar dan chat dalam JSON. API key terenkripsi,
          token integrasi, dan secret aplikasi tidak pernah disertakan.
        </p>
        <div className="form-actions">
          <a className="btn btn-ghost" download href="/api/export">
            Export data (JSON)
          </a>
        </div>
      </article>
    </section>
  );
}
