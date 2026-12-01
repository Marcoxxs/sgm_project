import { useEffect, useRef, useState } from "react";
import { Alert, Box, Button, CircularProgress, Snackbar, Stack, Typography } from "@mui/material";
import PictureAsPdfOutlined from "@mui/icons-material/PictureAsPdfOutlined";
import PageHeader from "../components/PageHeader";
import DashboardFilters from "../components/dashboard/DashboardFilters";
import DashboardResults from "../components/dashboard/DashboardResults";
import { analyticsCalendar, dateKey, localDay, prepareAnalyticsFilters, semesterDate } from "../domain/analytics/calendar";
import { courseLabel } from "../domain/people/academicCatalog";
import { labName } from "../domain/sessions/labs";
import { formatDate } from "../domain/people/personUsage";
import { downloadInstitutionalReport, generateInstitutionalReport } from "../domain/reports";
import { createFirestoreAnalyticsRepository } from "../services/repositories/firestoreAnalyticsRepository";

const defaultRepository = createFirestoreAnalyticsRepository();
const loading = { status: "loading" };

function defaultDraft() {
  const date = dateKey(localDay(Date.now()));
  const month = date.slice(0, 7);
  const year = date.slice(0, 4);
  return {
    kind: "month", month, weekDate: date,
    semesterYear: year, semester: date < semesterDate(year, 2) ? "1" : "2",
    startDate: `${month}-01`, endDate: date, course: "", labId: "", usageShift: "", startTime: "", endTime: "",
  };
}

function createRequest(draft) {
  const { kind, month, weekDate, semesterYear, semester, startDate, endDate, course, labId, usageShift, startTime, endTime } = draft;
  if (Boolean(startTime) !== Boolean(endTime)) throw new RangeError("Informe os dois horários para aplicar o intervalo.");
  let period;
  switch (kind) {
    case "custom": period = { kind, startDate, endDate }; break;
    case "month": period = { kind, date: `${month}-01` }; break;
    case "semester": period = { kind, date: semesterDate(semesterYear, semester) }; break;
    default: period = { kind, date: weekDate };
  }
  const filters = { period, course, labId, usageShift, timeRange: startTime ? { start: startTime, end: endTime } : null };
  const { start, end } = prepareAnalyticsFilters(filters);
  // Datas de referência diferentes na mesma semana representam uma única consulta.
  const key = JSON.stringify([start, end, course, labId, usageShift, filters.timeRange]);
  return { filters, key, start, end };
}

function appliedDetails({ course, labId, usageShift, timeRange }) {
  return [
    courseLabel(course),
    labName(labId),
    analyticsCalendar.usageShifts[usageShift]?.label,
    timeRange && `${timeRange.start}–${timeRange.end}`,
  ].filter(Boolean);
}

function queryError(code) {
  switch (code) {
    case "permission-denied": return "O Firestore recusou a consulta. Verifique se sua autorização de monitor está ativa.";
    case "failed-precondition": return "A consulta está indisponível. Verifique se o índice analítico do Firestore está ativo.";
    default: return "Não foi possível consultar os dados do Dashboard. Verifique a conexão e tente novamente.";
  }
}

function ResultsState({ result, onRetry }) {
  switch (result.status) {
    case "loading":
      return (
        <Stack role="status" direction="row" alignItems="center" spacing={1.5} sx={{ py: 3 }}>
          <CircularProgress size={20} aria-hidden="true" />
          <Typography color="text.secondary">Carregando dados do Dashboard…</Typography>
        </Stack>
      );
    case "error":
      if (result.code === "invalid-filters") return <Alert severity="warning">{result.message}</Alert>;
      return <Alert severity="error" action={<Button color="inherit" onClick={onRetry}>Tentar novamente</Button>}>{queryError(result.code)}</Alert>;
    case "incomplete":
      return (
        <Alert severity="warning">
          O recorte excede o limite de {result.maxSessions.toLocaleString("pt-BR")} sessões consultadas.
          Reduza o intervalo de datas e aplique os filtros novamente.
        </Alert>
      );
    default:
      return (
        <>
          {result.status === "empty" && <Alert severity="info">Nenhum dado de utilização para os filtros aplicados.</Alert>}
          <DashboardResults analytics={result.analytics} />
        </>
      );
  }
}

