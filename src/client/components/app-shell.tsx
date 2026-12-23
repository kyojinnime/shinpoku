import { NavLink, Outlet } from "react-router";
import { BudgetChip } from "./budget-chip";
import { ThemeToggle } from "./theme-toggle";

const NAV_LINKS = [
  { end: true, label: "Hari ini", to: "/" },
  { end: false, label: "Roadmap", to: "/roadmap" },
  { end: false, label: "Chat", to: "/chat" },
  { end: false, label: "Pengaturan", to: "/settings" },
];

export function AppShell() {
  return (
    <div className="app">
      <header className="app-header">
        <NavLink aria-label="Shinpoku — Hari ini" className="brand" to="/">
          <span aria-hidden="true" className="brand-mark">
            進歩
          </span>
          <span className="brand-name">Shinpoku</span>
        </NavLink>
        <nav aria-label="Navigasi utama" className="nav">
          {NAV_LINKS.map((link) => (
            <NavLink
              className="nav-link"
              end={link.end}
              key={link.to}
              to={link.to}
            >
              {link.label}
            </NavLink>
          ))}
        </nav>
        <div className="header-actions">
          <BudgetChip />
          <ThemeToggle />
        </div>
      </header>
      <main className="app-main">
        <Outlet />
      </main>
    </div>
  );
}
