import { useState } from "react";
import type { AnswerResultDto } from "../../shared/session";
import { SourceList } from "./source-list";

interface FeedbackPanelProps {
  answer: string;
  continueLabel?: string;
  onAskTutor?: () => void;
  onContinue?: () => void;
  onRetry?: () => void;
  onSelfCheck: (passed: boolean) => Promise<void>;
  prompt: string;
  result: AnswerResultDto;
}

interface SelfCheckPanelProps {
  answer: string;
  onAskTutor?: () => void;
  onSelfCheck: (passed: boolean) => Promise<void>;
  prompt: string;
  result: AnswerResultDto;
}

function SelfCheckPanel({
  answer,
  onAskTutor,
  onSelfCheck,
  prompt,
  result,
}: SelfCheckPanelProps) {
  const [checking, setChecking] = useState<"pass" | "fail" | null>(null);
  const [checkError, setCheckError] = useState<string | null>(null);

  async function handleSelfCheck(passed: boolean) {
    setChecking(passed ? "pass" : "fail");
    setCheckError(null);
    try {
      await onSelfCheck(passed);
    } catch (error) {
      setCheckError(
        error instanceof Error
          ? error.message
          : "Gagal menyimpan hasil self-check."
      );
    } finally {
      setChecking(null);
    }
  }

  return (
    <div
      aria-live="polite"
      className="feedback-card feedback-pending"
      role="status"
    >
      <p className="feedback-title">AI belum bisa menilai jawaban ini</p>
      <p className="feedback-text">
        {result.reason ??
          "Gunakan rubrik di bawah untuk menilai jawabanmu sendiri."}
      </p>
      <p className="concept-label">Rubrik penilaian</p>
      <ul className="criteria-list">
        {(result.rubric ?? []).map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
      <p className="feedback-text">
        Apakah jawabanmu sudah memenuhi rubrik di atas?
      </p>
      {checkError ? (
        <p className="notice notice-error" role="alert">
          {checkError}
        </p>
      ) : null}
      <div className="form-actions">
        <button
          className="btn"
          disabled={checking !== null}
          onClick={() => {
            void handleSelfCheck(true);
          }}
          type="button"
        >
          {checking === "pass" ? "Menyimpan…" : "Sudah paham — lulus"}
        </button>
        <button
          className="btn btn-ghost"
          disabled={checking !== null}
          onClick={() => {
            void handleSelfCheck(false);
          }}
          type="button"
        >
          {checking === "fail" ? "Menyimpan…" : "Belum paham — ulang"}
        </button>
        {onAskTutor ? (
          <button className="btn btn-ghost" onClick={onAskTutor} type="button">
            Tanya tutor
          </button>
        ) : null}
      </div>
      <p className="source-meta">
        Soal: {prompt}
        {answer ? ` · Jawabanmu: ${answer}` : ""}
      </p>
      <SourceList sources={result.sources} />
    </div>
  );
}

function FeedbackDetailBlocks({ result }: { result: AnswerResultDto }) {
  const detail = result.feedbackDetail;
  if (!detail) {
    return (
      <>
        {result.feedback ? (
          <p className="feedback-text">{result.feedback}</p>
        ) : null}
        {result.referenceAnswer ? (
          <p className="ref-answer">
            <span className="concept-label">Jawaban acuan:</span>{" "}
            {result.referenceAnswer}
          </p>
        ) : null}
      </>
    );
  }
  return (
    <div className="feedback-detail-grid">
      <div className="feedback-block">
        <p className="concept-label">Yang sudah benar</p>
        <p className="feedback-text">{detail.whatRight}</p>
      </div>
      <div className="feedback-block">
        <p className="concept-label">Yang perlu diperbaiki</p>
        <p className="feedback-text">{detail.whatWrong}</p>
      </div>
      <div className="feedback-block feedback-block-wide">
        <p className="concept-label">Koreksi &amp; penjelasan</p>
        <p className="feedback-text">{detail.explanation}</p>
      </div>
      <div className="feedback-block feedback-block-wide">
        <p className="concept-label">Jawaban acuan</p>
        <p className="ref-answer">{detail.referenceAnswer}</p>
      </div>
      <div className="feedback-block feedback-block-wide">
        <p className="concept-label">Langkah lanjut</p>
        <p className="feedback-text">{detail.nextStep}</p>
      </div>
    </div>
  );
}

function FeedbackMeta({ result }: { result: AnswerResultDto }) {
  const passed = result.passed === true;
  if (result.schedule) {
    return (
      <p className="feedback-meta">
        {result.kind === "application" && passed
          ? "Konsep dikuasai. Review pertama dijadwalkan"
          : "Review berikutnya"}{" "}
        {result.schedule.intervalDays} hari lagi ({result.schedule.dueAt})
      </p>
    );
  }
  if (result.kind === "teach_back" && passed) {
    return (
      <p className="feedback-meta">
        Teach-back lulus. Selesaikan tugas aplikasi untuk mengunci mastery.
      </p>
    );
  }
  if (!passed && result.retryAllowed && result.kind === "teach_back") {
    return (
      <p className="feedback-meta">
        Masih ada satu kesempatan lagi di sesi ini. Gunakan sudut penjelasan
        yang berbeda.
      </p>
    );
  }
  if (!passed && result.retryAllowed && result.kind === "application") {
    return (
      <p className="feedback-meta">
        Perbaiki jawabanmu lalu coba tugas yang sama sekali lagi.
      </p>
    );
  }
  if (!passed && result.retryAllowed === false && result.sessionCompleted) {
    return (
      <p className="feedback-meta">
        Sesi selesai. Konsep tetap learning dan akan dilanjutkan pada sesi
        berikutnya.
      </p>
    );
  }
  return null;
}

function FeedbackActions({
  continueLabel,
  onAskTutor,
  onContinue,
  onRetry,
  result,
}: {
  continueLabel: string;
  onAskTutor?: () => void;
  onContinue?: () => void;
  onRetry?: () => void;
  result: AnswerResultDto;
}) {
  return (
    <div className="form-actions">
      {result.retryAllowed && onRetry ? (
        <button className="btn" onClick={onRetry} type="button">
          Coba lagi
        </button>
      ) : null}
      {onContinue && !result.retryAllowed ? (
        <button className="btn" onClick={onContinue} type="button">
          {continueLabel}
        </button>
      ) : null}
      {onAskTutor ? (
        <button className="btn btn-ghost" onClick={onAskTutor} type="button">
          Tanya tutor
        </button>
      ) : null}
    </div>
  );
}

export function FeedbackPanel({
  answer,
  continueLabel = "Lanjut",
  onAskTutor,
  onContinue,
  onRetry,
  onSelfCheck,
  prompt,
  result,
}: FeedbackPanelProps) {
  if (result.status === "needs_self_check") {
    return (
      <SelfCheckPanel
        answer={answer}
        onAskTutor={onAskTutor}
        onSelfCheck={onSelfCheck}
        prompt={prompt}
        result={result}
      />
    );
  }

  const passed = result.passed === true;
  return (
    <div
      aria-live="polite"
      className={`feedback-card ${passed ? "feedback-pass" : "feedback-fail"}`}
      role="status"
    >
      <div className="feedback-head">
        <strong>
          {result.score === null
            ? "Hasil self-check"
            : `Skor ${result.score} / 4`}
        </strong>
        <span className={`score-badge ${passed ? "score-pass" : "score-fail"}`}>
          {passed ? "Lulus" : "Belum lulus"}
        </span>
      </div>
      <FeedbackDetailBlocks result={result} />
      <FeedbackMeta result={result} />
      <FeedbackActions
        continueLabel={continueLabel}
        onAskTutor={onAskTutor}
        onContinue={onContinue}
        onRetry={onRetry}
        result={result}
      />
      <SourceList sources={result.sources} />
    </div>
  );
}
