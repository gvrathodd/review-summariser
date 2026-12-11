import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { TerrainCanvas, TerrainMode } from "./components/TerrainScene";
import { TiltCard } from "./components/SpatialHUD";

type Sentiment = "positive" | "negative" | "mixed" | "neutral";
const SENT: Sentiment[] = ["positive", "negative", "mixed", "neutral"];

interface HealthData {
  ai: boolean;
  model: string;
  max_reviews: number;
}

interface ReviewItem {
  id: string;
  text: string;
  rating?: number | null;
  sentiment: Sentiment;
  theme_name?: string;
  language: string;
  issue?: string;
}

interface ThemeGroup {
  name: string;
  summary: string;
  size: number;
  share: number;
  sentiment: Record<Sentiment, number>;
  quotes: Array<{ id: string; text: string; sentiment: string }>;
}

interface ReplyItem {
  id: string;
  reply: string;
  status: string;
  escalate?: boolean;
  problems: string[];
}

interface ReportData {
  summary: string;
  summary_source: string;
  seconds: number;
  warnings: string[];
  stats: {
    analysed: number;
    average_rating?: number | null;
    sentiment: Record<Sentiment, number>;
    sentiment_pct: Record<Sentiment, number>;
    urgent: string[];
    rating_mismatch: string[];
    injection: string[];
    set_aside: Record<string, number>;
    pii_masked: number;
  };
  themes: ThemeGroup[];
  replies: ReplyItem[];
  reviews: ReviewItem[];
}

const STAGES = ["Checking reviews", "Reading reviews", "Finding themes", "Writing summary", "Drafting replies"];

const SENT_COLOR: Record<Sentiment, string> = {
  positive: "bg-emerald-500",
  negative: "bg-rose-500",
  mixed: "bg-[#F97316]",
  neutral: "bg-zinc-500",
};

