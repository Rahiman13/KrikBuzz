import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  AlertCircle,
  Archive,
  CheckCircle2,
  CheckSquare,
  Coins,
  Edit3,
  ExternalLink,
  Flag,
  Play,
  Plus,
  RefreshCw,
  Scale,
  Shield,
  Square,
  X,
} from "lucide-react";
import {
  archiveAdminMatch,
  completeAdminMatch,
  createAdminMatch,
  decideAdminFollowOn,
  declareAdminInnings,
  getAdminMatches,
  recordAdminToss,
  startMatchSimulation,
  stopMatchSimulation,
  updateAdminMatch,
} from "../api/matchApi";
import { StatusBadge } from "../components/common/StatusBadge";
import { Spinner } from "../components/common/Spinner";
import { StateMessage } from "../components/common/StateMessage";
import {
  formatOvers,
  formatTossSummary,
  resolveBattingFirstFromToss,
  utf8ByteLength,
} from "../utils/formatters";

const FORMAT_OPTIONS = ["T20", "ODI", "Test"];
const CREATE_STATUS_OPTIONS = ["scheduled", "live", "completed"];
const UNSAFE_METADATA_KEYS = new Set(["__proto__", "constructor", "prototype"]);

const isPlainObject = (value) =>
  value !== null &&
  typeof value === "object" &&
  !Array.isArray(value) &&
  (Object.getPrototypeOf(value) === Object.prototype ||
    Object.getPrototypeOf(value) === null);

const isSafeMetadataValue = (value, depth = 0) => {
  if (value === null || typeof value === "string" || typeof value === "boolean") {
    return typeof value !== "string" || value.length <= 1000;
  }
  if (typeof value === "number") return Number.isFinite(value);
  if (depth >= 5) return false;
  if (Array.isArray(value)) {
    return value.length <= 50 && value.every((item) => isSafeMetadataValue(item, depth + 1));
  }
  if (!isPlainObject(value) || Object.keys(value).length > 50) return false;
  return Object.entries(value).every(
    ([key, child]) =>
      /^[A-Za-z][A-Za-z0-9_-]{0,79}$/.test(key) &&
      !UNSAFE_METADATA_KEYS.has(key) &&
      isSafeMetadataValue(child, depth + 1)
  );
};

const parseMetadataInput = (rawText) => {
  const trimmed = String(rawText ?? "").trim();
  if (!trimmed) return { provided: false, value: undefined, error: null };
  let parsed;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return { provided: true, value: undefined, error: "Metadata must be valid JSON." };
  }
  if (
    !isPlainObject(parsed) ||
    !isSafeMetadataValue(parsed) ||
    utf8ByteLength(JSON.stringify(parsed)) > 4096
  ) {
    return {
      provided: true,
      value: undefined,
      error: "Metadata must be a safe JSON object no larger than 4096 bytes (max depth 5, valid keys).",
    };
  }
  return { provided: true, value: parsed, error: null };
};

const EMPTY_CREATE = {
  matchId: "",
  title: "",
  teamA: "",
  teamB: "",
  venue: "",
  format: "T20",
  status: "scheduled",
  metadataText: "",
};

