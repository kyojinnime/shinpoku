import type { FormEvent } from "react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router";
import type {
  AnswerResultDto,
  TodayLessonDto,
  TodayRecallItemDto,
  TodaySessionDto,
} from "../../shared/session";
import { api, formatApiError, notifyUsageChanged } from "../lib/api";
import { saveTutorContext } from "../lib/tutor-context";
import { FeedbackPanel } from "./feedback-panel";
import { LessonPanel } from "./lesson-panel";

interface SessionFlowProps {
  onExit: () => void;
  onFinished: () => void;
  roadmapId: string;
  session: TodaySessionDto;
}

type Stage =
  | "review"
  | "loading_lesson"
  | "lesson"
  | "recap"
  | "teach_back"
  | "application";

interface AnswerFormProps {
  answer: string;
  error: string | null;
  label: string;
  onAnswerChange: (value: string) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  prompt: string;
  retryHint: string | null;
  rubric?: string[];
  submitLabel: string;
  submitting: boolean;
}

function AnswerForm({
  answer,
  error,
  label,
  onAnswerChange,
  onSubmit,
  prompt,
  retryHint,
  rubric,
  submitLabel,
  submitting,
}: AnswerFormProps) {
  const buttonLabel = submitting ? "Menilai…" : submitLabel;
  return (
    <article className="card stack">
      <p className="card-label">
        <span>{label}</span>
        <b>{retryHint ? "KESEMPATAN TERAKHIR" : "TANPA MELIHAT MATERI"}</b>
      </p>
      <p className="flow-question">{prompt}</p>
      {rubric && rubric.length > 0 ? (
        <div>
          <p className="concept-label">Rubrik</p>
          <ul className="criteria-list">
            {rubric.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </div>
      ) : null}
      {retryHint ? (
        <div className="retry-hint">
          <p className="concept-label">Arahan retry</p>
          <p className="feedback-text">{retryHint}</p>
        </div>
      ) : null}
      <form className="stack" onSubmit={onSubmit}>
        <label className="field" htmlFor="session-answer">
          <span>{label === "TEACH-BACK" ? "Penjelasanmu" : "Jawabanmu"}</span>
          <textarea
            className="input"
            disabled={submitting}
            id="session-answer"
            onChange={(event) => {
              onAnswerChange(event.target.value);
            }}
            placeholder="Tulis dengan kata-katamu sendiri…"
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
            {buttonLabel}
          </button>
        </div>
      </form>
    </article>
  );
}

interface ReviewStageProps {
  answer: string;
  continueLabel: string;
  error: string | null;
  index: number;
  item: TodayRecallItemDto;
  onAnswerChange: (value: string) => void;
  onAskTutor: () => void;
  onContinue: () => void;
  onSelfCheck: (passed: boolean) => Promise<void>;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  result: AnswerResultDto | null;
  submitting: boolean;
  total: number;
}

function ReviewStage({
  answer,
  continueLabel,
  error,
  index,
  item,
  onAnswerChange,
  onAskTutor,
  onContinue,
  onSelfCheck,
  onSubmit,
  result,
  submitting,
  total,
}: ReviewStageProps) {
  if (result) {
    return (
      <FeedbackPanel
        answer={answer}
        continueLabel={continueLabel}
        onAskTutor={onAskTutor}
        onContinue={onContinue}
        onSelfCheck={onSelfCheck}
        prompt={item.prompt}
        result={result}
      />
    );
  }
  return (
    <article className="card stack">
      <p className="card-label">
        <span>
          REVIEW · {item.kind === "application" ? "APLIKASI" : "RECALL"}
        </span>
        <b>
          {index + 1} / {total}
        </b>
      </p>
      <p className="flow-question">{item.prompt}</p>
      <form className="stack" onSubmit={onSubmit}>
        <label className="field" htmlFor="review-answer">
          <span>Jawabanmu (tanpa melihat materi)</span>
          <textarea
            className="input"
            disabled={submitting}
            id="review-answer"
            onChange={(event) => {
              onAnswerChange(event.target.value);
            }}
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

interface AnswerStageProps {
  answer: string;
  continueLabel: string;
  error: string | null;
  label: string;
  onAnswerChange: (value: string) => void;
  onAskTutor: () => void;
  onContinue: () => void;
  onRetry: () => void;
  onSelfCheck: (passed: boolean) => Promise<void>;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  prompt: string;
  result: AnswerResultDto | null;
  retryHint: string | null;
  rubric: string[];
  submitLabel: string;
  submitting: boolean;
}

function AnswerStage({
  answer,
  continueLabel,
  error,
  label,
  onAnswerChange,
  onAskTutor,
  onContinue,
  onRetry,
  onSelfCheck,
  onSubmit,
  prompt,
  result,
  retryHint,
  rubric,
  submitLabel,
  submitting,
}: AnswerStageProps) {
  if (result) {
    return (
      <FeedbackPanel
        answer={answer}
        continueLabel={continueLabel}
        onAskTutor={onAskTutor}
        onContinue={onContinue}
        onRetry={onRetry}
        onSelfCheck={onSelfCheck}
        prompt={prompt}
        result={result}
      />
    );
  }
  return (
    <AnswerForm
      answer={answer}
      error={error}
      label={label}
      onAnswerChange={onAnswerChange}
      onSubmit={onSubmit}
      prompt={prompt}
      retryHint={retryHint}
      rubric={rubric}
      submitLabel={submitLabel}
      submitting={submitting}
    />
  );
}

function LoadingStage({
  error,
  onRetry,
}: {
  error: string | null;
  onRetry: () => void;
}) {
  return (
    <article aria-busy="true" className="card stack">
      <p className="lede">
        {error
          ? "Gagal memuat mini-lesson."
          : "Menyiapkan mini-lesson dan tugas aplikasi…"}
      </p>
      {error ? (
        <>
          <p className="notice notice-error" role="alert">
            {error}
          </p>
          <div className="form-actions">
            <button className="btn" onClick={onRetry} type="button">
              Coba lagi
            </button>
          </div>
        </>
      ) : null}
    </article>
  );
}

function RecapStage({
  conceptTitle,
  lessonData,
  onAskTutor,
  onStartApplication,
}: {
  conceptTitle: string;
  lessonData: TodayLessonDto;
  onAskTutor: () => void;
  onStartApplication: () => void;
}) {
  return (
    <article className="card stack">
      <p className="card-label">
        <span>RINGKASAN SINGKAT</span>
        <b>TEACH-BACK SUDAH LULUS</b>
      </p>
      <h2 className="flow-concept-title">{conceptTitle}</h2>
      <p className="lede">{lessonData.lesson.objective}</p>
      <p className="lesson-explanation">{lessonData.recap}</p>
      <div className="form-actions">
        <button className="btn" onClick={onStartApplication} type="button">
          Mulai tugas aplikasi
        </button>
        <button className="btn btn-ghost" onClick={onAskTutor} type="button">
          Tanya tutor
        </button>
      </div>
    </article>
  );
}

interface StageContentProps {
  answer: string;
  continueLabel: string;
  currentRecall: TodayRecallItemDto | undefined;
  error: string | null;
  lessonData: TodayLessonDto | null;
  lessonError: string | null;
  onApplicationSubmit: (event: FormEvent<HTMLFormElement>) => void;
  onAskReviewTutor: () => void;
  onAskTutor: (prompt: string, answer: string, feedback: string) => void;
  onContinue: () => void;
  onRetry: () => void;
  onRetryLoad: () => void;
  onReviewSubmit: (event: FormEvent<HTMLFormElement>) => void;
  onSelfCheck: (passed: boolean) => Promise<void>;
  onSetAnswer: (value: string) => void;
  onStartApplication: () => void;
  onTeachBackReady: () => void;
  onTeachBackSubmit: (event: FormEvent<HTMLFormElement>) => void;
  recallTotal: number;
  result: AnswerResultDto | null;
  retryHint: string | null;
  reviewIndex: number;
  roadmapId: string;
  session: TodaySessionDto;
  stage: Stage;
  submitting: boolean;
}

function StageContent(props: StageContentProps) {
  const { stage, session, lessonData, result } = props;
  if (stage === "review" && props.currentRecall) {
    return (
      <ReviewStage
        answer={props.answer}
        continueLabel={props.continueLabel}
        error={props.error}
        index={props.reviewIndex}
        item={props.currentRecall}
        onAnswerChange={props.onSetAnswer}
        onAskTutor={props.onAskReviewTutor}
        onContinue={props.onContinue}
        onSelfCheck={props.onSelfCheck}
        onSubmit={props.onReviewSubmit}
        result={result}
        submitting={props.submitting}
        total={props.recallTotal}
      />
    );
  }
  if (stage === "loading_lesson") {
    return (
      <LoadingStage error={props.lessonError} onRetry={props.onRetryLoad} />
    );
  }
  if (stage === "lesson" && lessonData) {
    return (
      <LessonPanel
        lesson={lessonData.lesson}
        onAskTutor={props.onAskTutor}
        onTeachBackReady={props.onTeachBackReady}
        roadmapId={props.roadmapId}
      />
    );
  }
  if (stage === "recap" && lessonData) {
    return (
      <RecapStage
        conceptTitle={session.concept?.title ?? "Konsep"}
        lessonData={lessonData}
        onAskTutor={() => {
          props.onAskTutor(
            lessonData.applicationTask.prompt,
            "",
            lessonData.recap ?? ""
          );
        }}
        onStartApplication={props.onStartApplication}
      />
    );
  }
  if (stage === "teach_back" && lessonData) {
    const prompt = lessonData.lesson.teachBackPrompt;
    return (
      <AnswerStage
        answer={props.answer}
        continueLabel={props.continueLabel}
        error={props.error}
        label="TEACH-BACK"
        onAnswerChange={props.onSetAnswer}
        onAskTutor={() => {
          props.onAskTutor(
            prompt,
            props.answer,
            result ? feedbackForTutor(result) : ""
          );
        }}
        onContinue={props.onContinue}
        onRetry={props.onRetry}
        onSelfCheck={props.onSelfCheck}
        onSubmit={props.onTeachBackSubmit}
        prompt={prompt}
        result={result}
        retryHint={props.retryHint}
        rubric={lessonData.lesson.teachBackRubric}
        submitLabel="Kirim teach-back"
        submitting={props.submitting}
      />
    );
  }
  if (stage === "application" && lessonData) {
    const task = lessonData.applicationTask;
    return (
      <AnswerStage
        answer={props.answer}
        continueLabel={props.continueLabel}
        error={props.error}
        label="TUGAS APLIKASI"
        onAnswerChange={props.onSetAnswer}
        onAskTutor={() => {
          props.onAskTutor(
            task.prompt,
            props.answer,
            result ? feedbackForTutor(result) : ""
          );
        }}
        onContinue={props.onContinue}
        onRetry={props.onRetry}
        onSelfCheck={props.onSelfCheck}
        onSubmit={props.onApplicationSubmit}
        prompt={task.prompt}
        result={result}
        retryHint={props.retryHint}
        rubric={task.rubric}
        submitLabel="Kirim tugas aplikasi"
        submitting={props.submitting}
      />
    );
  }
  return null;
}

function conceptSummary(
  session: TodaySessionDto,
  lesson: TodayLessonDto | null
): string {
  if (lesson) {
    return `${lesson.lesson.objective}\n${lesson.lesson.explanation}`.slice(
      0,
      1600
    );
  }
  const { concept } = session;
  if (!concept) {
    return "Sesi belajar Shinpoku.";
  }
  return `Konsep: ${concept.title}. ${concept.why} Kriteria: ${concept.masteryCriteria.join("; ")}`.slice(
    0,
    1600
  );
}

function feedbackForTutor(result: AnswerResultDto): string {
  if (result.feedbackDetail) {
    return [
      `Yang benar: ${result.feedbackDetail.whatRight}`,
      `Yang salah/kurang: ${result.feedbackDetail.whatWrong}`,
      `Penjelasan: ${result.feedbackDetail.explanation}`,
      `Langkah lanjut: ${result.feedbackDetail.nextStep}`,
    ].join(" ");
  }
  return result.feedback ?? "Belum ada feedback.";
}

function continueLabelFor(
  stage: Stage,
  reviewIndex: number,
  total: number,
  hasConcept: boolean,
  result: AnswerResultDto | null
): string {
  if (stage === "review") {
    const hasNext = reviewIndex + 1 < total && !result?.sessionCompleted;
    if (hasNext) {
      return "Lanjut ke review berikutnya";
    }
    return hasConcept && !result?.sessionCompleted
      ? "Lanjut belajar konsep"
      : "Selesai";
  }
  if (stage === "teach_back" && result?.passed) {
    return "Lanjut ke tugas aplikasi";
  }
  return "Selesai";
}

function headingFor(
  stage: Stage,
  session: TodaySessionDto,
  currentRecall: TodayRecallItemDto | undefined
): { heading: string; stepLabel: string } {
  if (stage === "review") {
    return {
      stepLabel: "Review",
      heading: currentRecall?.conceptTitle ?? "Review",
    };
  }
  const labels: Record<Exclude<Stage, "review">, string> = {
    loading_lesson: "Menyiapkan materi",
    lesson: "Pelajari konsep",
    recap: "Lanjutkan tugas aplikasi",
    teach_back: "Teach-back",
    application: "Tugas aplikasi",
  };
  return {
    stepLabel: labels[stage],
    heading: session.concept?.title ?? "Sesi hari ini",
  };
}

export function SessionFlow({
  session,
  roadmapId,
  onExit,
  onFinished,
}: SessionFlowProps) {
  const navigate = useNavigate();
  const [stage, setStage] = useState<Stage>(() =>
    session.recall.length > 0 ? "review" : "loading_lesson"
  );
  const [reviewIndex, setReviewIndex] = useState(0);
  const [answer, setAnswer] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<AnswerResultDto | null>(null);
  const [retryHint, setRetryHint] = useState<string | null>(null);
  const [lessonData, setLessonData] = useState<TodayLessonDto | null>(null);
  const [lessonError, setLessonError] = useState<string | null>(null);
  const lessonLoadingRef = useRef<{ active: boolean }>({ active: false });

  const currentRecall = session.recall[reviewIndex];

  const loadLesson = useCallback(async () => {
    if (lessonLoadingRef.current.active) {
      return;
    }
    lessonLoadingRef.current.active = true;
    try {
      const data = await api.getTodayLesson(roadmapId);
      setLessonData(data);
      setLessonError(null);
      if (session.conceptStage === "application_only") {
        setStage("recap");
      } else if (session.conceptStage === "application") {
        setStage("application");
      } else {
        setStage("lesson");
      }
    } catch (caught) {
      setLessonError(formatApiError(caught));
    } finally {
      lessonLoadingRef.current.active = false;
    }
  }, [roadmapId, session.conceptStage]);

  useEffect(() => {
    if (stage === "loading_lesson") {
      void loadLesson();
    }
  }, [stage, loadLesson]);

  function askTutor(prompt: string, answerText: string, feedback: string) {
    const conceptTitle =
      session.concept?.title ?? currentRecall?.conceptTitle ?? "Konsep";
    saveTutorContext({
      conceptTitle,
      lessonSummary: conceptSummary(session, lessonData),
      prompt: prompt.slice(0, 1500),
      answer: answerText.slice(0, 4000),
      feedback: feedback.slice(0, 2500),
    });
    navigate("/chat");
  }

  function askReviewTutor() {
    if (!currentRecall) {
      return;
    }
    const { conceptTitle, prompt } = currentRecall;
    const summary = lessonData
      ? conceptSummary(session, lessonData)
      : `Review berkala untuk konsep ${conceptTitle}.`;
    saveTutorContext({
      conceptTitle,
      lessonSummary: summary.slice(0, 1600),
      prompt: prompt.slice(0, 1500),
      answer: answer.slice(0, 4000),
      feedback: result ? feedbackForTutor(result).slice(0, 2500) : "",
    });
    navigate("/chat");
  }

  async function submitWith(action: () => Promise<AnswerResultDto>) {
    setSubmitting(true);
    setError(null);
    setResult(null);
    try {
      const next = await action();
      setResult(next);
      setRetryHint(null);
      notifyUsageChanged();
    } catch (caught) {
      setError(formatApiError(caught));
    } finally {
      setSubmitting(false);
    }
  }

  async function handleReviewSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!currentRecall) {
      return;
    }
    if (!answer.trim()) {
      setError("Tulis jawabanmu dulu.");
      return;
    }
    await submitWith(() =>
      api.submitRecall({
        reviewItemId: currentRecall.reviewItemId,
        answer: answer.trim(),
        roadmapId,
      })
    );
  }

  async function handleTeachBackSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!answer.trim()) {
      setError("Tulis penjelasanmu dulu.");
      return;
    }
    await submitWith(() =>
      api.submitTeachBack({ answer: answer.trim(), roadmapId })
    );
  }

  async function handleApplicationSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!answer.trim()) {
      setError("Tulis jawaban aplikasimu dulu.");
      return;
    }
    await submitWith(() =>
      api.submitApplication({ answer: answer.trim(), roadmapId })
    );
  }

  async function handleSelfCheck(passed: boolean) {
    if (!result) {
      return;
    }
    const updated = await api.submitSelfCheck({
      answerId: result.answerId,
      passed,
      roadmapId,
    });
    setResult(updated);
  }

  function retryCurrent() {
    setRetryHint(result?.feedbackDetail?.nextStep ?? null);
    setResult(null);
    setAnswer("");
    setError(null);
  }

  function resetAnswer() {
    setResult(null);
    setAnswer("");
    setError(null);
    setRetryHint(null);
  }

  function continueAfterReview() {
    const completed = result?.sessionCompleted === true;
    resetAnswer();
    if (completed || !session.concept) {
      onFinished();
      return;
    }
    if (reviewIndex + 1 < session.recall.length) {
      setReviewIndex(reviewIndex + 1);
      return;
    }
    setStage("loading_lesson");
  }

  function continueAfterResult() {
    if (stage === "review") {
      continueAfterReview();
      return;
    }
    if (stage === "teach_back") {
      if (result?.passed) {
        resetAnswer();
        setStage("application");
        return;
      }
      onFinished();
      return;
    }
    if (stage === "application") {
      onFinished();
    }
  }

  function startStage(nextStage: Stage) {
    resetAnswer();
    setStage(nextStage);
  }

  const { heading, stepLabel } = headingFor(stage, session, currentRecall);
  const continueLabel = continueLabelFor(
    stage,
    reviewIndex,
    session.recall.length,
    Boolean(session.concept),
    result
  );
  const fullStepLabel =
    stage === "review"
      ? `${stepLabel} ${reviewIndex + 1}/${session.recall.length}`
      : stepLabel;

  const content = (
    <StageContent
      answer={answer}
      continueLabel={continueLabel}
      currentRecall={currentRecall}
      error={error}
      lessonData={lessonData}
      lessonError={lessonError}
      onApplicationSubmit={handleApplicationSubmit}
      onAskReviewTutor={askReviewTutor}
      onAskTutor={askTutor}
      onContinue={continueAfterResult}
      onRetry={retryCurrent}
      onRetryLoad={() => {
        setLessonError(null);
        void loadLesson();
      }}
      onReviewSubmit={handleReviewSubmit}
      onSelfCheck={handleSelfCheck}
      onSetAnswer={setAnswer}
      onStartApplication={() => {
        startStage("application");
      }}
      onTeachBackReady={() => {
        startStage("teach_back");
      }}
      onTeachBackSubmit={handleTeachBackSubmit}
      recallTotal={session.recall.length}
      result={result}
      retryHint={retryHint}
      reviewIndex={reviewIndex}
      roadmapId={roadmapId}
      session={session}
      stage={stage}
      submitting={submitting}
    />
  );

  return (
    <section className="page page-enter">
      <header className="page-head">
        <div>
          <p className="eyebrow">Sesi hari ini · {fullStepLabel}</p>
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
