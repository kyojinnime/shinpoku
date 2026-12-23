import type { FormEvent, ReactNode } from "react";
import { useState } from "react";
import type {
  AnswerResultDto,
  TodayConceptDto,
  TodayRecallItemDto,
  TodaySessionDto,
} from "../../shared/session";
import { api, formatApiError } from "../lib/api";

interface SessionFlowProps {
  onExit: () => void;
  onFinished: () => void;
  session: TodaySessionDto;
}

type Step = "recall" | "concept" | "teach_back";

interface ResultViewProps {
  continueLabel: string;
  onContinue: () => void;
  onUpdate: (result: AnswerResultDto) => void;
  result: AnswerResultDto;
}

function ResultView({
  result: answerResult,
  onUpdate,
  onContinue,
  continueLabel,
}: ResultViewProps) {
  const [checking, setChecking] = useState<"pass" | "fail" | null>(null);
  const [checkError, setCheckError] = useState<string | null>(null);

  async function handleSelfCheck(passed: boolean) {
    setChecking(passed ? "pass" : "fail");
    setCheckError(null);
    try {
      const updated = await api.submitSelfCheck({
        answerId: answerResult.answerId,
        passed,
      });
      onUpdate(updated);
    } catch (error) {
      setCheckError(formatApiError(error));
    } finally {
      setChecking(null);
    }
  }

  if (answerResult.status === "needs_self_check") {
    return (
      <div
        aria-live="polite"
        className="feedback-card feedback-pending"
        role="status"
      >
        <p className="feedback-title">AI belum bisa menilai jawaban ini</p>
        <p className="feedback-text">
          {answerResult.reason ??
            "Gunakan rubrik di bawah untuk menilai jawabanmu sendiri."}
        </p>
        <p className="concept-label">Rubrik penilaian</p>
        <ul className="criteria-list">
          {(answerResult.rubric ?? []).map((item) => (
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
        </div>
      </div>
    );
  }

  const isPassed = answerResult.passed === true;
  return (
    <div
      aria-live="polite"
      className={`feedback-card ${isPassed ? "feedback-pass" : "feedback-fail"}`}
      role="status"
    >
      <div className="feedback-head">
        <strong>
          {answerResult.score === null
            ? "Hasil self-check"
            : `Skor ${answerResult.score} / 4`}
        </strong>
        <span
          className={`score-badge ${isPassed ? "score-pass" : "score-fail"}`}
        >
          {isPassed ? "Lulus" : "Belum lulus"}
        </span>
      </div>
      {answerResult.feedback ? (
        <p className="feedback-text">{answerResult.feedback}</p>
      ) : null}
      {answerResult.referenceAnswer ? (
        <p className="ref-answer">
          <span className="concept-label">Jawaban acuan:</span>{" "}
          {answerResult.referenceAnswer}
        </p>
      ) : null}
      {answerResult.schedule ? (
        <p className="feedback-meta">
          {answerResult.kind === "teach_back"
            ? "Review pertama dijadwalkan"
            : "Review berikutnya"}
          : {answerResult.schedule.intervalDays} hari lagi (
          {answerResult.schedule.dueAt})
        </p>
      ) : null}
      {answerResult.kind === "teach_back" && !isPassed ? (
        <p className="feedback-meta">
          Konsep belum dikuasai — akan diulang di sesi berikutnya.
        </p>
      ) : null}
      <div className="form-actions">
        <button className="btn" onClick={onContinue} type="button">
          {continueLabel}
        </button>
      </div>
    </div>
  );
}

interface RecallCardProps {
  answer: string;
  error: string | null;
  index: number;
  item: TodayRecallItemDto;
  onAnswerChange: (value: string) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  submitting: boolean;
  total: number;
}

function RecallCard({
  item,
  index,
  total,
  answer,
  onAnswerChange,
  onSubmit,
  submitting,
  error,
}: RecallCardProps) {
  return (
    <article className="card stack">
      <p className="card-label">
        <span>RECALL</span>
        <b>
          {index + 1} / {total}
        </b>
      </p>
      <p className="flow-question">{item.prompt}</p>
      <form className="stack" onSubmit={onSubmit}>
        <label className="field" htmlFor="recall-answer">
          <span>Jawabanmu (tanpa melihat materi)</span>
          <textarea
            className="input"
            disabled={submitting}
            id="recall-answer"
            onChange={(event) => onAnswerChange(event.target.value)}
            placeholder="Tulis dengan kata-katamu sendiri…"
            rows={5}
            value={answer}
          />
        </label>
        {error ? (
          <p className="notice notice-error" role="alert">
            {error}
          </p>
        ) : null}
        <div className="form-actions">
          <button className="btn" disabled={submitting} type="submit">
            {submitting ? "Menilai…" : "Kirim jawaban"}
          </button>
        </div>
      </form>
    </article>
  );
}

function ConceptCard({
  concept,
  onContinue,
}: {
  concept: TodayConceptDto;
  onContinue: () => void;
}) {
  return (
    <article className="card stack">
      <p className="card-label">
        <span>KONSEP BARU</span>
        <b>BACA &amp; PAHAMI</b>
      </p>
      <h2 className="flow-concept-title">{concept.title}</h2>
      <p className="flow-question">{concept.why}</p>
      <div>
        <p className="concept-label">Kriteria mastery</p>
        <ul className="criteria-list">
          {concept.masteryCriteria.map((criterion) => (
            <li key={criterion}>{criterion}</li>
          ))}
        </ul>
      </div>
      {concept.sources.length > 0 ? (
        <div>
          <p className="concept-label">Sumber</p>
          <ul className="source-list">
            {concept.sources.map((source) => (
              <li className="source-item" key={source.url}>
                <a
                  className="source-link"
                  href={source.url}
                  rel="noopener noreferrer"
                  target="_blank"
                >
                  {source.title}
                </a>
                <span className="source-meta">{source.publisher}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      <div className="form-actions">
        <button className="btn" onClick={onContinue} type="button">
          Lanjut ke teach-back
        </button>
      </div>
    </article>
  );
}

interface TeachBackCardProps {
  answer: string;
  error: string | null;
  onAnswerChange: (value: string) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  prompt: string;
  submitting: boolean;
}

function TeachBackCard({
  prompt,
  answer,
  onAnswerChange,
  onSubmit,
  submitting,
  error,
}: TeachBackCardProps) {
  return (
    <article className="card stack">
      <p className="card-label">
        <span>TEACH-BACK</span>
        <b>TANPA MELIHAT MATERI</b>
      </p>
      <p className="flow-question">{prompt}</p>
      <form className="stack" onSubmit={onSubmit}>
        <label className="field" htmlFor="teachback-answer">
          <span>Penjelasanmu</span>
          <textarea
            className="input"
            disabled={submitting}
            id="teachback-answer"
            onChange={(event) => onAnswerChange(event.target.value)}
            placeholder="Jelaskan dengan kata-katamu sendiri dan beri contoh…"
            rows={7}
            value={answer}
          />
        </label>
        {error ? (
          <p className="notice notice-error" role="alert">
            {error}
          </p>
        ) : null}
        <div className="form-actions">
          <button className="btn" disabled={submitting} type="submit">
            {submitting ? "Menilai…" : "Kirim teach-back"}
          </button>
        </div>
      </form>
    </article>
  );
}

function stepLabelFor(step: Step, recallIndex: number, total: number): string {
  if (step === "recall") {
    return `Recall ${recallIndex + 1}/${total}`;
  }
  return step === "concept" ? "Konsep baru" : "Teach-back";
}

function initialStep(session: TodaySessionDto): Step {
  if (session.recall.length > 0) {
    return "recall";
  }
  if (session.concept) {
    return "concept";
  }
  return "teach_back";
}

export function SessionFlow({ session, onExit, onFinished }: SessionFlowProps) {
  const [step, setStep] = useState<Step>(() => initialStep(session));
  const [recallIndex, setRecallIndex] = useState(0);
  const [answer, setAnswer] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<AnswerResultDto | null>(null);

  const currentRecall = session.recall[recallIndex];

  async function handleRecallSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!currentRecall) {
      return;
    }
    if (!answer.trim()) {
      setError("Tulis jawabanmu dulu.");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      setResult(
        await api.submitRecall({
          reviewItemId: currentRecall.reviewItemId,
          answer: answer.trim(),
        })
      );
    } catch (caught) {
      setError(formatApiError(caught));
    } finally {
      setSubmitting(false);
    }
  }

  async function handleTeachBackSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!answer.trim()) {
      setError("Tulis penjelasanmu dulu.");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      setResult(await api.submitTeachBack({ answer: answer.trim() }));
    } catch (caught) {
      setError(formatApiError(caught));
    } finally {
      setSubmitting(false);
    }
  }

  function continueAfterRecall() {
    const completed = result?.sessionCompleted === true;
    setResult(null);
    setAnswer("");
    setError(null);
    if (completed || !session.concept) {
      onFinished();
      return;
    }
    if (recallIndex + 1 < session.recall.length) {
      setRecallIndex(recallIndex + 1);
      return;
    }
    setStep("concept");
  }

  function startTeachBack() {
    setResult(null);
    setAnswer("");
    setError(null);
    setStep("teach_back");
  }

  let content: ReactNode = null;

  if (step === "recall" && currentRecall) {
    if (result) {
      const hasNextRecall =
        recallIndex + 1 < session.recall.length && !result.sessionCompleted;
      content = (
        <ResultView
          continueLabel={
            hasNextRecall ? "Lanjut ke recall berikutnya" : "Lanjut"
          }
          onContinue={continueAfterRecall}
          onUpdate={setResult}
          result={result}
        />
      );
    } else {
      content = (
        <RecallCard
          answer={answer}
          error={error}
          index={recallIndex}
          item={currentRecall}
          onAnswerChange={setAnswer}
          onSubmit={(event) => {
            void handleRecallSubmit(event);
          }}
          submitting={submitting}
          total={session.recall.length}
        />
      );
    }
  } else if (step === "concept" && session.concept) {
    content = (
      <ConceptCard concept={session.concept} onContinue={startTeachBack} />
    );
  } else if (step === "teach_back" && session.concept) {
    if (result) {
      content = (
        <ResultView
          continueLabel="Selesai"
          onContinue={onFinished}
          onUpdate={setResult}
          result={result}
        />
      );
    } else {
      const conceptTitle = session.concept.title;
      content = (
        <TeachBackCard
          answer={answer}
          error={error}
          onAnswerChange={setAnswer}
          onSubmit={(event) => {
            void handleTeachBackSubmit(event);
          }}
          prompt={
            session.teachBackPrompt ??
            `Jelaskan "${conceptTitle}" dengan kata-katamu sendiri.`
          }
          submitting={submitting}
        />
      );
    }
  }

  const stepLabel = stepLabelFor(step, recallIndex, session.recall.length);
  const heading =
    step === "recall"
      ? (currentRecall?.conceptTitle ?? "Recall")
      : (session.concept?.title ?? "Teach-back");

  return (
    <section className="page page-enter">
      <header className="page-head">
        <div>
          <p className="eyebrow">Sesi hari ini · {stepLabel}</p>
          <h1>{heading}</h1>
        </div>
        <button
          className="btn btn-ghost btn-small"
          onClick={onExit}
          type="button"
        >
          Keluar sesi
        </button>
      </header>
      {content}
    </section>
  );
}
