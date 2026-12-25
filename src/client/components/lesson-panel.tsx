import { useState } from "react";
import type { LessonDto, QuickCheckResultDto } from "../../shared/session";
import { api, formatApiError } from "../lib/api";
import { SourceList } from "./source-list";

interface LessonPanelProps {
  lesson: LessonDto;
  onAskTutor: (prompt: string, answer: string, feedback: string) => void;
  onTeachBackReady: () => void;
  roadmapId: string;
}

function WarmupPrediction({ lesson }: { lesson: LessonDto }) {
  const [guess, setGuess] = useState("");
  const [revealed, setRevealed] = useState(false);
  const warmup = lesson.warmupPrediction;
  if (!warmup) {
    return null;
  }
  return (
    <div className="lesson-section">
      <p className="concept-label">Tebak cepat (tanpa nilai)</p>
      <p className="flow-question">{warmup.prompt}</p>
      {revealed ? (
        <p className="feedback-text">
          <span className="concept-label">Jawaban:</span> {warmup.answer}
        </p>
      ) : (
        <div className="stack-tight">
          <label className="field" htmlFor="warmup-guess">
            <span>Tebakanmu (opsional)</span>
            <input
              className="input"
              id="warmup-guess"
              onChange={(event) => {
                setGuess(event.target.value);
              }}
              placeholder="Tulis tebakan singkat…"
              value={guess}
            />
          </label>
          <div className="form-actions">
            <button
              className="btn btn-ghost btn-small"
              onClick={() => {
                setRevealed(true);
              }}
              type="button"
            >
              Lihat jawaban
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function QuickCheckActions({
  allDone,
  hasNext,
  onCheck,
  onNext,
  onRetry,
  onTeachBackReady,
  result,
  selected,
  submitting,
}: {
  allDone: boolean;
  hasNext: boolean;
  onCheck: () => void;
  onNext: () => void;
  onRetry: () => void;
  onTeachBackReady: () => void;
  result: QuickCheckResultDto | null;
  selected: number | null;
  submitting: boolean;
}) {
  if (allDone) {
    return (
      <button className="btn" onClick={onTeachBackReady} type="button">
        Lanjut ke teach-back
      </button>
    );
  }
  if (!result) {
    return (
      <button
        className="btn"
        disabled={selected === null || submitting}
        onClick={onCheck}
        type="button"
      >
        {submitting ? "Memeriksa…" : "Periksa jawaban"}
      </button>
    );
  }
  if (result.correct) {
    return (
      <button className="btn" onClick={onNext} type="button">
        {hasNext ? "Soal berikutnya" : "Selesai"}
      </button>
    );
  }
  return (
    <button className="btn" onClick={onRetry} type="button">
      Coba lagi
    </button>
  );
}

function QuickCheckSection({
  lesson,
  onAskTutor,
  onTeachBackReady,
  roadmapId,
}: {
  lesson: LessonDto;
  onAskTutor: LessonPanelProps["onAskTutor"];
  onTeachBackReady: () => void;
  roadmapId: string;
}) {
  const [index, setIndex] = useState(0);
  const [selected, setSelected] = useState<number | null>(null);
  const [result, setResult] = useState<QuickCheckResultDto | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [allDone, setAllDone] = useState(false);

  const question = lesson.quickCheck[index];
  const total = lesson.quickCheck.length;

  if (total === 0) {
    return (
      <div className="lesson-section">
        <p className="concept-label">Cek pemahaman</p>
        <p className="feedback-text">
          Mini-lesson ini memakai materi fallback sehingga quick check tidak
          tersedia. Lanjut ke teach-back setelah membaca penjelasan.
        </p>
        <div className="form-actions">
          <button className="btn" onClick={onTeachBackReady} type="button">
            Lanjut ke teach-back
          </button>
          <button
            className="btn btn-ghost"
            onClick={() => {
              onAskTutor(
                "Tolong jelaskan ulang materi ini dengan bahasa lebih sederhana.",
                "",
                ""
              );
            }}
            type="button"
          >
            Tanya tutor
          </button>
        </div>
      </div>
    );
  }

  if (!question) {
    return null;
  }

  async function checkAnswer() {
    if (selected === null) {
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      setResult(
        await api.submitQuickCheck({
          questionIndex: index,
          optionIndex: selected,
          roadmapId,
        })
      );
    } catch (caught) {
      setError(formatApiError(caught));
    } finally {
      setSubmitting(false);
    }
  }

  function nextStep() {
    if (result?.correct && index + 1 < total) {
      setIndex(index + 1);
      setSelected(null);
      setResult(null);
      setError(null);
      return;
    }
    setAllDone(true);
  }

  function retry() {
    setSelected(null);
    setResult(null);
    setError(null);
  }

  return (
    <div className="lesson-section">
      <div className="card-label">
        <span>CEK PEMAHAMAN</span>
        <b>
          {index + 1} / {total}
        </b>
      </div>
      <p className="flow-question">{question.question}</p>
      <fieldset className="choice-fieldset">
        <legend className="concept-label">Pilih jawaban</legend>
        <div className="choice-list">
          {question.options.map((option, optionIndex) => (
            <button
              aria-pressed={selected === optionIndex}
              className={`choice-btn ${selected === optionIndex ? "choice-btn-selected" : ""}`}
              disabled={submitting || result !== null}
              key={option}
              onClick={() => {
                setSelected(optionIndex);
              }}
              type="button"
            >
              <span className="choice-letter">
                {String.fromCharCode(65 + optionIndex)}
              </span>
              <span>{option}</span>
            </button>
          ))}
        </div>
      </fieldset>
      {error ? (
        <p className="notice notice-error" role="alert">
          {error}
        </p>
      ) : null}
      {result ? (
        <div
          aria-live="polite"
          className={`quick-result ${result.correct ? "quick-result-ok" : "quick-result-fail"}`}
          role="status"
        >
          <p className="feedback-title">
            {result.correct ? "Tepat." : "Belum tepat."}
          </p>
          {result.correct ? null : (
            <p className="feedback-text">
              Jawaban benar: {question.options[result.correctIndex] ?? "-"}
            </p>
          )}
          <p className="feedback-text">{result.explanation}</p>
        </div>
      ) : null}
      <div className="form-actions">
        <QuickCheckActions
          allDone={allDone}
          hasNext={index + 1 < total}
          onCheck={() => {
            void checkAnswer();
          }}
          onNext={nextStep}
          onRetry={retry}
          onTeachBackReady={onTeachBackReady}
          result={result}
          selected={selected}
          submitting={submitting}
        />
        <button
          className="btn btn-ghost"
          onClick={() => {
            onAskTutor(question.question, "", result?.explanation ?? "");
          }}
          type="button"
        >
          Tanya tutor
        </button>
      </div>
    </div>
  );
}

export function LessonPanel({
  lesson,
  onAskTutor,
  onTeachBackReady,
  roadmapId,
}: LessonPanelProps) {
  return (
    <article className="card stack">
      <div className="card-label">
        <span>PELAJARI DULU</span>
        <b>{lesson.isFallback ? "MATERI DASAR" : "MINI-LESSON"}</b>
      </div>
      <div className="objective-box">
        <p className="concept-label">Tujuan</p>
        <p>{lesson.objective}</p>
      </div>
      {lesson.isFallback ? (
        <p className="notice notice-warning">
          AI belum bisa membuat mini-lesson lengkap. Materi ini disusun dari
          informasi Concept yang tersimpan (tanpa contoh/quick check tambahan).
        </p>
      ) : null}

      <WarmupPrediction lesson={lesson} />

      <section className="lesson-section">
        <p className="concept-label">Penjelasan</p>
        <p className="lesson-explanation">{lesson.explanation}</p>
      </section>

      <section className="lesson-section">
        <p className="concept-label">Contoh benar</p>
        <h3 className="lesson-subtitle">{lesson.workedExample.title}</h3>
        <ol className="lesson-steps">
          {lesson.workedExample.steps.map((step) => (
            <li key={step}>{step}</li>
          ))}
        </ol>
        {lesson.workedExample.code ? (
          <pre className="lesson-code">
            <code>{lesson.workedExample.code}</code>
          </pre>
        ) : null}
        {lesson.workedExample.output ? (
          <div className="lesson-output">
            <p className="concept-label">Output / trace</p>
            <pre className="lesson-code">
              <code>{lesson.workedExample.output}</code>
            </pre>
          </div>
        ) : null}
      </section>

      {lesson.commonMistakes.length > 0 ? (
        <section className="lesson-section">
          <p className="concept-label">Miskonsepsi umum</p>
          <ul className="criteria-list">
            {lesson.commonMistakes.map((item) => (
              <li key={item.mistake}>
                <strong>{item.mistake}</strong> — {item.correction}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <QuickCheckSection
        lesson={lesson}
        onAskTutor={onAskTutor}
        onTeachBackReady={onTeachBackReady}
        roadmapId={roadmapId}
      />

      <SourceList sources={lesson.sources} />
    </article>
  );
}
