import type { FormEvent } from "react";
import { useState } from "react";
import type {
  ProviderInput,
  ProviderProtocol,
  PublicProvider,
} from "../../shared/settings";
import { PROVIDER_PRESETS } from "../../shared/settings";
import { api, formatApiError } from "../lib/api";

interface ProviderFormProps {
  editing: PublicProvider | null;
  onCancel: () => void;
  onSaved: (provider: PublicProvider, message: string) => void;
}

interface FormState {
  apiKey: string;
  baseUrl: string;
  enabled: boolean;
  model: string;
  name: string;
  presetId: string;
  priceIn: string;
  priceOut: string;
  priority: string;
  protocol: ProviderProtocol;
}

function initialState(editing: PublicProvider | null): FormState {
  if (editing) {
    return {
      presetId: "custom",
      name: editing.name,
      protocol: editing.protocol,
      baseUrl: editing.baseUrl,
      model: editing.model,
      apiKey: "",
      priceIn: String(editing.priceIn),
      priceOut: String(editing.priceOut),
      priority: String(editing.priority),
      enabled: editing.enabled,
    };
  }
  const [preset] = PROVIDER_PRESETS;
  return {
    presetId: preset.id,
    name: preset.name,
    protocol: preset.protocol,
    baseUrl: preset.baseUrl,
    model: "",
    apiKey: "",
    priceIn: "0",
    priceOut: "0",
    priority: "0",
    enabled: true,
  };
}

function parsePrice(value: string, label: string): number {
  const parsed = Number.parseFloat(value);
  if (!Number.isFinite(parsed) || parsed < 0) {
    throw new Error(`${label} harus angka ≥ 0.`);
  }
  return parsed;
}

function parsePriority(value: string): number {
  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed) || parsed < -1000 || parsed > 1000) {
    throw new Error("Prioritas harus bilangan bulat antara -1000 dan 1000.");
  }
  return parsed;
}

function buildInput(state: FormState): ProviderInput {
  const input: ProviderInput = {
    name: state.name.trim(),
    protocol: state.protocol,
    baseUrl: state.baseUrl.trim(),
    model: state.model.trim(),
    priceIn: parsePrice(state.priceIn, "Harga input"),
    priceOut: parsePrice(state.priceOut, "Harga output"),
    priority: parsePriority(state.priority),
    enabled: state.enabled,
  };
  const apiKey = state.apiKey.trim();
  if (apiKey) {
    input.apiKey = apiKey;
  }
  return input;
}

