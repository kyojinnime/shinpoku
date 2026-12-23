import type { UsageSummary } from "../../shared/usage";
import {
  BUDGET_LEVEL_LABELS,
  formatNumber,
  formatUsd,
  PURPOSE_LABELS,
} from "../lib/format";

interface UsageSummaryCardProps {
  summary: UsageSummary;
}

export function UsageSummaryCard({ summary }: UsageSummaryCardProps) {
  const { budget, totals, byPurpose, recent } = summary;
  const meterWidth = Math.min(100, Math.max(0, budget.percent));

  return (
    <article className="card stack">
      <p className="card-label">
        <span>PEMAKAIAN BULAN INI · {summary.monthKey}</span>
        <b>LEVEL: {BUDGET_LEVEL_LABELS[budget.level]}</b>
      </p>

      <div className="usage-budget">
        <div className="usage-budget-row">
          <strong>{formatUsd(budget.spentUsd)}</strong>
          <span>
            dari {formatUsd(budget.budgetCapUsd)} · {budget.percent}%
          </span>
        </div>
        <div
          aria-label={`${budget.percent}% budget terpakai`}
          className="usage-meter"
          role="img"
        >
          <span
            className={`usage-meter-fill usage-meter-${budget.level}`}
            style={{ width: `${meterWidth}%` }}
          />
        </div>
        {budget.level === "warning" ? (
          <p className="notice notice-warning" role="status">
            Budget sudah terpakai {budget.percent}%. Peringatan di 80% —
            panggilan AI diblokir saat mencapai 100%.
          </p>
        ) : null}
        {budget.level === "blocked" ? (
          <p className="notice notice-error" role="status">
            Budget bulan ini habis. Panggilan AI diblokir sampai budget
            dinaikkan atau bulan berikutnya.
          </p>
        ) : null}
      </div>

      <dl className="usage-totals">
        <div>
          <dt>Panggilan AI</dt>
          <dd>{formatNumber(totals.calls)}</dd>
        </div>
        <div>
          <dt>Token input</dt>
          <dd>{formatNumber(totals.tokensIn)}</dd>
        </div>
        <div>
          <dt>Token output</dt>
          <dd>{formatNumber(totals.tokensOut)}</dd>
        </div>
        <div>
          <dt>Estimasi biaya</dt>
          <dd>{formatUsd(totals.costUsd)}</dd>
        </div>
      </dl>

      {byPurpose.length > 0 ? (
        <ul className="usage-purpose-list">
          {byPurpose.map((item) => (
            <li key={item.purpose}>
              <span className="usage-purpose-name">
                {PURPOSE_LABELS[item.purpose]}
              </span>
              <span className="usage-purpose-meta">
                {formatNumber(item.calls)}× ·{" "}
                {formatNumber(item.tokensIn + item.tokensOut)} token ·{" "}
                {formatUsd(item.costUsd)}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="lede">Belum ada panggilan AI bulan ini.</p>
      )}

      {recent.length > 0 ? (
        <div className="usage-recent">
          <p className="usage-recent-title">TERBARU</p>
          <ul className="usage-recent-list">
            {recent.slice(0, 5).map((item) => (
              <li key={item.id}>
                <span>
                  {PURPOSE_LABELS[item.purpose]} · {item.model}
                  {item.estimated ? " (estimasi)" : ""}
                </span>
                <span className="usage-purpose-meta">
                  {formatNumber(item.tokensIn)} in /{" "}
                  {formatNumber(item.tokensOut)} out · {formatUsd(item.costUsd)}
                </span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </article>
  );
}
