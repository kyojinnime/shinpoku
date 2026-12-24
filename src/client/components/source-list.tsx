import type { ConceptSourceDto } from "../../shared/roadmap";

const MAX_QUOTE_CHARS = 220;
const LEADING_WWW = /^www\./iu;

function domainOf(rawUrl: string): string {
  try {
    return new URL(rawUrl).hostname.replace(LEADING_WWW, "");
  } catch {
    return "";
  }
}

function shortQuote(raw: string): string {
  const quote = raw.trim();
  if (quote.length <= MAX_QUOTE_CHARS) {
    return quote;
  }
  return `${quote.slice(0, MAX_QUOTE_CHARS).trimEnd()}…`;
}

interface SourceListProps {
  className?: string;
  sources: ConceptSourceDto[];
}

export function SourceList({ className, sources }: SourceListProps) {
  const sectionClass = className
    ? `source-section ${className}`
    : "source-section";
  return (
    <section aria-label="Sumber" className={sectionClass}>
      <p className="concept-label">Sumber</p>
      {sources.length === 0 ? (
        <p className="source-meta source-empty">Sumber tidak tersedia</p>
      ) : (
        <ul className="source-list">
          {sources.map((source) => {
            const domain = domainOf(source.url);
            const isVideo = source.kind === "video";
            const meta = isVideo
              ? [domain || "youtube.com", source.publisher]
                  .filter(Boolean)
                  .join(" · ")
              : domain || source.publisher;
            const quote = shortQuote(source.quote);
            return (
              <li className="source-item" key={source.url}>
                <div className="source-head">
                  <span
                    className={`source-kind ${isVideo ? "source-kind-video" : "source-kind-article"}`}
                  >
                    {isVideo ? "Video" : "Artikel"}
                  </span>
                  <a
                    className="source-link"
                    href={source.url}
                    rel="noopener noreferrer"
                    target="_blank"
                  >
                    {source.title || domain || source.url}
                  </a>
                </div>
                {meta ? <span className="source-meta">{meta}</span> : null}
                {quote ? <span className="source-quote">“{quote}”</span> : null}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