export default function App() {
  const [health, setHealth] = useState<HealthData | null>(null);
  const [tab, setTab] = useState<"file" | "paste" | "sample">("file");
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [pasteText, setPasteText] = useState("");
  const [business, setBusiness] = useState("");
  const [signature, setSignature] = useState("");
  const [contact, setContact] = useState("");
  const [scope, setScope] = useState("negative");
  const [formError, setFormError] = useState("");

  const [running, setRunning] = useState(false);
  const [step, setStep] = useState("Starting");
  const [pct, setPct] = useState(5);
  const [elapsed, setElapsed] = useState(0);
  const [detectedText, setDetectedText] = useState("");
  const [jobId, setJobId] = useState<string | null>(null);
  const [report, setReport] = useState<ReportData | null>(null);
  const [shockNonce, setShockNonce] = useState(0);

  const [replyTexts, setReplyTexts] = useState<Record<number, string>>({});
  const [approvedReplies, setApprovedReplies] = useState<Record<number, boolean>>({});
  const [copiedIdx, setCopiedIdx] = useState<number | null>(null);
  const [openThemes, setOpenThemes] = useState<Record<string, boolean>>({});
  const [search, setSearch] = useState("");
  const [filterSent, setFilterSent] = useState("");

  const startedAtRef = useRef(0);
  const pollTimerRef = useRef<number | null>(null);

  useEffect(() => {
    fetch("/api/health")
      .then((r) => r.json())
      .then((h: HealthData) => setHealth(h))
      .catch(() => {});
    return () => {
      if (pollTimerRef.current) window.clearTimeout(pollTimerRef.current);
    };
  }, []);

  const terrainMode: TerrainMode = running ? "running" : report ? "results" : "idle";

  function pollJob(id: string) {
    fetch(`/api/jobs/${id}`)
      .then(async (r) => {
        const j = await r.json();
        if (!r.ok) throw new Error(j.error || "Polling error");
        return j;
      })
      .then((j) => {
        setStep(j.state === "running" ? `${j.step}…` : j.step);
        setElapsed(Math.round((Date.now() - startedAtRef.current) / 1000));
        const idx = Math.max(0, STAGES.indexOf(j.step));
        setPct(Math.min(97, ((idx + (j.pct || 0) / 100) / STAGES.length) * 100 + 4));
        if (j.state === "running") {
          pollTimerRef.current = window.setTimeout(() => pollJob(id), 1200);
          return;
        }
        setRunning(false);
        if (j.state === "error") throw new Error(j.error);
        const res = j.result as ReportData;
        setReport(res);
        const initTexts: Record<number, string> = {};
        res.replies.forEach((x, n) => {
          initTexts[n] = x.reply;
        });
        setReplyTexts(initTexts);
        setApprovedReplies({});
      })
      .catch((err) => {
        setRunning(false);
        setFormError(err instanceof Error ? err.message : "Analysis failed.");
      });
  }

  async function runAnalysis() {
    setFormError("");
    const fd = new FormData();
    if (tab === "file") {
      if (!selectedFile) return setFormError("Choose a file first.");
      fd.append("file", selectedFile);
    } else if (tab === "paste") {
      if (!pasteText.trim()) return setFormError("Paste some reviews first.");
      fd.append("text", pasteText.trim());
    } else {
      fd.append("sample", "1");
    }

    fd.append("business", business);
    fd.append("signature", signature);
    fd.append("contact", contact);
    fd.append("reply_scope", scope);

    setRunning(true);
    setShockNonce((n) => n + 1);
    setStep("Starting…");
    setPct(6);
    setElapsed(0);
    setReport(null);

    try {
      const r = await fetch("/api/analyse", { method: "POST", body: fd });
      const body = await r.json();
      if (!r.ok) throw new Error(body.error || "Request failed");
      setJobId(body.job);
      const d = body.detected;
      setDetectedText(
        `Read ${d.loaded} reviews` +
          (d.columns?.rating ? ` · ratings from “${d.columns.rating}”` : "") +
          (d.columns?.text && d.columns.text !== "text" ? ` · text from “${d.columns.text}”` : "") +
          (d.empty_skipped ? ` · ${d.empty_skipped} empty skipped` : "") +
          (d.truncated_at ? ` · first ${d.truncated_at} only` : "")
      );
      startedAtRef.current = Date.now();
      pollJob(body.job);
    } catch (err) {
      setRunning(false);
      setFormError(err instanceof Error ? err.message : "Failed to start analysis.");
    }
  }

  function downloadBlob(filename: string, content: string, mime: string) {
    const url = URL.createObjectURL(new Blob([content], { type: mime }));
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function exportApprovedCsv() {
    if (!report) return;
    const rows = report.replies
      .map((x, n) => (approvedReplies[n] ? [x.id, replyTexts[n] ?? x.reply] : null))
      .filter((x): x is [string, string] => x !== null);
    if (!rows.length) {
      setFormError("Approve at least one reply first before exporting.");
      return;
    }
    const csv =
      "review_id,reply\n" +
      rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(",")).join("\n");
    downloadBlob("approved_replies.csv", "\uFEFF" + csv, "text/csv");
  }

  const byId = useMemo(() => {
    if (!report) return {};
    return Object.fromEntries(report.reviews.map((r) => [r.id, r]));
  }, [report]);

  const filteredReviews = useMemo(() => {
    if (!report) return [];
    const q = search.toLowerCase();
    return report.reviews
      .filter(
        (r) =>
          (!q || r.text.toLowerCase().includes(q) || (r.theme_name || "").toLowerCase().includes(q)) &&
          (!filterSent || (filterSent === "set-aside" ? Boolean(r.issue) : r.sentiment === filterSent && !r.issue))
      )
      .slice(0, 1000);
  }, [report, search, filterSent]);

  return (
    <div className="relative min-h-screen text-zinc-100">
      <TerrainCanvas mode={terrainMode} shockNonce={shockNonce} />

      <header className="hud-glass sticky top-0 z-30 border-x-0 border-t-0">
        <div className="mx-auto flex h-12 max-w-[1440px] items-center justify-between px-4 lg:px-8">
          <div className="flex items-center gap-3">
            <img src="/static/logo.svg" alt="" className="h-5 w-5 rounded-sm" />
            <span className="font-grotesk text-sm font-semibold tracking-tight text-white">
              Review Sifter
            </span>
            <span className="hidden font-mono text-[10px] tracking-[0.12em] text-zinc-500 sm:inline">
              / SPATIAL TRIAGE CONSOLE
            </span>
          </div>
          <div className="flex items-center gap-3">
            <span
              className="inline-flex items-center gap-2 rounded border border-white/10 bg-white/[0.03] px-2.5 py-1 font-mono text-[11px] text-zinc-300"
              title={health?.ai ? `Model: ${health.model}` : "Offline heuristics"}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  health ? (health.ai ? "bg-emerald-400" : "bg-[#F97316]") : "bg-zinc-500"
                }`}
              />
              {health ? (health.ai ? "AI analysis on" : "Offline mode") : "checking…"}
            </span>
            <a
              href="https://github.com/NeelMoradiya196/review-summariser"
              target="_blank"
              rel="noopener noreferrer"
              className="rounded border border-white/10 px-2.5 py-1 font-mono text-[11px] text-zinc-400 transition-colors hover:border-[#F97316]/60 hover:text-white"
            >
              GitHub
            </a>
          </div>
        </div>
      </header>

      <div className="relative z-10 mx-auto grid max-w-[1440px] grid-cols-1 gap-6 px-4 py-6 lg:grid-cols-12 lg:px-8">
        {/* Left Control Rail (4 cols) */}
        <aside className="lg:col-span-4">
          <div className="hud-glass-elevated rounded-2xl p-4 sm:p-5 lg:sticky lg:top-[72px]">
            <h1 className="font-grotesk text-xl font-semibold tracking-tight text-white">
              Ingest &amp; Configure
            </h1>
            <p className="mt-1 text-xs text-zinc-400">
              PII masked pre-AI, spam/dupes excluded, risky drafts held.
            </p>

            <div className="mt-4 grid grid-cols-3 border-b border-white/10" role="tablist">
              {(
                [
                  ["file", "Upload"],
                  ["paste", "Paste"],
                  ["sample", "Sample"],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  aria-selected={tab === key}
                  onClick={() => setTab(key)}
                  className={`border-b-2 py-2 font-mono text-xs transition-colors ${
                    tab === key
                      ? "border-[#F97316] text-white"
                      : "border-transparent text-zinc-500 hover:text-zinc-200"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="mt-4">
              {tab === "file" && (
                <label
                  onDragEnter={(e) => {
                    e.preventDefault();
                    setDragOver(true);
                  }}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragOver(true);
                  }}
                  onDragLeave={(e) => {
                    e.preventDefault();
                    setDragOver(false);
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    setDragOver(false);
                    if (e.dataTransfer.files.length) setSelectedFile(e.dataTransfer.files[0]);
                  }}
                  className={`flex cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed px-4 py-6 text-center transition-colors ${
                    dragOver
                      ? "border-[#F97316] bg-[#F97316]/10"
                      : "border-white/15 bg-white/[0.02] hover:border-white/30"
                  }`}
                >
                  <input
                    type="file"
                    accept=".csv,.tsv,.xlsx,.xls,.json,.jsonl,.txt"
                    className="sr-only"
                    onChange={(e) => setSelectedFile(e.target.files?.[0] || null)}
                  />
                  <span className="text-xs font-medium text-white">
                    {selectedFile ? selectedFile.name : "Drop export or browse"}
                  </span>
                  <span className="mt-1 font-mono text-[10px] text-zinc-500">
                    CSV, XLSX, JSON, TXT · max{" "}
                    {health?.max_reviews ? health.max_reviews.toLocaleString("en-IN") : "1,500"} rows
                  </span>
                </label>
              )}

              {tab === "paste" && (
                <textarea
                  rows={6}
                  value={pasteText}
                  onChange={(e) => setPasteText(e.target.value)}
                  placeholder="Paste reviews here, separated by a blank line…"
                  className="w-full rounded-xl border border-white/10 bg-black/40 p-3 text-base text-zinc-100 placeholder:text-zinc-500 focus:border-[#F97316] focus:outline-none sm:text-xs"
                />
              )}

              {tab === "sample" && (
                <div className="rounded-xl border border-white/10 bg-white/[0.02] p-3.5 text-xs leading-relaxed text-zinc-300">
                  <code className="font-mono text-[#F97316]">sample_reviews.csv</code> — 101 synthetic
                  mountain-hotel reviews across Hindi, Hinglish, Spanish, French, sarcasm, spam,
                  duplicates, PII, and a prompt-injection probe.
                </div>
              )}
            </div>

            <details className="mt-4 border-t border-white/[0.08] pt-3">
              <summary className="min-h-[36px] cursor-pointer py-1 font-mono text-[11px] text-zinc-400 hover:text-white">
                Reply signature &amp; routing
              </summary>
              <div className="mt-3 space-y-2.5">
                {[
                  ["Business name", business, setBusiness, "Pine Ridge Retreat"],
                  ["Sign replies as", signature, setSignature, "Asha, Guest Relations"],
                  ["Escalation contact", contact, setContact, "care@yourhotel.com"],
                ].map(([lbl, val, setter, ph]) => (
                  <label key={lbl as string} className="block">
                    <span className="mb-1 block font-mono text-[10px] text-zinc-500">{lbl as string}</span>
                    <input
                      value={val as string}
                      onChange={(e) => (setter as (v: string) => void)(e.target.value)}
                      placeholder={ph as string}
                      className="min-h-[40px] w-full rounded-lg border border-white/10 bg-black/40 px-3 py-1.5 text-base text-white placeholder:text-zinc-600 focus:border-[#F97316] focus:outline-none sm:min-h-0 sm:text-xs"
                    />
                  </label>
                ))}
                <label className="block">
                  <span className="mb-1 block font-mono text-[10px] text-zinc-500">Draft scope</span>
                  <select
                    value={scope}
                    onChange={(e) => setScope(e.target.value)}
                    className="min-h-[40px] w-full rounded-lg border border-white/10 bg-zinc-950 px-3 py-1.5 text-base text-white focus:border-[#F97316] focus:outline-none sm:min-h-0 sm:text-xs"
                  >
                    <option value="negative">Negative &amp; mixed reviews</option>
                    <option value="all">All reviews</option>
                  </select>
                </label>
              </div>
            </details>

            <motion.button
              type="button"
              disabled={running}
              whileTap={{ scale: 0.96 }}
              onClick={runAnalysis}
              className="mt-4 flex h-11 w-full items-center justify-center rounded-xl bg-[#F97316] font-mono text-xs font-semibold text-black transition-opacity disabled:cursor-progress disabled:opacity-50 sm:h-10"
            >
              {running ? "Analysing…" : "Run analysis"}
            </motion.button>

            {formError && (
              <p role="alert" className="mt-2.5 text-xs text-rose-400">
                {formError}
              </p>
            )}

            {running && (
              <div className="mt-4 border-t border-white/[0.08] pt-3" aria-live="polite">
                <div className="flex justify-between font-mono text-[11px]">
                  <span className="text-zinc-200">{step}</span>
                  <span className="text-zinc-500">{elapsed} s</span>
                </div>
                <div className="mt-2 h-1 overflow-hidden rounded-full bg-white/10">
                  <div
                    className="h-full bg-[#F97316] transition-all duration-300"
                    style={{ width: `${pct}%` }}
                  />
                </div>
                {detectedText && <p className="mt-2 font-mono text-[10px] text-zinc-400">{detectedText}</p>}
              </div>
            )}
          </div>
        </aside>

        {/* Right Spatial Output Canvas (8 cols) */}
        <main className="lg:col-span-8">
          <AnimatePresence mode="wait">
            {!report ? (
              <motion.section
                key="standby"
                initial={{ opacity: 0, y: 14 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -10 }}
                transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
                className="space-y-6 pt-4"
              >
                <div className="hud-glass rounded-2xl p-7">
                  <span className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#F97316]">
                    TOPOLOGY STANDBY
                  </span>
                  <h2 className="mt-2 font-grotesk text-4xl leading-[1.08] tracking-tight text-white sm:text-5xl">
                    Turn raw exports into themes, flags, and audited reply drafts.
                  </h2>
                  <p className="mt-3 max-w-xl text-sm text-zinc-400">
                    Load a CSV/Excel/JSON export or run the 101-review benchmark dataset from the
                    control rail to drive the triage pipeline.
                  </p>
                </div>

                <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                  {[
                    ["01 / REDACT", "Masks emails, phones, cards, and URLs locally before any AI call."],
                    ["02 / CLUSTER", "Groups neutral topic phrases instead of mood; verifies summary figures."],
                    ["03 / GUARDRAIL", "Holds reply drafts promising compensation, admitting fault, or leaking PII."],
                  ].map(([k, v]) => (
                    <TiltCard key={k} className="p-5">
                      <div className="font-mono text-[10px] tracking-[0.12em] text-[#F97316]">{k}</div>
                      <p className="mt-2 text-xs leading-relaxed text-zinc-300">{v}</p>
                    </TiltCard>
                  ))}
                </div>
              </motion.section>
            ) : (
              <motion.div
                key="results"
                initial={{ opacity: 0, y: 14 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] }}
                className="space-y-6"
              >
                {/* Executive Summary */}
                <section className="hud-glass-elevated rounded-2xl p-6">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <h2 className="font-grotesk text-lg font-semibold tracking-tight text-white">
                      Executive Summary
                    </h2>
                    <div className="flex gap-2">
                      {jobId && (
                        <a
                          href={`/api/jobs/${jobId}/excel`}
                          className="rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 font-mono text-xs text-zinc-200 hover:border-[#F97316]"
                        >
                          Export XLSX
                        </a>
                      )}
                      <motion.button
                        type="button"
                        whileTap={{ scale: 0.96 }}
                        onClick={() =>
                          downloadBlob(
                            "review_summary.json",
                            JSON.stringify(report, null, 2),
                            "application/json"
                          )
                        }
                        className="rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 font-mono text-xs text-zinc-200 hover:border-[#F97316]"
                      >
                        JSON
                      </motion.button>
                    </div>
                  </div>
                  <p className="mt-3 text-base leading-relaxed text-zinc-100">{report.summary}</p>
                  <p className="mt-1 font-mono text-[11px] text-zinc-500">
                    {report.summary_source === "ai"
                      ? "Written by AI; every figure checked against computed stats."
                      : "Generated from computed figures."}{" "}
                    · {report.seconds} s
                  </p>

                  <div className="mt-5 grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-white/10 bg-white/10 sm:grid-cols-3 lg:grid-cols-6">
                    {[
                      [report.stats.analysed, "Analysed"],
                      [report.stats.average_rating ?? "–", "Avg / 5"],
                      [`${report.stats.sentiment_pct.positive}%`, "Positive"],
                      [`${report.stats.sentiment_pct.negative}%`, "Negative"],
                      [report.themes.length, "Themes"],
                      [report.stats.urgent.length, "Urgent"],
                    ].map(([val, lbl]) => (
                      <div key={lbl as string} className="bg-[#09090b]/90 px-3.5 py-3">
                        <div className="font-grotesk text-xl font-semibold text-white">{val}</div>
                        <div className="font-mono text-[10px] uppercase tracking-wider text-zinc-500">
                          {lbl}
                        </div>
                      </div>
                    ))}
                  </div>

                  <div className="mt-4 flex h-2 overflow-hidden rounded-full bg-white/10">
                    {SENT.filter((s) => report.stats.sentiment[s]).map((s) => {
                      const total = SENT.reduce((a, k) => a + (report.stats.sentiment[k] || 0), 0) || 1;
                      return (
                        <span
                          key={s}
                          className={SENT_COLOR[s]}
                          style={{ width: `${(100 * report.stats.sentiment[s]) / total}%` }}
                          title={`${s}: ${report.stats.sentiment[s]}`}
                        />
                      );
                    })}
                  </div>
                  <div className="mt-2.5 flex flex-wrap gap-4 font-mono text-[11px] text-zinc-400">
                    {SENT.map((s) => (
                      <span key={s} className="inline-flex items-center gap-1.5">
                        <i className={`inline-block h-2 w-2 rounded-sm ${SENT_COLOR[s]}`} />
                        {s} {report.stats.sentiment[s]}
                      </span>
                    ))}
                  </div>

                  {report.warnings.map((w, i) => (
                    <div
                      key={i}
                      className="mt-3 rounded-lg border border-[#F97316]/30 bg-[#F97316]/10 px-3.5 py-2 text-xs text-amber-200"
                    >
                      {w}
                    </div>
                  ))}
                </section>

                {/* Asymmetric Split: Themes (7) + Needs Attention (5) */}
                <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
                  <section className="hud-glass rounded-2xl p-6 xl:col-span-7">
                    <h2 className="font-grotesk text-base font-semibold tracking-tight text-white">
                      Themes
                    </h2>
                    <div className="mt-3 divide-y divide-white/[0.08]">
                      {report.themes.map((g) => {
                        const isOpen = Boolean(openThemes[g.name]);
                        return (
                          <div key={g.name} className="py-2.5">
                            <button
                              type="button"
                              onClick={() =>
                                setOpenThemes((prev) => ({ ...prev, [g.name]: !prev[g.name] }))
                              }
                              className="flex w-full items-center justify-between gap-3 text-left"
                            >
                              <div className="min-w-0">
                                <div className="text-sm font-medium text-white">{g.name}</div>
                                <div className="truncate text-xs text-zinc-400">{g.summary}</div>
                              </div>
                              <div className="flex shrink-0 items-center gap-3">
                                <span className="hidden h-1.5 w-20 overflow-hidden rounded-full bg-white/10 sm:flex">
                                  {SENT.filter((s) => g.sentiment[s]).map((s) => (
                                    <span
                                      key={s}
                                      className={SENT_COLOR[s]}
                                      style={{ width: `${(100 * g.sentiment[s]) / g.size}%` }}
                                    />
                                  ))}
                                </span>
                                <span className="font-mono text-xs text-zinc-400">
                                  {g.size} · {g.share}%
                                </span>
                              </div>
                            </button>
                            {isOpen && (
                              <div className="mt-2.5 space-y-2 border-l-2 border-[#F97316]/60 pl-3">
                                {g.quotes.map((q) => (
                                  <blockquote key={q.id} className="text-xs text-zinc-300">
                                    “{q.text}”
                                    <span className="ml-2 font-mono text-[10px] text-zinc-500">
                                      {q.id} · {q.sentiment}
                                    </span>
                                  </blockquote>
                                ))}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </section>

                  <section className="hud-glass rounded-2xl p-6 xl:col-span-5">
                    <h2 className="font-grotesk text-base font-semibold tracking-tight text-white">
                      Needs Attention
                    </h2>
                    <div className="mt-3 space-y-3">
                      {[
                        ["Urgent", "Safety, health, legal or harassment.", report.stats.urgent],
                        ["Stars mismatch", "Sarcasm or rating mismatch.", report.stats.rating_mismatch],
                        ["Prompt injection", "Handled strictly as inert text.", report.stats.injection],
                        [
                          "Set aside",
                          Object.entries(report.stats.set_aside).length
                            ? Object.entries(report.stats.set_aside)
                                .map(([k, v]) => `${v} ${k}`)
                                .join(", ")
                            : "None set aside.",
                          report.reviews.filter((r) => r.issue).map((r) => r.id),
                        ],
                      ].map(([t, desc, ids]) => (
                        <div key={t as string} className="rounded-xl border border-white/[0.08] bg-white/[0.02] p-3">
                          <div className="text-xs font-semibold text-white">
                            {t as string} ({(ids as string[]).length})
                          </div>
                          <p className="text-[11px] text-zinc-400">{desc as string}</p>
                          {(ids as string[]).length > 0 && (
                            <div className="mt-2 flex flex-wrap gap-1">
                              {(ids as string[]).slice(0, 18).map((id) => (
                                <span
                                  key={id}
                                  title={byId[id]?.text?.slice(0, 160)}
                                  className="rounded border border-white/10 bg-black/40 px-1.5 py-0.5 font-mono text-[10px] text-zinc-300"
                                >
                                  {id}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  </section>
                </div>

                {/* Reply Queue */}
                <section className="hud-glass rounded-2xl p-6">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <h2 className="font-grotesk text-base font-semibold tracking-tight text-white">
                      Reply Queue
                    </h2>
                    <motion.button
                      type="button"
                      whileTap={{ scale: 0.96 }}
                      onClick={exportApprovedCsv}
                      className="rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 font-mono text-xs text-zinc-200 hover:border-[#F97316]"
                    >
                      Export approved CSV
                    </motion.button>
                  </div>
                  <div className="mt-4 space-y-3">
                    {report.replies.length ? (
                      report.replies.map((x, n) => {
                        const r = byId[x.id];
                        const isApproved = Boolean(approvedReplies[n]);
                        return (
                          <div
                            key={x.id}
                            className={`rounded-xl border p-4 transition-colors ${
                              isApproved
                                ? "border-emerald-500/60 bg-emerald-950/20"
                                : "border-white/[0.08] bg-white/[0.02]"
                            }`}
                          >
                            <p className="text-xs text-zinc-400">
                              <strong className="font-mono text-zinc-200">{x.id}</strong> · {r?.sentiment}
                              {r?.rating ? ` · ${r.rating}★` : ""} — {r?.text.slice(0, 220)}
                              {r && r.text.length > 220 ? "…" : ""}
                            </p>
                            <textarea
                              rows={3}
                              value={replyTexts[n] ?? x.reply}
                              onChange={(e) =>
                                setReplyTexts((prev) => ({ ...prev, [n]: e.target.value }))
                              }
                              placeholder={
                                x.status === "write manually" ? "Write this reply manually." : ""
                              }
                              className="mt-2.5 w-full rounded-lg border border-white/10 bg-black/40 p-2.5 text-xs text-zinc-100 focus:border-[#F97316] focus:outline-none"
                            />
                            <div className="mt-2.5 flex flex-wrap items-center gap-2">
                              <span className="rounded border border-white/10 px-2 py-0.5 font-mono text-[10px] text-zinc-300">
                                {x.status}
                              </span>
                              {x.escalate && (
                                <span className="rounded bg-[#F97316]/15 px-2 py-0.5 font-mono text-[10px] text-[#F97316]">
                                  escalate
                                </span>
                              )}
                              {x.problems.map((p) => (
                                <span
                                  key={p}
                                  className="rounded bg-rose-500/15 px-2 py-0.5 font-mono text-[10px] text-rose-300"
                                >
                                  {p}
                                </span>
                              ))}
                              <div className="ml-auto flex gap-2">
                                <button
                                  type="button"
                                  onClick={() => {
                                    navigator.clipboard.writeText(replyTexts[n] ?? x.reply);
                                    setCopiedIdx(n);
                                    setTimeout(() => setCopiedIdx(null), 1200);
                                  }}
                                  className="rounded border border-white/15 px-2.5 py-1 font-mono text-[11px] text-zinc-300 hover:border-white"
                                >
                                  {copiedIdx === n ? "Copied" : "Copy"}
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setApprovedReplies((prev) => ({ ...prev, [n]: !prev[n] }))
                                  }
                                  className={`rounded px-2.5 py-1 font-mono text-[11px] ${
                                    isApproved
                                      ? "bg-emerald-500 font-semibold text-black"
                                      : "border border-white/15 text-zinc-200 hover:border-[#F97316]"
                                  }`}
                                >
                                  {isApproved ? "Approved ✓" : "Approve"}
                                </button>
                              </div>
                            </div>
                          </div>
                        );
                      })
                    ) : (
                      <p className="text-xs text-zinc-400">
                        No reply drafts{report.warnings.length ? " (AI unavailable)" : ""}.
                      </p>
                    )}
                  </div>
                </section>

                {/* Review Ledger */}
                <section className="hud-glass rounded-2xl p-6">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <h2 className="font-grotesk text-base font-semibold tracking-tight text-white">
                      Review Ledger
                    </h2>
                    <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row">
                      <input
                        type="search"
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        placeholder="Filter text or theme…"
                        className="min-h-[40px] w-full rounded-lg border border-white/10 bg-black/40 px-3 py-1.5 text-base text-white placeholder:text-zinc-500 focus:border-[#F97316] focus:outline-none sm:min-h-0 sm:w-48 sm:text-xs"
                      />
                      <select
                        value={filterSent}
                        onChange={(e) => setFilterSent(e.target.value)}
                        className="min-h-[40px] w-full rounded-lg border border-white/10 bg-zinc-950 px-2.5 py-1.5 text-base text-white focus:border-[#F97316] focus:outline-none sm:min-h-0 sm:w-auto sm:text-xs"
                      >
                        <option value="">All sentiment</option>
                        <option value="positive">positive</option>
                        <option value="negative">negative</option>
                        <option value="mixed">mixed</option>
                        <option value="neutral">neutral</option>
                        <option value="set-aside">set aside</option>
                      </select>
                    </div>
                  </div>
                  <div className="mt-4 max-h-96 overflow-auto rounded-xl border border-white/[0.08]">
                    <table className="w-full border-collapse text-left text-xs">
                      <thead className="sticky top-0 bg-zinc-950/90 font-mono text-[10px] uppercase tracking-wider text-zinc-400">
                        <tr>
                          <th className="px-3 py-2.5">ID</th>
                          <th className="px-3 py-2.5">Review</th>
                          <th className="px-3 py-2.5">★</th>
                          <th className="px-3 py-2.5">Sentiment</th>
                          <th className="px-3 py-2.5">Theme</th>
                          <th className="px-3 py-2.5">Lang</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-white/[0.06]">
                        {filteredReviews.map((r) => (
                          <tr key={r.id} className="hover:bg-white/[0.03]">
                            <td className="px-3 py-2 font-mono text-zinc-400">{r.id}</td>
                            <td className="min-w-[240px] px-3 py-2 text-zinc-200">{r.text}</td>
                            <td className="px-3 py-2 font-mono text-zinc-300">{r.rating ?? ""}</td>
                            <td className="px-3 py-2 font-mono text-zinc-300">
                              {r.issue ? (
                                <span className="rounded bg-[#F97316]/15 px-1.5 py-0.5 text-[10px] text-[#F97316]">
                                  {r.issue}
                                </span>
                              ) : (
                                r.sentiment
                              )}
                            </td>
                            <td className="px-3 py-2 text-zinc-400">{r.theme_name || ""}</td>
                            <td className="px-3 py-2 font-mono text-zinc-500">{r.language}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>
              </motion.div>
            )}
          </AnimatePresence>
        </main>
      </div>
    </div>
  );
}
