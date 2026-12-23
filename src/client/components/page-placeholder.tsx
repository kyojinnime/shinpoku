import type { ReactNode } from "react";

interface PagePlaceholderProps {
  children?: ReactNode;
  description: string;
  eyebrow: string;
  title: string;
}

export function PagePlaceholder({
  description,
  eyebrow,
  title,
  children,
}: PagePlaceholderProps) {
  return (
    <section className="page page-enter">
      <header className="page-head">
        <div>
          <p className="eyebrow">{eyebrow}</p>
          <h1>{title}</h1>
        </div>
      </header>
      <article className="card">
        <div className="placeholder">
          <h2>{title} segera hadir</h2>
          <p>{description}</p>
          {children}
        </div>
      </article>
    </section>
  );
}