export function ProviderForm({
  editing,
  onCancel,
  onSaved,
}: ProviderFormProps) {
  const [form, setForm] = useState<FormState>(() => initialState(editing));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const idPrefix = editing ? "edit-provider" : "new-provider";

  function update<K extends keyof FormState>(key: K, value: FormState[K]) {
    setForm((previous) => ({ ...previous, [key]: value }));
  }

  function applyPreset(presetId: string) {
    if (presetId === "custom") {
      update("presetId", "custom");
      return;
    }
    const preset = PROVIDER_PRESETS.find((item) => item.id === presetId);
    if (!preset) {
      return;
    }
    setForm((previous) => ({
      ...previous,
      presetId: preset.id,
      name: preset.name,
      protocol: preset.protocol,
      baseUrl: preset.baseUrl,
    }));
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    let input: ProviderInput;
    try {
      input = buildInput(form);
    } catch (validationError) {
      setError(
        validationError instanceof Error
          ? validationError.message
          : "Input tidak valid."
      );
      return;
    }

    setSaving(true);
    try {
      if (editing) {
        const provider = await api.updateProvider(editing.id, input);
        onSaved(provider, `Provider "${provider.name}" diperbarui.`);
      } else {
        const provider = await api.createProvider(input);
        onSaved(provider, `Provider "${provider.name}" ditambahkan.`);
      }
    } catch (saveError) {
      setError(formatApiError(saveError));
    } finally {
      setSaving(false);
    }
  }

  return (
    <form className="card form-card" onSubmit={handleSubmit}>
      <p className="card-label">
        <span>{editing ? "EDIT PROVIDER" : "PROVIDER BARU"}</span>
        <b>{editing ? editing.name : "Tambah"}</b>
      </p>

      {!editing && (
        <label className="field">
          <span>Preset</span>
          <select
            className="input"
            onChange={(event) => applyPreset(event.target.value)}
            value={form.presetId}
          >
            {PROVIDER_PRESETS.map((preset) => (
              <option key={preset.id} value={preset.id}>
                {preset.label}
              </option>
            ))}
            <option value="custom">Custom</option>
          </select>
        </label>
      )}

      <div className="form-grid">
        <label className="field" htmlFor={`${idPrefix}-name`}>
          <span>Nama</span>
          <input
            className="input"
            id={`${idPrefix}-name`}
            maxLength={80}
            onChange={(event) => update("name", event.target.value)}
            required
            value={form.name}
          />
        </label>

        <label className="field" htmlFor={`${idPrefix}-protocol`}>
          <span>Protocol</span>
          <select
            className="input"
            id={`${idPrefix}-protocol`}
            onChange={(event) =>
              update("protocol", event.target.value as ProviderProtocol)
            }
            value={form.protocol}
          >
            <option value="openai">OpenAI-compatible</option>
            <option value="anthropic">Anthropic Messages</option>
          </select>
        </label>

        <label className="field field-wide" htmlFor={`${idPrefix}-base-url`}>
          <span>Base URL</span>
          <input
            className="input"
            id={`${idPrefix}-base-url`}
            inputMode="url"
            onChange={(event) => update("baseUrl", event.target.value)}
            placeholder="https://contoh.com/v1"
            required
            value={form.baseUrl}
          />
        </label>

        <label className="field field-wide" htmlFor={`${idPrefix}-model`}>
          <span>Model</span>
          <input
            className="input"
            id={`${idPrefix}-model`}
            maxLength={160}
            onChange={(event) => update("model", event.target.value)}
            placeholder="Nama model persis seperti di penyedia"
            required
            value={form.model}
          />
        </label>

        <label className="field field-wide" htmlFor={`${idPrefix}-api-key`}>
          <span>API key</span>
          <input
            autoComplete="off"
            className="input"
            id={`${idPrefix}-api-key`}
            onChange={(event) => update("apiKey", event.target.value)}
            placeholder={
              editing?.keySet
                ? `Tersimpan (${editing.keyMasked}) — kosongkan untuk mempertahankan`
                : "Tempel API key di sini"
            }
            type="password"
            value={form.apiKey}
          />
        </label>

        <label className="field" htmlFor={`${idPrefix}-price-in`}>
          <span>Harga input (USD / 1J token)</span>
          <input
            className="input"
            id={`${idPrefix}-price-in`}
            min="0"
            onChange={(event) => update("priceIn", event.target.value)}
            step="any"
            type="number"
            value={form.priceIn}
          />
        </label>

        <label className="field" htmlFor={`${idPrefix}-price-out`}>
          <span>Harga output (USD / 1J token)</span>
          <input
            className="input"
            id={`${idPrefix}-price-out`}
            min="0"
            onChange={(event) => update("priceOut", event.target.value)}
            step="any"
            type="number"
            value={form.priceOut}
          />
        </label>

        <label className="field" htmlFor={`${idPrefix}-priority`}>
          <span>Prioritas fallback</span>
          <input
            className="input"
            id={`${idPrefix}-priority`}
            max="1000"
            min="-1000"
            onChange={(event) => update("priority", event.target.value)}
            step="1"
            type="number"
            value={form.priority}
          />
        </label>

        <label className="checkbox-field" htmlFor={`${idPrefix}-enabled`}>
          <input
            checked={form.enabled}
            id={`${idPrefix}-enabled`}
            onChange={(event) => update("enabled", event.target.checked)}
            type="checkbox"
          />
          <span>Aktif (boleh dipakai untuk panggilan AI)</span>
        </label>
      </div>

      {error ? (
        <p className="notice notice-error" role="alert">
          {error}
        </p>
      ) : null}

      <div className="form-actions">
        <button className="btn" disabled={saving} type="submit">
          {saving ? "Menyimpan…" : "Simpan provider"}
        </button>
        <button
          className="btn btn-ghost"
          disabled={saving}
          onClick={onCancel}
          type="button"
        >
          Batal
        </button>
      </div>
    </form>
  );
}
