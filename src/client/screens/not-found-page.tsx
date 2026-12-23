import { Link } from "react-router";

export function NotFoundPage() {
  return (
    <section className="page page-enter">
      <header className="page-head">
        <div>
          <p className="eyebrow">404</p>
          <h1>Halaman tidak ditemukan</h1>
        </div>
      </header>
      <article className="card">
        <div className="placeholder">
          <p>Alamat ini tidak ada di Shinpoku.</p>
          <p>
            <Link to="/">Kembali ke Hari ini</Link>
          </p>
        </div>
      </article>
    </section>
  );
}
