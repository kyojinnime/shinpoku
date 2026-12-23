import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router";
import type { UsageSummary } from "../../shared/usage";
import { api, USAGE_CHANGED_EVENT } from "../lib/api";
import { formatUsd } from "../lib/format";

const BUDGET_CHIP_CLASS = {
  ok: "",
  warning: "budget-chip-warning",
  blocked: "budget-chip-blocked",
} as const;

export function BudgetChip() {
  const [summary, setSummary] = useState<UsageSummary | null>(null);

  const refresh = useCallback(async () => {
    try {
      setSummary(await api.getUsage());
    } catch {
      // Chip budget opsional; biarkan hilang bila API belum siap.
    }
  }, []);

  useEffect(() => {
    void refresh();
    const onChange = () => {
      void refresh();
    };
    window.addEventListener(USAGE_CHANGED_EVENT, onChange);
    return () => window.removeEventListener(USAGE_CHANGED_EVENT, onChange);
  }, [refresh]);

  if (!summary) {
    return null;
  }

  const { budget } = summary;
  const levelClass = BUDGET_CHIP_CLASS[budget.level];

  return (
    <Link
      aria-label={`Budget bulan ini ${formatUsd(budget.spentUsd)} dari ${formatUsd(budget.budgetCapUsd)} (${budget.percent}%). Buka Pengaturan.`}
      className={`budget-chip ${levelClass}`}
      to="/settings"
    >
      <span className="budget-chip-label">BUDGET</span>
      <span className="budget-chip-value">
        {formatUsd(budget.spentUsd)} / {formatUsd(budget.budgetCapUsd)}
      </span>
    </Link>
  );
}