const FOCUSABLE_SELECTOR =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export default function AdminDashboard() {
  const [matches, setMatches] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, limit: 20, total: 0, totalPages: 1 });
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState(null);
  const [feedback, setFeedback] = useState(null);
  const [actionBusyId, setActionBusyId] = useState(null);

  const [showCreate, setShowCreate] = useState(false);
  const [createForm, setCreateForm] = useState(EMPTY_CREATE);
  const [createError, setCreateError] = useState(null);
  const [creating, setCreating] = useState(false);

  const [editingMatch, setEditingMatch] = useState(null);
  const [editForm, setEditForm] = useState({
    title: "",
    teamA: "",
    teamB: "",
    venue: "",
    format: "T20",
    metadataText: "",
  });
  const [editError, setEditError] = useState(null);
  const [savingEdit, setSavingEdit] = useState(false);

  const [archivingTarget, setArchivingTarget] = useState(null);
  const [archiving, setArchiving] = useState(false);
  const [archiveError, setArchiveError] = useState(null);

  const [tossTarget, setTossTarget] = useState(null);
  const [tossForm, setTossForm] = useState({ winner: "", decision: "bat" });
  const [tossConfirming, setTossConfirming] = useState(false);
  const [savingToss, setSavingToss] = useState(false);
  const [tossError, setTossError] = useState(null);

  const [declareTarget, setDeclareTarget] = useState(null);
  const [declaring, setDeclaring] = useState(false);
  const [declareError, setDeclareError] = useState(null);

  const [followOnTarget, setFollowOnTarget] = useState(null);
  const [followOnDecision, setFollowOnDecision] = useState("enforce");
  const [followOnConfirming, setFollowOnConfirming] = useState(false);
  const [savingFollowOn, setSavingFollowOn] = useState(false);
  const [followOnError, setFollowOnError] = useState(null);

  const [completeTarget, setCompleteTarget] = useState(null);
  const [completeReason, setCompleteReason] = useState("duration_expired");
  const [completeConfirming, setCompleteConfirming] = useState(false);
  const [completing, setCompleting] = useState(false);
  const [completeError, setCompleteError] = useState(null);

  const createModalRef = useRef(null);
  const editModalRef = useRef(null);
  const archiveModalRef = useRef(null);
  const tossModalRef = useRef(null);
  const declareModalRef = useRef(null);
  const followOnModalRef = useRef(null);
  const completeModalRef = useRef(null);
  const previousFocusRef = useRef(null);
  const creatingRef = useRef(creating);
  const savingEditRef = useRef(savingEdit);
  const archivingRef = useRef(archiving);
  const savingTossRef = useRef(savingToss);
  const declaringRef = useRef(declaring);
  const savingFollowOnRef = useRef(savingFollowOn);
  const completingRef = useRef(completing);
  const isModalOpen =
    showCreate ||
    Boolean(editingMatch) ||
    Boolean(archivingTarget) ||
    Boolean(tossTarget) ||
    Boolean(declareTarget) ||
    Boolean(followOnTarget) ||
    Boolean(completeTarget);

  useEffect(() => {
    creatingRef.current = creating;
  }, [creating]);

  useEffect(() => {
    savingEditRef.current = savingEdit;
  }, [savingEdit]);

  useEffect(() => {
    archivingRef.current = archiving;
  }, [archiving]);

  useEffect(() => {
    savingTossRef.current = savingToss;
  }, [savingToss]);

  useEffect(() => {
    declaringRef.current = declaring;
  }, [declaring]);

  useEffect(() => {
    savingFollowOnRef.current = savingFollowOn;
  }, [savingFollowOn]);

  useEffect(() => {
    completingRef.current = completing;
  }, [completing]);

  // Accessible modal handling: Escape dismissal, initial focus, Tab focus trap, focus restoration
  useEffect(() => {
    if (!isModalOpen) return undefined;

    previousFocusRef.current = document.activeElement;
    const activeContainer = showCreate
      ? createModalRef.current
      : editingMatch
      ? editModalRef.current
      : tossTarget
      ? tossModalRef.current
      : declareTarget
      ? declareModalRef.current
      : followOnTarget
      ? followOnModalRef.current
      : completeTarget
      ? completeModalRef.current
      : archiveModalRef.current;

    const focusTimer = window.setTimeout(() => {
      const firstFocusable = activeContainer?.querySelector(
        "input:not([disabled]), select:not([disabled]), textarea:not([disabled]), button:not([disabled])"
      );
      firstFocusable?.focus();
    }, 0);

    const handleKeyDown = (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        if (showCreate && !creatingRef.current) setShowCreate(false);
        else if (editingMatch && !savingEditRef.current) setEditingMatch(null);
        else if (tossTarget && !savingTossRef.current) setTossTarget(null);
        else if (declareTarget && !declaringRef.current) setDeclareTarget(null);
        else if (followOnTarget && !savingFollowOnRef.current) setFollowOnTarget(null);
        else if (completeTarget && !completingRef.current) setCompleteTarget(null);
        else if (archivingTarget && !archivingRef.current) setArchivingTarget(null);
        return;
      }

      if (event.key === "Tab" && activeContainer) {
        const focusables = [...activeContainer.querySelectorAll(FOCUSABLE_SELECTOR)];
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => {
      window.clearTimeout(focusTimer);
      document.removeEventListener("keydown", handleKeyDown);
      previousFocusRef.current?.focus?.();
    };
  }, [
    isModalOpen,
    showCreate,
    editingMatch,
    archivingTarget,
    tossTarget,
    declareTarget,
    followOnTarget,
    completeTarget,
  ]);

  const loadMatches = useCallback(async ({ page = 1, silent = false } = {}) => {
    if (silent) setRefreshing(true);
    else setLoading(true);
    setError(null);
    try {
      const result = await getAdminMatches({ page, limit: 20 });
      setMatches(result.matches);
      setPagination(result.pagination);
    } catch (err) {
      setError(err.message || "Could not load admin matches.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    getAdminMatches({ page: 1, limit: 20 })
      .then((result) => {
        if (!active) return;
        setMatches(result.matches);
        setPagination(result.pagination);
        setError(null);
      })
      .catch((err) => {
        if (!active) return;
        setError(err.message || "Could not load admin matches.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const showToast = (tone, message) => {
    setFeedback({ tone, message });
    window.setTimeout(() => {
      setFeedback((prev) => (prev?.message === message ? null : prev));
    }, 5000);
  };

  const handleCreateSubmit = async (e) => {
    e.preventDefault();
    setCreateError(null);

    const payload = {
      matchId: createForm.matchId.trim().toLowerCase(),
      teamA: createForm.teamA.trim(),
      teamB: createForm.teamB.trim(),
      venue: createForm.venue.trim(),
      format: createForm.format,
      status: createForm.status,
    };
    if (createForm.title.trim()) {
      payload.title = createForm.title.trim();
    }

    if (!/^[a-z0-9][a-z0-9_-]*$/i.test(payload.matchId)) {
      setCreateError(
        "Match ID must start with a letter/number and contain only letters, numbers, hyphens, or underscores."
      );
      return;
    }
    if (!payload.teamA || !payload.teamB || !payload.venue) {
      setCreateError("Team A, Team B, and Venue are required.");
      return;
    }

    const meta = parseMetadataInput(createForm.metadataText);
    if (meta.error) {
      setCreateError(meta.error);
      return;
    }
    if (meta.provided) {
      payload.metadata = meta.value;
    }

    setCreating(true);
    try {
      await createAdminMatch(payload);
      setCreateForm(EMPTY_CREATE);
      setShowCreate(false);
      showToast("success", `Match "${payload.matchId}" created.`);
      loadMatches({ page: 1, silent: true });
    } catch (err) {
      const detail =
        Array.isArray(err.errors) && err.errors.length > 0
          ? ` (${err.errors.map((item) => item.message).join("; ")})`
          : "";
      setCreateError(`${err.message || "Could not create match."}${detail}`);
    } finally {
      setCreating(false);
    }
  };

  const openEditModal = (match) => {
    setEditingMatch(match);
    setEditError(null);
    setEditForm({
      title: match.title || "",
      teamA: match.teamA || "",
      teamB: match.teamB || "",
      venue: match.venue || "",
      format: match.format || "T20",
      metadataText:
        match.metadata && Object.keys(match.metadata).length > 0
          ? JSON.stringify(match.metadata, null, 2)
          : "",
    });
  };

  const handleEditSubmit = async (e) => {
    e.preventDefault();
    if (!editingMatch) return;
    setEditError(null);

    const updates = {
      title: editForm.title.trim(),
      teamA: editForm.teamA.trim(),
      teamB: editForm.teamB.trim(),
      venue: editForm.venue.trim(),
      format: editForm.format,
    };

    if (!updates.title || !updates.teamA || !updates.teamB || !updates.venue) {
      setEditError("Title, Team A, Team B, and Venue cannot be empty.");
      return;
    }

    const meta = parseMetadataInput(editForm.metadataText);
    if (meta.error) {
      setEditError(meta.error);
      return;
    }
    if (meta.provided) {
      updates.metadata = meta.value;
    }

    setSavingEdit(true);
    try {
      await updateAdminMatch(editingMatch.matchId, updates);
      showToast("success", `Match "${editingMatch.matchId}" updated.`);
      setEditingMatch(null);
      loadMatches({ page: pagination.page, silent: true });
    } catch (err) {
      const detail =
        Array.isArray(err.errors) && err.errors.length > 0
          ? ` (${err.errors.map((item) => item.message).join("; ")})`
          : "";
      setEditError(`${err.message || "Could not update match."}${detail}`);
    } finally {
      setSavingEdit(false);
    }
  };

  const handleStartSim = async (matchId) => {
    setActionBusyId(matchId);
    try {
      const res = await startMatchSimulation(matchId);
      showToast(
        "success",
        `Simulation for "${matchId}": ${res.simulationStatus || "start requested"}.`
      );
      loadMatches({ page: pagination.page, silent: true });
    } catch (err) {
      showToast("error", err.message || "Could not start simulation.");
    } finally {
      setActionBusyId(null);
    }
  };

  const handleStopSim = async (matchId) => {
    setActionBusyId(matchId);
    try {
      await stopMatchSimulation(matchId);
      showToast("success", `Simulation stopped (paused) for "${matchId}".`);
      loadMatches({ page: pagination.page, silent: true });
    } catch (err) {
      showToast("error", err.message || "Could not stop simulation.");
    } finally {
      setActionBusyId(null);
    }
  };

  const openTossModal = (match) => {
    setTossTarget(match);
    setTossForm({
      winner: match.toss?.winner || match.teamA || "",
      decision: match.toss?.decision || "bat",
    });
    setTossConfirming(false);
    setTossError(null);
  };

  const handleTossSave = async () => {
    if (!tossTarget) return;
    setTossError(null);

    if (
      !tossForm.winner ||
      (tossForm.winner !== tossTarget.teamA && tossForm.winner !== tossTarget.teamB)
    ) {
      setTossError("Please select either Team A or Team B as the toss winner.");
      setTossConfirming(false);
      return;
    }
    if (tossForm.decision !== "bat" && tossForm.decision !== "bowl") {
      setTossError("Please choose Bat or Bowl.");
      setTossConfirming(false);
      return;
    }

    setSavingToss(true);
    try {
      const updated = await recordAdminToss(tossTarget.matchId, {
        winner: tossForm.winner,
        decision: tossForm.decision,
      });
      showToast(
        "success",
        `Toss recorded for "${tossTarget.matchId}": ${updated?.toss?.winner || tossForm.winner} won and elected to ${updated?.toss?.decision || tossForm.decision}.`
      );
      setTossTarget(null);
      setTossConfirming(false);
      loadMatches({ page: pagination.page, silent: true });
    } catch (err) {
      setTossError(err.message || "Could not record toss.");
      setTossConfirming(false);
    } finally {
      setSavingToss(false);
    }
  };

  const handleConfirmArchive = async () => {
    if (!archivingTarget) return;
    setArchiving(true);
    setArchiveError(null);
    try {
      await archiveAdminMatch(archivingTarget.matchId);
      showToast(
        "success",
        `Match "${archivingTarget.matchId}" archived. Historical data and predictions retained.`
      );
      setArchivingTarget(null);
      loadMatches({ page: pagination.page, silent: true });
    } catch (err) {
      setArchiveError(err.message || "Could not archive match.");
    } finally {
      setArchiving(false);
    }
  };

  const openDeclareModal = (match) => {
    setDeclareTarget(match);
    setDeclareError(null);
  };

  const handleConfirmDeclare = async () => {
    if (!declareTarget || declaring) return;
    setDeclaring(true);
    setDeclareError(null);
    try {
      const updated = await declareAdminInnings(declareTarget.matchId);
      const declaredInnings = declareTarget.currentInnings || 1;
      showToast(
        "success",
        updated?.status === "completed" && updated?.result?.summary
          ? `Innings ${declaredInnings} declared. Match complete: ${updated.result.summary}.`
          : `Innings ${declaredInnings} declared for "${declareTarget.matchId}". Ready for Innings ${updated?.currentInnings || declaredInnings + 1}.`
      );
      setDeclareTarget(null);
      loadMatches({ page: pagination.page, silent: true });
    } catch (err) {
      setDeclareError(err.message || "Could not declare innings.");
    } finally {
      setDeclaring(false);
    }
  };

  const openFollowOnModal = (match) => {
    setFollowOnTarget(match);
    setFollowOnDecision("enforce");
    setFollowOnConfirming(false);
    setFollowOnError(null);
  };

  const handleConfirmFollowOn = async () => {
    if (!followOnTarget || savingFollowOn) return;
    setSavingFollowOn(true);
    setFollowOnError(null);
    try {
      const updated = await decideAdminFollowOn(followOnTarget.matchId, followOnDecision);
      const label = updated?.testState?.followOn?.enforced ? "enforced" : "declined";
      showToast(
        "success",
        `Follow-on ${label} for "${followOnTarget.matchId}".`
      );
      setFollowOnTarget(null);
      setFollowOnConfirming(false);
      loadMatches({ page: pagination.page, silent: true });
    } catch (err) {
      setFollowOnError(err.message || "Could not record follow-on decision.");
      setFollowOnConfirming(false);
    } finally {
      setSavingFollowOn(false);
    }
  };

  const openCompleteModal = (match) => {
    setCompleteTarget(match);
    setCompleteReason(match.status === "scheduled" ? "abandoned" : "duration_expired");
    setCompleteConfirming(false);
    setCompleteError(null);
  };

  const handleConfirmComplete = async () => {
    if (!completeTarget || completing) return;
    setCompleting(true);
    setCompleteError(null);
    try {
      const updated = await completeAdminMatch(completeTarget.matchId, completeReason);
      showToast(
        "success",
        `Match "${completeTarget.matchId}" completed: ${updated?.result?.summary || completeReason}.`
      );
      setCompleteTarget(null);
      setCompleteConfirming(false);
      loadMatches({ page: pagination.page, silent: true });
    } catch (err) {
      setCompleteError(err.message || "Could not complete match.");
      setCompleteConfirming(false);
    } finally {
      setCompleting(false);
    }
  };

  const liveCount = matches.filter((m) => m.status === "live").length;
  const pausedCount = matches.filter((m) => m.status === "paused").length;

  return (
    <div>
      {/* Dark Forest Control Room Masthead */}
      <section className="stadium-turf text-white border-b-4 border-[#C8F169]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-10 flex flex-col md:flex-row md:items-end justify-between gap-6">
          <div>
            <div className="inline-flex items-center gap-1.5 font-display text-xs font-bold uppercase tracking-[0.2em] text-[#C8F169] mb-2">
              <Shield className="w-3.5 h-3.5" aria-hidden="true" />
              Broadcast Control Room
            </div>
            <h1 className="font-display text-4xl sm:text-5xl font-extrabold uppercase tracking-tight leading-none">
              Match Management
            </h1>
            <p className="text-sm text-[#F4F1E8]/70 mt-2">
              Create fixtures, update match records, and start or pause live ball simulation.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div
              className="hidden sm:flex items-center divide-x divide-white/15 border border-white/15 bg-[#0B1F1A]/70 text-xs uppercase tracking-wider tabular-nums"
              aria-label="Fixture counts"
            >
              <div className="px-4 py-2" title="Total matches across all pages">
                <span className="text-[#F4F1E8]/55 block text-[10px]">Total</span>
                <strong className="font-display text-xl text-white leading-none">
                  {pagination.total}
                </strong>
              </div>
              <div
                className="px-4 py-2"
                title={`Live matches on page ${pagination.page}`}
              >
                <span className="text-[#C8F169]/80 block text-[10px]">
                  Live (p.{pagination.page})
                </span>
                <strong className="font-display text-xl text-[#C8F169] leading-none">
                  {liveCount}
                </strong>
              </div>
              <div
                className="px-4 py-2"
                title={`Paused matches on page ${pagination.page}`}
              >
                <span className="text-[#FFB49F]/80 block text-[10px]">
                  Paused (p.{pagination.page})
                </span>
                <strong className="font-display text-xl text-[#FF7048] leading-none">
                  {pausedCount}
                </strong>
              </div>
            </div>

            <button
              type="button"
              onClick={() => loadMatches({ page: pagination.page, silent: true })}
              disabled={refreshing || loading}
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 border border-white/25 bg-white/5 hover:border-[#C8F169] text-xs font-bold uppercase tracking-[0.12em] text-white disabled:opacity-50 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? "animate-spin" : ""}`} />
              Sync
            </button>

            <button
              type="button"
              onClick={() => {
                setShowCreate(true);
                setCreateError(null);
              }}
              className="inline-flex items-center gap-1.5 px-5 py-2.5 bg-[#C8F169] text-[#102B24] font-display text-sm font-extrabold uppercase tracking-[0.14em] hover:bg-white transition-colors cursor-pointer"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              New Match
            </button>
          </div>
        </div>
      </section>

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-10 space-y-6">
        {feedback ? (
          <div
            role={feedback.tone === "error" ? "alert" : "status"}
            className={`border-l-4 px-4 py-3 text-xs font-semibold flex items-center justify-between gap-3 ${
              feedback.tone === "error"
                ? "border-[#FF7048] bg-[#FFF5F2] text-[#9B2C10]"
                : "border-[#245C43] bg-[#EDF4F0] text-[#102B24]"
            }`}
          >
            <span className="inline-flex items-center gap-2">
              {feedback.tone === "error" ? (
                <AlertCircle className="w-4 h-4 text-[#FF7048] shrink-0" />
              ) : (
                <CheckCircle2 className="w-4 h-4 text-[#245C43] shrink-0" />
              )}
              {feedback.message}
            </span>
            <button
              type="button"
              onClick={() => setFeedback(null)}
              className="text-[#59605A] hover:text-[#102B24] cursor-pointer"
              aria-label="Dismiss notification"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        ) : null}

        {/* Fixture Ledger Table */}
        <div className="bg-white border border-[#D5CFC0] overflow-hidden">
          <div className="px-5 py-3.5 border-b-2 border-[#102B24] flex items-center justify-between">
            <h2 className="font-display text-lg font-extrabold uppercase tracking-wide text-[#102B24]">
              Scheduled &amp; Active Fixtures ({pagination.total})
            </h2>
            <span className="text-xs font-semibold uppercase tracking-wider text-[#858B83] tabular-nums">
              Page {pagination.page} / {Math.max(1, pagination.totalPages || 1)}
            </span>
          </div>

          {loading ? (
            <div className="py-16 flex justify-center">
              <Spinner label="Loading fixtures..." />
            </div>
          ) : error ? (
            <div className="p-6">
              <StateMessage
                compact
                tone="error"
                title="Failed to load matches"
                description={error}
                action={
                  <button
                    type="button"
                    onClick={() => loadMatches({ page: 1 })}
                    className="px-5 py-2 bg-[#102B24] text-[#C8F169] font-display text-xs font-bold uppercase tracking-[0.14em] cursor-pointer"
                  >
                    Retry
                  </button>
                }
              />
            </div>
          ) : matches.length === 0 ? (
            <div className="p-6">
              <StateMessage
                compact
                title="No matches in the ledger"
                description="Click New Match to schedule the first fixture."
              />
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="font-display text-xs uppercase tracking-[0.14em] text-[#59605A] bg-[#F4F1E8] border-b border-[#D5CFC0]">
                  <tr>
                    <th className="py-3 px-4 font-bold whitespace-nowrap">Match</th>
                    <th className="py-3 px-4 font-bold whitespace-nowrap">Format</th>
                    <th className="py-3 px-4 font-bold whitespace-nowrap">Status</th>
                    <th className="py-3 px-4 font-bold text-right whitespace-nowrap">Score</th>
                    <th className="py-3 px-4 font-bold text-right whitespace-nowrap">Seq</th>
                    <th className="py-3 px-4 font-bold text-right whitespace-nowrap">Controls</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E9E4D7]">
                  {matches.map((match) => {
                    const busy = actionBusyId === match.matchId;
                    const isCompleted = match.status === "completed";
                    const isArchived = match.status === "archived";
                    const isLive = match.status === "live";
                    const isTest = match.format === "Test";
                    const currentInn = match.currentInnings || 1;
                    const declarations = Array.isArray(match.testState?.declarations)
                      ? match.testState.declarations
                      : [];
                    const currentAlreadyDeclared = declarations.some(
                      (d) => d && d.innings === currentInn
                    );
                    const canDeclare =
                      isTest &&
                      (match.status === "live" || match.status === "paused") &&
                      match.inningsStatus !== "completed" &&
                      !currentAlreadyDeclared;
                    const fo = match.testState?.followOn;
                    const canDecideFollowOn =
                      isTest &&
                      (match.status === "live" || match.status === "paused") &&
                      Boolean(fo?.eligible) &&
                      !fo?.decision &&
                      ((currentInn === 2 && match.inningsStatus === "completed") ||
                        (currentInn === 3 &&
                          (match.legalBalls || 0) === 0 &&
                          (match.runs || 0) === 0 &&
                          (match.wickets || 0) === 0));
                    const canCompleteTest = isTest && !isCompleted && !isArchived;
                    const canRecordToss =
                      match.status === "scheduled" &&
                      (match.lastBallSeq || 0) === 0 &&
                      (match.legalBalls || 0) === 0;
                    const missingRequiredToss =
                      Boolean(match.tossRequired) && !match.toss?.winner && canRecordToss;
                    return (
                      <tr
                        key={match.matchId}
                        className="hover:bg-[#F4F1E8]/55 transition-colors"
                      >
                        <td className="py-4 px-4">
                          <div className="flex items-center gap-2">
                            <span className="font-display text-lg font-extrabold uppercase text-[#102B24] leading-tight">
                              {match.title}
                            </span>
                            <Link
                              to={`/match/${match.matchId}`}
                              className="text-[#858B83] hover:text-[#245C43] transition-colors"
                              title="Open Match Centre"
                            >
                              <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                            </Link>
                          </div>
                          <p className="text-xs text-[#858B83] mt-0.5">
                            <span className="font-mono text-[#59605A]">{match.matchId}</span>
                            {" · "}
                            {match.venue}
                          </p>
                          <p
                            className={`text-[11px] mt-0.5 ${
                              missingRequiredToss
                                ? "text-[#B83B17] font-semibold"
                                : "text-[#59605A]"
                            }`}
                          >
                            {missingRequiredToss
                              ? "Toss pending — record toss before starting simulation."
                              : formatTossSummary(match)}
                          </p>
                          {isTest && declarations.length > 0 ? (
                            <p className="text-[11px] mt-0.5 text-[#245C43] font-medium">
                              Declared:{" "}
                              {declarations
                                .map((d) => `Inn ${d.innings} (${d.team} ${d.runs}/${d.wickets}d)`)
                                .join(" · ")}
                            </p>
                          ) : null}
                          {isTest && fo?.decision ? (
                            <p className="text-[11px] mt-0.5 text-[#245C43] font-medium">
                              Follow-on {fo.enforced ? "enforced" : "declined"} (lead {fo.lead} runs)
                            </p>
                          ) : isTest && fo?.eligible && !fo?.decision && !isCompleted && !isArchived ? (
                            <p className="text-[11px] mt-0.5 text-[#B83B17] font-semibold">
                              Follow-on available (lead {fo.lead} / threshold {fo.threshold})
                            </p>
                          ) : null}
                          {isCompleted && match.result?.summary ? (
                            <p className="text-[11px] mt-0.5 font-bold text-[#102B24]">
                              Result: {match.result.summary}
                            </p>
                          ) : null}
                        </td>
                        <td className="py-4 px-4">
                          <span className="px-2 py-0.5 bg-[#E9E4D7] font-display text-xs font-bold uppercase tracking-[0.12em] text-[#245C43]">
                            {match.format}
                          </span>
                        </td>
                        <td className="py-4 px-4">
                          <StatusBadge status={match.status} size="xs" variant="light" />
                        </td>
                        <td className="py-4 px-4 text-right tabular-nums whitespace-nowrap">
                          <span className="font-display text-2xl font-extrabold text-[#102B24] leading-none">
                            {match.runs ?? 0}
                            <span className="text-[#FF7048]">/</span>
                            {match.wickets ?? 0}
                          </span>
                          <span className="block text-[11px] font-semibold text-[#858B83]">
                            {formatOvers(match.legalBalls)} ov
                          </span>
                        </td>
                        <td className="py-4 px-4 text-right font-mono text-xs text-[#59605A] tabular-nums">
                          {match.lastBallSeq ?? 0}
                        </td>
                        <td className="py-4 px-4">
                          <div className="flex items-center justify-end gap-1.5 whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => openTossModal(match)}
                              disabled={busy || !canRecordToss}
                              title={
                                canRecordToss
                                  ? match.toss?.winner
                                    ? "Update toss before match starts"
                                    : "Record toss"
                                  : "Toss cannot be changed after match starts"
                              }
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-[#245C43]/50 bg-[#EDF4F0] hover:border-[#102B24] font-display text-xs font-bold uppercase tracking-[0.1em] text-[#102B24] disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
                            >
                              <Coins className="w-3.5 h-3.5" aria-hidden="true" />
                              Toss
                            </button>

                            <button
                              type="button"
                              onClick={() => openEditModal(match)}
                              disabled={busy}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-[#D5CFC0] bg-white hover:border-[#102B24] font-display text-xs font-bold uppercase tracking-[0.1em] text-[#102B24] disabled:opacity-50 cursor-pointer"
                            >
                              <Edit3 className="w-3.5 h-3.5" aria-hidden="true" />
                              Edit
                            </button>

                            <button
                              type="button"
                              onClick={() => handleStartSim(match.matchId)}
                              disabled={busy || isCompleted || isArchived}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-[#102B24] hover:bg-[#245C43] font-display text-xs font-bold uppercase tracking-[0.1em] text-[#C8F169] disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
                            >
                              <Play className="w-3 h-3" aria-hidden="true" />
                              Start
                            </button>

                            <button
                              type="button"
                              onClick={() => handleStopSim(match.matchId)}
                              disabled={busy || isCompleted || isArchived}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-[#FF7048] text-[#B83B17] hover:bg-[#FF7048] hover:text-white font-display text-xs font-bold uppercase tracking-[0.1em] disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
                            >
                              <Square className="w-3 h-3" aria-hidden="true" />
                              Stop
                            </button>

                            {canDeclare ? (
                              <button
                                type="button"
                                onClick={() => openDeclareModal(match)}
                                disabled={busy}
                                title={`Declare innings ${currentInn}`}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-[#245C43] bg-[#EDF4F0] hover:bg-[#245C43] hover:text-white font-display text-xs font-bold uppercase tracking-[0.1em] text-[#102B24] disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
                              >
                                <Flag className="w-3 h-3" aria-hidden="true" />
                                Declare
                              </button>
                            ) : null}

                            {canDecideFollowOn ? (
                              <button
                                type="button"
                                onClick={() => openFollowOnModal(match)}
                                disabled={busy}
                                title={`Decide follow-on (lead ${fo.lead} runs, threshold ${fo.threshold})`}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-[#C8F169] border border-[#102B24] hover:bg-[#102B24] hover:text-[#C8F169] font-display text-xs font-bold uppercase tracking-[0.1em] text-[#102B24] disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
                              >
                                <Scale className="w-3 h-3" aria-hidden="true" />
                                Follow-On
                              </button>
                            ) : null}

                            {canCompleteTest ? (
                              <button
                                type="button"
                                onClick={() => openCompleteModal(match)}
                                disabled={busy}
                                title="Complete Test match (duration expired or abandoned)"
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-[#102B24] bg-white hover:bg-[#102B24] hover:text-white font-display text-xs font-bold uppercase tracking-[0.1em] text-[#102B24] disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
                              >
                                <CheckSquare className="w-3 h-3" aria-hidden="true" />
                                Complete
                              </button>
                            ) : null}

                            <button
                              type="button"
                              onClick={() => {
                                setArchiveError(null);
                                setArchivingTarget(match);
                              }}
                              disabled={busy || isLive || isArchived}
                              title={
                                isLive
                                  ? "Stop live simulation before archiving"
                                  : isArchived
                                  ? "Already archived"
                                  : "Archive match (retains all history)"
                              }
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-[#C7C0B0] text-[#59605A] hover:border-[#102B24] hover:text-[#102B24] font-display text-xs font-bold uppercase tracking-[0.1em] disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
                            >
                              <Archive className="w-3 h-3" aria-hidden="true" />
                              Archive
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {pagination.totalPages > 1 ? (
            <div className="px-5 py-3.5 border-t border-[#D5CFC0] bg-[#F4F1E8] flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={pagination.page <= 1 || loading}
                onClick={() => loadMatches({ page: pagination.page - 1 })}
                className="px-3.5 py-1.5 border border-[#102B24] bg-white font-display text-xs font-bold uppercase tracking-[0.12em] text-[#102B24] disabled:opacity-40 cursor-pointer"
              >
                Prev
              </button>
              <button
                type="button"
                disabled={pagination.page >= pagination.totalPages || loading}
                onClick={() => loadMatches({ page: pagination.page + 1 })}
                className="px-3.5 py-1.5 border border-[#102B24] bg-white font-display text-xs font-bold uppercase tracking-[0.12em] text-[#102B24] disabled:opacity-40 cursor-pointer"
              >
                Next
              </button>
            </div>
          ) : null}
        </div>
      </div>

      {/* Create Match Modal */}
      {showCreate ? (
        <div
          className="fixed inset-0 z-50 bg-[#102B24]/75 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="create-match-title"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget && !creating) setShowCreate(false);
          }}
        >
          <div
            ref={createModalRef}
            className="w-full max-w-lg border-2 border-[#102B24] bg-white max-h-[90vh] overflow-y-auto"
          >
            <div className="px-6 py-4 bg-[#102B24] flex items-center justify-between">
              <h2
                id="create-match-title"
                className="font-display text-xl font-extrabold uppercase tracking-wide text-white"
              >
                Create New Match
              </h2>
              <button
                type="button"
                onClick={() => setShowCreate(false)}
                className="text-[#F4F1E8]/70 hover:text-[#C8F169] cursor-pointer"
                aria-label="Close modal"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreateSubmit} className="p-6 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label
                    htmlFor="c-matchId"
                    className="block font-display text-xs font-bold uppercase tracking-[0.12em] text-[#59605A] mb-1"
                  >
                    Match ID *
                  </label>
                  <input
                    id="c-matchId"
                    type="text"
                    required
                    maxLength={64}
                    value={createForm.matchId}
                    onChange={(e) => setCreateForm((f) => ({ ...f, matchId: e.target.value }))}
                    placeholder="ind-vs-aus-t20"
                    className="w-full border border-[#D5CFC0] bg-[#F4F1E8]/40 px-3 py-2 text-sm text-[#202522] focus:border-[#102B24] focus:bg-white focus:outline-none"
                  />
                </div>
                <div>
                  <label
                    htmlFor="c-format"
                    className="block font-display text-xs font-bold uppercase tracking-[0.12em] text-[#59605A] mb-1"
                  >
                    Format *
                  </label>
                  <select
                    id="c-format"
                    value={createForm.format}
                    onChange={(e) => setCreateForm((f) => ({ ...f, format: e.target.value }))}
                    className="w-full border border-[#D5CFC0] bg-[#F4F1E8]/40 px-3 py-2 text-sm text-[#202522] focus:border-[#102B24] focus:bg-white focus:outline-none"
                  >
                    {FORMAT_OPTIONS.map((fmt) => (
                      <option key={fmt} value={fmt}>
                        {fmt}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label
                  htmlFor="c-title"
                  className="block font-display text-xs font-bold uppercase tracking-[0.12em] text-[#59605A] mb-1"
                >
                  Title (optional)
                </label>
                <input
                  id="c-title"
                  type="text"
                  maxLength={120}
                  value={createForm.title}
                  onChange={(e) => setCreateForm((f) => ({ ...f, title: e.target.value }))}
                  placeholder="India vs Australia - 1st T20I"
                  className="w-full border border-[#D5CFC0] bg-[#F4F1E8]/40 px-3 py-2 text-sm text-[#202522] focus:border-[#102B24] focus:bg-white focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label
                    htmlFor="c-teamA"
                    className="block font-display text-xs font-bold uppercase tracking-[0.12em] text-[#59605A] mb-1"
                  >
                    Team A *
                  </label>
                  <input
                    id="c-teamA"
                    type="text"
                    required
                    maxLength={80}
                    value={createForm.teamA}
                    onChange={(e) => setCreateForm((f) => ({ ...f, teamA: e.target.value }))}
                    placeholder="India"
                    className="w-full border border-[#D5CFC0] bg-[#F4F1E8]/40 px-3 py-2 text-sm text-[#202522] focus:border-[#102B24] focus:bg-white focus:outline-none"
                  />
                </div>
                <div>
                  <label
                    htmlFor="c-teamB"
                    className="block font-display text-xs font-bold uppercase tracking-[0.12em] text-[#59605A] mb-1"
                  >
                    Team B *
                  </label>
                  <input
                    id="c-teamB"
                    type="text"
                    required
                    maxLength={80}
                    value={createForm.teamB}
                    onChange={(e) => setCreateForm((f) => ({ ...f, teamB: e.target.value }))}
                    placeholder="Australia"
                    className="w-full border border-[#D5CFC0] bg-[#F4F1E8]/40 px-3 py-2 text-sm text-[#202522] focus:border-[#102B24] focus:bg-white focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label
                    htmlFor="c-venue"
                    className="block font-display text-xs font-bold uppercase tracking-[0.12em] text-[#59605A] mb-1"
                  >
                    Venue *
                  </label>
                  <input
                    id="c-venue"
                    type="text"
                    required
                    maxLength={160}
                    value={createForm.venue}
                    onChange={(e) => setCreateForm((f) => ({ ...f, venue: e.target.value }))}
                    placeholder="Wankhede Stadium, Mumbai"
                    className="w-full border border-[#D5CFC0] bg-[#F4F1E8]/40 px-3 py-2 text-sm text-[#202522] focus:border-[#102B24] focus:bg-white focus:outline-none"
                  />
                </div>
                <div>
                  <label
                    htmlFor="c-status"
                    className="block font-display text-xs font-bold uppercase tracking-[0.12em] text-[#59605A] mb-1"
                  >
                    Initial Status *
                  </label>
                  <select
                    id="c-status"
                    value={createForm.status}
                    onChange={(e) => setCreateForm((f) => ({ ...f, status: e.target.value }))}
                    className="w-full border border-[#D5CFC0] bg-[#F4F1E8]/40 px-3 py-2 text-sm text-[#202522] focus:border-[#102B24] focus:bg-white focus:outline-none capitalize"
                  >
                    {CREATE_STATUS_OPTIONS.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label
                  htmlFor="c-metadata"
                  className="block font-display text-xs font-bold uppercase tracking-[0.12em] text-[#59605A] mb-1"
                >
                  Metadata JSON (optional)
                </label>
                <textarea
                  id="c-metadata"
                  rows={2}
                  value={createForm.metadataText}
                  onChange={(e) => setCreateForm((f) => ({ ...f, metadataText: e.target.value }))}
                  placeholder='{"series":"Test Trophy"}'
                  className="w-full border border-[#D5CFC0] bg-[#F4F1E8]/40 px-3 py-2 font-mono text-xs text-[#202522] focus:border-[#102B24] focus:bg-white focus:outline-none"
                />
              </div>

              {createError ? (
                <div
                  role="alert"
                  className="border-l-4 border-[#FF7048] bg-[#FFF5F2] px-3 py-2.5 text-xs text-[#9B2C10]"
                >
                  {createError}
                </div>
              ) : null}

              <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-[#E9E4D7]">
                <button
                  type="button"
                  onClick={() => setShowCreate(false)}
                  className="px-4 py-2 border border-[#D5CFC0] font-display text-xs font-bold uppercase tracking-[0.12em] text-[#59605A] hover:border-[#102B24] hover:text-[#102B24] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={creating}
                  className="px-6 py-2 bg-[#102B24] text-[#C8F169] font-display text-xs font-extrabold uppercase tracking-[0.14em] hover:bg-[#245C43] disabled:opacity-50 cursor-pointer"
                >
                  {creating ? "Creating..." : "Create Match"}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {/* Edit Match Modal */}
      {editingMatch ? (
        <div
          className="fixed inset-0 z-50 bg-[#102B24]/75 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="edit-match-title"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget && !savingEdit) setEditingMatch(null);
          }}
        >
          <div
            ref={editModalRef}
            className="w-full max-w-lg border-2 border-[#102B24] bg-white max-h-[90vh] overflow-y-auto"
          >
            <div className="px-6 py-4 bg-[#102B24] flex items-center justify-between">
              <div>
                <h2
                  id="edit-match-title"
                  className="font-display text-xl font-extrabold uppercase tracking-wide text-white"
                >
                  Edit Match
                </h2>
                <p className="font-mono text-xs text-[#C8F169]">{editingMatch.matchId}</p>
              </div>
              <button
                type="button"
                onClick={() => setEditingMatch(null)}
                className="text-[#F4F1E8]/70 hover:text-[#C8F169] cursor-pointer"
                aria-label="Close modal"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleEditSubmit} className="p-6 space-y-4">
              <div>
                <label
                  htmlFor="e-title"
                  className="block font-display text-xs font-bold uppercase tracking-[0.12em] text-[#59605A] mb-1"
                >
                  Title
                </label>
                <input
                  id="e-title"
                  type="text"
                  required
                  maxLength={120}
                  value={editForm.title}
                  onChange={(e) => setEditForm((f) => ({ ...f, title: e.target.value }))}
                  className="w-full border border-[#D5CFC0] bg-[#F4F1E8]/40 px-3 py-2 text-sm text-[#202522] focus:border-[#102B24] focus:bg-white focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label
                    htmlFor="e-teamA"
                    className="block font-display text-xs font-bold uppercase tracking-[0.12em] text-[#59605A] mb-1"
                  >
                    Team A
                  </label>
                  <input
                    id="e-teamA"
                    type="text"
                    required
                    maxLength={80}
                    value={editForm.teamA}
                    onChange={(e) => setEditForm((f) => ({ ...f, teamA: e.target.value }))}
                    className="w-full border border-[#D5CFC0] bg-[#F4F1E8]/40 px-3 py-2 text-sm text-[#202522] focus:border-[#102B24] focus:bg-white focus:outline-none"
                  />
                </div>
                <div>
                  <label
                    htmlFor="e-teamB"
                    className="block font-display text-xs font-bold uppercase tracking-[0.12em] text-[#59605A] mb-1"
                  >
                    Team B
                  </label>
                  <input
                    id="e-teamB"
                    type="text"
                    required
                    maxLength={80}
                    value={editForm.teamB}
                    onChange={(e) => setEditForm((f) => ({ ...f, teamB: e.target.value }))}
                    className="w-full border border-[#D5CFC0] bg-[#F4F1E8]/40 px-3 py-2 text-sm text-[#202522] focus:border-[#102B24] focus:bg-white focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label
                    htmlFor="e-venue"
                    className="block font-display text-xs font-bold uppercase tracking-[0.12em] text-[#59605A] mb-1"
                  >
                    Venue
                  </label>
                  <input
                    id="e-venue"
                    type="text"
                    required
                    maxLength={160}
                    value={editForm.venue}
                    onChange={(e) => setEditForm((f) => ({ ...f, venue: e.target.value }))}
                    className="w-full border border-[#D5CFC0] bg-[#F4F1E8]/40 px-3 py-2 text-sm text-[#202522] focus:border-[#102B24] focus:bg-white focus:outline-none"
                  />
                </div>
                <div>
                  <label
                    htmlFor="e-format"
                    className="block font-display text-xs font-bold uppercase tracking-[0.12em] text-[#59605A] mb-1"
                  >
                    Format
                  </label>
                  <select
                    id="e-format"
                    value={editForm.format}
                    onChange={(e) => setEditForm((f) => ({ ...f, format: e.target.value }))}
                    className="w-full border border-[#D5CFC0] bg-[#F4F1E8]/40 px-3 py-2 text-sm text-[#202522] focus:border-[#102B24] focus:bg-white focus:outline-none"
                  >
                    {FORMAT_OPTIONS.map((fmt) => (
                      <option key={fmt} value={fmt}>
                        {fmt}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label
                  htmlFor="e-metadata"
                  className="block font-display text-xs font-bold uppercase tracking-[0.12em] text-[#59605A] mb-1"
                >
                  Metadata JSON (optional)
                </label>
                <textarea
                  id="e-metadata"
                  rows={2}
                  value={editForm.metadataText}
                  onChange={(e) => setEditForm((f) => ({ ...f, metadataText: e.target.value }))}
                  placeholder='{"series":"Test Trophy"}'
                  className="w-full border border-[#D5CFC0] bg-[#F4F1E8]/40 px-3 py-2 font-mono text-xs text-[#202522] focus:border-[#102B24] focus:bg-white focus:outline-none"
                />
              </div>

              <p className="text-[11px] text-[#858B83]">
                Status transitions are managed through Start / Stop simulation controls per backend API rules.
              </p>

              {editError ? (
                <div
                  role="alert"
                  className="border-l-4 border-[#FF7048] bg-[#FFF5F2] px-3 py-2.5 text-xs text-[#9B2C10]"
                >
                  {editError}
                </div>
              ) : null}

              <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-[#E9E4D7]">
                <button
                  type="button"
                  onClick={() => setEditingMatch(null)}
                  className="px-4 py-2 border border-[#D5CFC0] font-display text-xs font-bold uppercase tracking-[0.12em] text-[#59605A] hover:border-[#102B24] hover:text-[#102B24] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingEdit}
                  className="px-6 py-2 bg-[#102B24] text-[#C8F169] font-display text-xs font-extrabold uppercase tracking-[0.14em] hover:bg-[#245C43] disabled:opacity-50 cursor-pointer"
                >
                  {savingEdit ? "Saving..." : "Save Changes"}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {/* Record Toss Modal */}
      {tossTarget ? (
        <div
          className="fixed inset-0 z-50 bg-[#102B24]/75 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="record-toss-title"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget && !savingToss) setTossTarget(null);
          }}
        >
          <div
            ref={tossModalRef}
            className="w-full max-w-md border-2 border-[#102B24] bg-white"
          >
            <div className="px-6 py-4 bg-[#102B24] flex items-center justify-between">
              <div>
                <h2
                  id="record-toss-title"
                  className="font-display text-xl font-extrabold uppercase tracking-wide text-white"
                >
                  Record Match Toss
                </h2>
                <p className="font-mono text-xs text-[#C8F169]">{tossTarget.matchId}</p>
              </div>
              <button
                type="button"
                onClick={() => !savingToss && setTossTarget(null)}
                className="text-[#F4F1E8]/70 hover:text-[#C8F169] cursor-pointer"
                aria-label="Close modal"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-4">
              {!tossConfirming ? (
                <>
                  <div>
                    <label
                      htmlFor="toss-winner"
                      className="block font-display text-xs font-bold uppercase tracking-[0.12em] text-[#59605A] mb-1.5"
                    >
                      Toss Winner
                    </label>
                    <select
                      id="toss-winner"
                      value={tossForm.winner}
                      onChange={(e) =>
                        setTossForm((f) => ({ ...f, winner: e.target.value }))
                      }
                      className="w-full border border-[#D5CFC0] bg-[#F4F1E8]/40 px-3 py-2 text-sm text-[#202522] focus:border-[#102B24] focus:bg-white focus:outline-none"
                    >
                      <option value="">Select toss winner</option>
                      <option value={tossTarget.teamA}>{tossTarget.teamA}</option>
                      <option value={tossTarget.teamB}>{tossTarget.teamB}</option>
                    </select>
                  </div>

                  <div>
                    <span className="block font-display text-xs font-bold uppercase tracking-[0.12em] text-[#59605A] mb-1.5">
                      Decision
                    </span>
                    <div className="grid grid-cols-2 gap-2.5">
                      {[
                        { value: "bat", label: "Elect to Bat" },
                        { value: "bowl", label: "Elect to Bowl" },
                      ].map((opt) => (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() =>
                            setTossForm((f) => ({ ...f, decision: opt.value }))
                          }
                          className={`px-3 py-2.5 border-2 font-display text-xs font-extrabold uppercase tracking-[0.12em] cursor-pointer transition-colors ${
                            tossForm.decision === opt.value
                              ? "border-[#102B24] bg-[#C8F169] text-[#102B24]"
                              : "border-[#D5CFC0] bg-white text-[#59605A] hover:border-[#102B24]"
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {(() => {
                    const first = resolveBattingFirstFromToss({
                      teamA: tossTarget.teamA,
                      teamB: tossTarget.teamB,
                      winner: tossForm.winner,
                      decision: tossForm.decision,
                    });
                    if (!first) return null;
                    const second =
                      first === tossTarget.teamA ? tossTarget.teamB : tossTarget.teamA;
                    return (
                      <div className="border-l-4 border-[#245C43] bg-[#EDF4F0] px-3 py-2.5 text-xs text-[#102B24]">
                        <strong>{tossForm.winner}</strong> won and elected to{" "}
                        <strong>{tossForm.decision}</strong>.
                        <span className="block mt-1 text-[#59605A]">
                          Innings 1: <strong>{first}</strong> bats first · Innings 2:{" "}
                          <strong>{second}</strong> bats second.
                        </span>
                      </div>
                    );
                  })()}
                </>
              ) : (
                <div className="border-l-4 border-[#FF7048] bg-[#FFF5F2] px-4 py-3 text-sm text-[#102B24] space-y-1.5">
                  <p className="font-display text-xs font-extrabold uppercase tracking-[0.14em] text-[#B83B17]">
                    Confirm Toss Result
                  </p>
                  <p>
                    <strong>{tossForm.winner}</strong> won the toss and elected to{" "}
                    <strong>{tossForm.decision}</strong>.
                  </p>
                  <p className="text-xs text-[#59605A]">
                    Once simulation starts, the toss cannot be changed.
                  </p>
                </div>
              )}

              {tossError ? (
                <div
                  role="alert"
                  className="border-l-4 border-[#FF7048] bg-[#FFF5F2] px-3 py-2.5 text-xs text-[#9B2C10]"
                >
                  {tossError}
                </div>
              ) : null}

              <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-[#E9E4D7]">
                <button
                  type="button"
                  onClick={() => {
                    if (tossConfirming) setTossConfirming(false);
                    else setTossTarget(null);
                  }}
                  disabled={savingToss}
                  className="px-4 py-2 border border-[#D5CFC0] font-display text-xs font-bold uppercase tracking-[0.12em] text-[#59605A] hover:border-[#102B24] hover:text-[#102B24] cursor-pointer"
                >
                  {tossConfirming ? "Back" : "Cancel"}
                </button>
                {!tossConfirming ? (
                  <button
                    type="button"
                    onClick={() => {
                      setTossError(null);
                      if (!tossForm.winner) {
                        setTossError("Please select a toss winner.");
                        return;
                      }
                      setTossConfirming(true);
                    }}
                    className="px-5 py-2 bg-[#102B24] text-[#C8F169] font-display text-xs font-extrabold uppercase tracking-[0.14em] hover:bg-[#245C43] cursor-pointer"
                  >
                    Continue
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handleTossSave}
                    disabled={savingToss}
                    className="px-5 py-2 bg-[#102B24] text-[#C8F169] font-display text-xs font-extrabold uppercase tracking-[0.14em] hover:bg-[#245C43] disabled:opacity-50 cursor-pointer"
                  >
                    {savingToss ? "Saving..." : "Confirm Toss"}
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {/* Declare Innings Confirmation Modal */}
      {declareTarget ? (
        <div
          className="fixed inset-0 z-50 bg-[#102B24]/75 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="declare-innings-title"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget && !declaring) setDeclareTarget(null);
          }}
        >
          <div
            ref={declareModalRef}
            className="w-full max-w-md border-2 border-[#102B24] bg-white"
          >
            <div className="px-6 py-4 bg-[#102B24] flex items-center justify-between">
              <div>
                <h2
                  id="declare-innings-title"
                  className="font-display text-xl font-extrabold uppercase tracking-wide text-white"
                >
                  Declare Innings
                </h2>
                <p className="font-mono text-xs text-[#C8F169]">{declareTarget.matchId}</p>
              </div>
              <button
                type="button"
                onClick={() => !declaring && setDeclareTarget(null)}
                className="text-[#F4F1E8]/70 hover:text-[#C8F169] cursor-pointer"
                aria-label="Close modal"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-4">
              <p className="text-sm text-[#202522] leading-relaxed">
                Declare{" "}
                <strong>
                  Innings {declareTarget.currentInnings || 1} (
                  {declareTarget.battingTeam || declareTarget.teamA}{" "}
                  {declareTarget.runs ?? 0}/{declareTarget.wickets ?? 0})
                </strong>{" "}
                for <span className="font-semibold">{declareTarget.title}</span>?
              </p>
              <p className="text-xs text-[#59605A] border-l-4 border-[#245C43] bg-[#EDF4F0] px-3 py-2.5">
                All recorded runs, wickets, and deliveries are preserved. Play stops for this innings immediately and advances to the next innings (or finishes the match if eligible).
              </p>

              {declareError ? (
                <div
                  role="alert"
                  className="border-l-4 border-[#FF7048] bg-[#FFF5F2] px-3 py-2.5 text-xs text-[#9B2C10]"
                >
                  {declareError}
                </div>
              ) : null}

              <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-[#E9E4D7]">
                <button
                  type="button"
                  onClick={() => setDeclareTarget(null)}
                  disabled={declaring}
                  className="px-4 py-2 border border-[#D5CFC0] font-display text-xs font-bold uppercase tracking-[0.12em] text-[#59605A] hover:border-[#102B24] hover:text-[#102B24] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleConfirmDeclare}
                  disabled={declaring}
                  className="px-5 py-2 bg-[#102B24] text-[#C8F169] font-display text-xs font-extrabold uppercase tracking-[0.14em] hover:bg-[#245C43] disabled:opacity-50 cursor-pointer"
                >
                  {declaring ? "Declaring..." : "Confirm Declaration"}
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {/* Follow-On Decision Modal */}
      {followOnTarget ? (
        <div
          className="fixed inset-0 z-50 bg-[#102B24]/75 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="follow-on-title"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget && !savingFollowOn) setFollowOnTarget(null);
          }}
        >
          <div
            ref={followOnModalRef}
            className="w-full max-w-md border-2 border-[#102B24] bg-white"
          >
            <div className="px-6 py-4 bg-[#102B24] flex items-center justify-between">
              <div>
                <h2
                  id="follow-on-title"
                  className="font-display text-xl font-extrabold uppercase tracking-wide text-white"
                >
                  Follow-On Decision
                </h2>
                <p className="font-mono text-xs text-[#C8F169]">{followOnTarget.matchId}</p>
              </div>
              <button
                type="button"
                onClick={() => !savingFollowOn && setFollowOnTarget(null)}
                className="text-[#F4F1E8]/70 hover:text-[#C8F169] cursor-pointer"
                aria-label="Close modal"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-4">
              <div className="border-l-4 border-[#245C43] bg-[#EDF4F0] px-3 py-2.5 text-xs text-[#102B24] space-y-1">
                <p>
                  First-innings lead:{" "}
                  <strong className="tabular-nums">
                    {followOnTarget.testState?.followOn?.lead ?? 0} runs
                  </strong>{" "}
                  (threshold{" "}
                  <strong className="tabular-nums">
                    {followOnTarget.testState?.followOn?.threshold ?? 200}
                  </strong>
                  )
                </p>
                {followOnTarget.testState?.followOn?.offeredTo ? (
                  <p className="text-[#59605A]">
                    Decision offered to{" "}
                    <strong>{followOnTarget.testState.followOn.offeredTo}</strong>.
                  </p>
                ) : null}
              </div>

              {!followOnConfirming ? (
                <div className="grid grid-cols-2 gap-2.5">
                  {[
                    {
                      value: "enforce",
                      label: "Enforce",
                      desc: `${followOnTarget.testState?.followOn?.battingSecondTeam || "Team B"} bats again in Inn 3.`,
                    },
                    {
                      value: "decline",
                      label: "Decline",
                      desc: `${followOnTarget.testState?.followOn?.offeredTo || "Team A"} bats normally in Inn 3.`,
                    },
                  ].map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setFollowOnDecision(opt.value)}
                      className={`p-3 border-2 text-left cursor-pointer transition-colors ${
                        followOnDecision === opt.value
                          ? "border-[#102B24] bg-[#C8F169] text-[#102B24]"
                          : "border-[#D5CFC0] bg-white text-[#59605A] hover:border-[#102B24]"
                      }`}
                    >
                      <span className="block font-display text-sm font-extrabold uppercase tracking-[0.12em]">
                        {opt.label}
                      </span>
                      <span className="block text-[11px] mt-1 leading-snug opacity-85">
                        {opt.desc}
                      </span>
                    </button>
                  ))}
                </div>
              ) : (
                <div className="border-l-4 border-[#FF7048] bg-[#FFF5F2] px-4 py-3 text-sm text-[#102B24] space-y-1">
                  <p className="font-display text-xs font-extrabold uppercase tracking-[0.14em] text-[#B83B17]">
                    Confirm Follow-On Decision
                  </p>
                  <p>
                    You are about to{" "}
                    <strong>
                      {followOnDecision === "enforce" ? "ENFORCE" : "DECLINE"}
                    </strong>{" "}
                    the follow-on for <strong>{followOnTarget.matchId}</strong>.
                  </p>
                  <p className="text-xs text-[#59605A]">
                    This decision cannot be changed once recorded.
                  </p>
                </div>
              )}

              {followOnError ? (
                <div
                  role="alert"
                  className="border-l-4 border-[#FF7048] bg-[#FFF5F2] px-3 py-2.5 text-xs text-[#9B2C10]"
                >
                  {followOnError}
                </div>
              ) : null}

              <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-[#E9E4D7]">
                <button
                  type="button"
                  onClick={() => {
                    if (followOnConfirming) setFollowOnConfirming(false);
                    else setFollowOnTarget(null);
                  }}
                  disabled={savingFollowOn}
                  className="px-4 py-2 border border-[#D5CFC0] font-display text-xs font-bold uppercase tracking-[0.12em] text-[#59605A] hover:border-[#102B24] hover:text-[#102B24] cursor-pointer"
                >
                  {followOnConfirming ? "Back" : "Cancel"}
                </button>
                {!followOnConfirming ? (
                  <button
                    type="button"
                    onClick={() => {
                      setFollowOnError(null);
                      setFollowOnConfirming(true);
                    }}
                    className="px-5 py-2 bg-[#102B24] text-[#C8F169] font-display text-xs font-extrabold uppercase tracking-[0.14em] hover:bg-[#245C43] cursor-pointer"
                  >
                    Continue
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handleConfirmFollowOn}
                    disabled={savingFollowOn}
                    className="px-5 py-2 bg-[#102B24] text-[#C8F169] font-display text-xs font-extrabold uppercase tracking-[0.14em] hover:bg-[#245C43] disabled:opacity-50 cursor-pointer"
                  >
                    {savingFollowOn ? "Saving..." : "Confirm Decision"}
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {/* Complete Test Match Modal */}
      {completeTarget ? (
        <div
          className="fixed inset-0 z-50 bg-[#102B24]/75 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="complete-match-title"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget && !completing) setCompleteTarget(null);
          }}
        >
          <div
            ref={completeModalRef}
            className="w-full max-w-md border-2 border-[#102B24] bg-white"
          >
            <div className="px-6 py-4 bg-[#102B24] flex items-center justify-between">
              <div>
                <h2
                  id="complete-match-title"
                  className="font-display text-xl font-extrabold uppercase tracking-wide text-white"
                >
                  Complete Test Match
                </h2>
                <p className="font-mono text-xs text-[#C8F169]">{completeTarget.matchId}</p>
              </div>
              <button
                type="button"
                onClick={() => !completing && setCompleteTarget(null)}
                className="text-[#F4F1E8]/70 hover:text-[#C8F169] cursor-pointer"
                aria-label="Close modal"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-4">
              {!completeConfirming ? (
                <div className="space-y-2.5">
                  <span className="block font-display text-xs font-bold uppercase tracking-[0.12em] text-[#59605A]">
                    Completion Reason
                  </span>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {[
                      {
                        value: "duration_expired",
                        label: "Duration Expired",
                        desc: "Finalizes match as draw or result based on recorded innings.",
                        disabled: completeTarget.status === "scheduled",
                      },
                      {
                        value: "abandoned",
                        label: "Abandoned",
                        desc: "Marks match complete with No Result.",
                        disabled: false,
                      },
                    ].map((opt) => (
                      <button
                        key={opt.value}
                        type="button"
                        disabled={opt.disabled}
                        onClick={() => setCompleteReason(opt.value)}
                        className={`p-3 border-2 text-left cursor-pointer transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
                          completeReason === opt.value
                            ? "border-[#102B24] bg-[#C8F169] text-[#102B24]"
                            : "border-[#D5CFC0] bg-white text-[#59605A] hover:border-[#102B24]"
                        }`}
                      >
                        <span className="block font-display text-xs font-extrabold uppercase tracking-[0.12em]">
                          {opt.label}
                        </span>
                        <span className="block text-[11px] mt-1 leading-snug opacity-85">
                          {opt.desc}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="border-l-4 border-[#FF7048] bg-[#FFF5F2] px-4 py-3 text-sm text-[#102B24] space-y-1">
                  <p className="font-display text-xs font-extrabold uppercase tracking-[0.14em] text-[#B83B17]">
                    Confirm Match Completion
                  </p>
                  <p>
                    Complete <strong>{completeTarget.title}</strong> as{" "}
                    <strong>
                      {completeReason === "duration_expired"
                        ? "Duration Expired"
                        : "Abandoned (No Result)"}
                    </strong>
                    ?
                  </p>
                  <p className="text-xs text-[#59605A]">
                    Simulation stops immediately and further deliveries or conflicting edits are blocked.
                  </p>
                </div>
              )}

              {completeError ? (
                <div
                  role="alert"
                  className="border-l-4 border-[#FF7048] bg-[#FFF5F2] px-3 py-2.5 text-xs text-[#9B2C10]"
                >
                  {completeError}
                </div>
              ) : null}

              <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-[#E9E4D7]">
                <button
                  type="button"
                  onClick={() => {
                    if (completeConfirming) setCompleteConfirming(false);
                    else setCompleteTarget(null);
                  }}
                  disabled={completing}
                  className="px-4 py-2 border border-[#D5CFC0] font-display text-xs font-bold uppercase tracking-[0.12em] text-[#59605A] hover:border-[#102B24] hover:text-[#102B24] cursor-pointer"
                >
                  {completeConfirming ? "Back" : "Cancel"}
                </button>
                {!completeConfirming ? (
                  <button
                    type="button"
                    onClick={() => {
                      setCompleteError(null);
                      setCompleteConfirming(true);
                    }}
                    className="px-5 py-2 bg-[#102B24] text-[#C8F169] font-display text-xs font-extrabold uppercase tracking-[0.14em] hover:bg-[#245C43] cursor-pointer"
                  >
                    Continue
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handleConfirmComplete}
                    disabled={completing}
                    className="px-5 py-2 bg-[#B83B17] text-white font-display text-xs font-extrabold uppercase tracking-[0.14em] hover:bg-[#9B2C10] disabled:opacity-50 cursor-pointer"
                  >
                    {completing ? "Completing..." : "Confirm Complete"}
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {/* Archive Match Confirmation Modal */}
      {archivingTarget ? (
        <div
          className="fixed inset-0 z-50 bg-[#102B24]/75 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="archive-match-title"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget && !archiving) setArchivingTarget(null);
          }}
        >
          <div
            ref={archiveModalRef}
            className="w-full max-w-md border-2 border-[#102B24] bg-white"
          >
            <div className="px-6 py-4 bg-[#102B24] flex items-center justify-between">
              <h2
                id="archive-match-title"
                className="font-display text-xl font-extrabold uppercase tracking-wide text-white"
              >
                Archive Match
              </h2>
              <button
                type="button"
                onClick={() => !archiving && setArchivingTarget(null)}
                className="text-[#F4F1E8]/70 hover:text-[#C8F169] cursor-pointer"
                aria-label="Close modal"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-4">
              <p className="text-sm text-[#202522] leading-relaxed">
                Archive{" "}
                <strong className="font-display uppercase tracking-wide">
                  {archivingTarget.title}
                </strong>{" "}
                (<span className="font-mono text-xs">{archivingTarget.matchId}</span>)?
              </p>
              <p className="text-xs text-[#59605A] border-l-4 border-[#245C43] bg-[#EDF4F0] px-3 py-2.5">
                This is a soft archive. The fixture will be hidden from active public lists, while all persisted balls, predictions, points, commentary, chat, and leaderboard records are retained safely.
              </p>

              {archiveError ? (
                <div
                  role="alert"
                  className="border-l-4 border-[#FF7048] bg-[#FFF5F2] px-3 py-2.5 text-xs text-[#9B2C10]"
                >
                  {archiveError}
                </div>
              ) : null}

              <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-[#E9E4D7]">
                <button
                  type="button"
                  onClick={() => setArchivingTarget(null)}
                  disabled={archiving}
                  className="px-4 py-2 border border-[#D5CFC0] font-display text-xs font-bold uppercase tracking-[0.12em] text-[#59605A] hover:border-[#102B24] hover:text-[#102B24] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleConfirmArchive}
                  disabled={archiving}
                  className="px-5 py-2 bg-[#B83B17] text-white font-display text-xs font-extrabold uppercase tracking-[0.14em] hover:bg-[#9B2C10] disabled:opacity-50 cursor-pointer"
                >
                  {archiving ? "Archiving..." : "Confirm Archive"}
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