export default function DashboardPage({ repository = defaultRepository }) {
  const [draft, setDraft] = useState(defaultDraft);
  const [request, setRequest] = useState(() => createRequest(draft));
  const [settled, setSettled] = useState(null);
  const [filterError, setFilterError] = useState("");
  const [isGenerating, setIsGenerating] = useState(false);
  const [reportFeedback, setReportFeedback] = useState(null);
  const generatingReport = useRef(false);
  const pending = useRef(new Map());

  useEffect(() => {
    let active = true;
    const requests = pending.current;
    const existing = requests.get(request.key);
    const promise = existing?.repository === repository ? existing.promise : Promise.resolve()
      .then(() => repository.load(request.filters))
      .catch(() => ({ status: "error", code: "unknown" }))
      .finally(() => {
        if (requests.get(request.key)?.promise === promise) requests.delete(request.key);
      });
    requests.set(request.key, { repository, promise });
    promise.then((result) => {
      if (active) setSettled({ repository, request, result });
    });
    return () => { active = false; };
  }, [repository, request]);

  const currentQuery = settled?.repository === repository && settled.request === request ? settled : null;
  const result = currentQuery?.result ?? loading;
  const canGenerate = result.status === "ready" || result.status === "empty";

  async function generateReport() {
    if (!canGenerate || generatingReport.current) return;
    generatingReport.current = true;
    setIsGenerating(true);
    setReportFeedback(null);

    let failure = "Não foi possível gerar o relatório. Tente novamente.";
    try {
      // A preparação copia o recorte concluído antes de carregar o renderizador.
      const pdf = await generateInstitutionalReport({
        applied: { filters: currentQuery.request.filters, result: currentQuery.result },
        issuedAt: Date.now(),
      });
      failure = "Não foi possível iniciar o download do relatório. Tente novamente.";
      downloadInstitutionalReport(pdf);
      setReportFeedback({ severity: "success", message: "Download do relatório iniciado." });
    } catch {
      setReportFeedback({ severity: "error", message: failure });
    } finally {
      generatingReport.current = false;
      setIsGenerating(false);
    }
  }

  const details = appliedDetails(request.filters);

  function apply(nextDraft) {
    try {
      const next = createRequest(nextDraft);
      setFilterError("");
      if (next.key !== request.key || result.status === "error") setRequest(next);
    } catch (error) {
      setFilterError(error.message);
    }
  }

  return (
    <Stack spacing={2.5}>
      <Stack direction={{ xs: "column", sm: "row" }} spacing={1.5} alignItems={{ xs: "flex-start", sm: "center" }} justifyContent="space-between">
        <PageHeader title="Dashboard" description="Análise de uso, ocupação e desempenho dos laboratórios." />
        <Button
          variant="outlined"
          disabled={!canGenerate || isGenerating}
          aria-busy={isGenerating}
          onClick={generateReport}
          startIcon={isGenerating ? <CircularProgress size={16} color="inherit" aria-hidden="true" /> : <PictureAsPdfOutlined />}
          sx={{ flexShrink: 0 }}
        >
          {isGenerating ? "Gerando relatório..." : "Gerar Relatório (PDF)"}
        </Button>
      </Stack>
      <DashboardFilters
        draft={draft}
        onChange={(name, value) => setDraft((current) => ({ ...current, [name]: value }))}
        onApply={(event) => { event.preventDefault(); apply(draft); }}
        onClear={() => {
          const defaults = defaultDraft();
          setDraft(defaults);
          apply(defaults);
        }}
      />
      {filterError && <Alert severity="warning">{filterError}</Alert>}
      <Box component="section" aria-label="Resultados da análise" aria-busy={result.status === "loading"}>
        <Stack spacing={2}>
          <Typography variant="body2" color="text.secondary">
            Período aplicado de {formatDate(request.start)} a {formatDate(request.end - 1)}
            {details.length > 0 && ` · ${details.join(" · ")}`}
          </Typography>
          <ResultsState result={result} onRetry={() => setRequest({ ...request })} />
        </Stack>
      </Box>
      <Snackbar
        open={reportFeedback !== null}
        autoHideDuration={6000}
        onClose={(_, reason) => { if (reason !== "clickaway") setReportFeedback(null); }}
      >
        {reportFeedback ? (
          <Alert severity={reportFeedback.severity} onClose={() => setReportFeedback(null)}>
            {reportFeedback.message}
          </Alert>
        ) : null}
      </Snackbar>
    </Stack>
  );
}
