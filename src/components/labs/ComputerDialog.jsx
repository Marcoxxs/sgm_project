import { useEffect, useRef, useState } from "react";
import {
  Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle,
  IconButton, Stack, TextField, Typography,
} from "@mui/material";
import Close from "@mui/icons-material/Close";
import PlayArrowOutlined from "@mui/icons-material/PlayArrowOutlined";
import BuildOutlined from "@mui/icons-material/BuildOutlined";
import StopOutlined from "@mui/icons-material/StopOutlined";
import {
  formatComputer, LabOperationError, sessionDurationSeconds, validateSessionStart,
} from "../../domain/sessions/labs";
import { isRegistration, normalizeIdentifier, personIdentifier } from "../../domain/people/people";
import { settle } from "../../utils/async";
import { computerStatus } from "./computerStatus";

function ActiveSession({ session }) {
  const [currentTime, setCurrentTime] = useState(Date.now);
  useEffect(() => {
    const timer = window.setInterval(() => setCurrentTime(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const seconds = sessionDurationSeconds(session.startedAt, currentTime);
  const elapsed = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
    .map((part) => String(part).padStart(2, "0")).join(":");

  return (
    <Box sx={{ p: 2, border: 1, borderColor: "divider", borderRadius: 1, bgcolor: "background.default" }}>
      <Typography sx={{ fontWeight: 700 }}>{session.personName}</Typography>
      <Typography variant="body2" color="text.secondary">{session.personIdentifier} · {elapsed}</Typography>
    </Box>
  );
}

export default function ComputerDialog({
  computer, lab, session, repository, initialPerson, onClose, onSuccess, onRegister,
}) {
  const [lookup, setLookup] = useState(Boolean(initialPerson));
  const [identifier, setIdentifier] = useState(initialPerson ? personIdentifier(initialPerson) : "");
  const [person, setPerson] = useState(initialPerson ?? null);
  const [missingRegistration, setMissingRegistration] = useState("");
  const [notice, setNotice] = useState(null);
  const [busy, setBusy] = useState(false);
  const [searching, setSearching] = useState(false);
  const searchRequest = useRef(null);
  const operationPending = useRef(false);
  const currentIdentifier = useRef(identifier);
  const confirmedPerson = useRef(initialPerson ?? null);

  useEffect(() => () => {
    searchRequest.current = null;
  }, []);

  const status = computerStatus[computer.status];
  const maintenance = computer.status === "maintenance";

  function perform(operation, after) {
    if (operationPending.current) return;
    operationPending.current = true;
    setNotice(null);
    const pending = settle(operation, {
      onPending: (pending) => {
        operationPending.current = pending;
        setBusy(pending);
      },
      onSuccess: after,
      onFailure: (error) => setNotice(error instanceof LabOperationError
        ? { severity: "warning", text: error.message }
        : { severity: "error", text: "Não foi possível concluir a operação. Tente novamente." }),
    });
    if (!pending) operationPending.current = false;
  }

  function returnToActions() {
    cancelSearch();
    currentIdentifier.current = "";
    setLookup(false);
    setIdentifier("");
    clearConfirmation();
    setNotice(null);
  }

  function clearConfirmation() {
    confirmedPerson.current = null;
    setPerson(null);
  }

  function cancelSearch() {
    searchRequest.current = null;
    setSearching(false);
  }

  function close() {
    if (operationPending.current) return;
    searchRequest.current = null;
    onClose();
  }

  function search(event) {
    event.preventDefault();
    const value = normalizeIdentifier(currentIdentifier.current);
    if (operationPending.current || searchRequest.current || !value) return;
    const request = {};
    searchRequest.current = request;
    clearConfirmation();
    setNotice(null);

    function finish() {
      if (searchRequest.current !== request) return false;
      cancelSearch();
      return true;
    }

    settle(() => repository.findPersonByIdentifier(value), {
      onPending: (pending) => {
        if (searchRequest.current === request) setSearching(pending);
      },
      onSuccess: (match) => {
        if (!finish()) return;
        if (match && personIdentifier(match) === value) {
          confirmedPerson.current = match;
          setPerson(match);
        } else if (match) {
          setNotice({ severity: "error", text: "O identificador retornado mudou. Faça uma nova consulta." });
        } else if (isRegistration(value)) setMissingRegistration(value);
        else setNotice({
          severity: "warning",
          text: "Código de visitante não encontrado. Confira o código ou faça o cadastro pela página Cadastros.",
        });
      },
      onFailure: (error) => {
        if (!finish()) return;
        setNotice({
          severity: error instanceof LabOperationError && !error.cause ? "warning" : "error",
          text: error instanceof LabOperationError
            ? error.message : "Não foi possível consultar o usuário. Tente novamente.",
        });
      },
    });
  }

  return (
    <Dialog open onClose={close} fullWidth maxWidth="xs" aria-labelledby="computer-dialog-title">
      <DialogTitle component="div" sx={{ pr: 7, position: "relative" }}>
        <Typography variant="body2" color="text.secondary">{lab.name}</Typography>
        <Typography id="computer-dialog-title" component="h2" variant="h2">
          {missingRegistration ? "Aluno não encontrado" : lookup ? `Iniciar sessão · ${formatComputer(computer.number)}` : formatComputer(computer.number)}
        </Typography>
        <IconButton aria-label="Fechar" disabled={busy} onClick={close} sx={{ position: "absolute", top: 12, right: 12 }}>
          <Close />
        </IconButton>
      </DialogTitle>
      <DialogContent dividers>
        <Stack spacing={2}>
          <Stack direction="row" alignItems="center" spacing={0.75}>
            <Box aria-hidden="true" sx={{ width: 11, height: 11, borderRadius: "50%", bgcolor: status.color, border: 1, borderColor: "divider" }} />
            <Typography variant="body2">Estado atual <strong>{status.label}</strong></Typography>
          </Stack>
          {notice && <Alert severity={notice.severity}>{notice.text}</Alert>}
          {missingRegistration ? (
            <Typography>Não há aluno com a matrícula <strong>{missingRegistration}</strong>. Você pode cadastrá-lo e retornar a este computador.</Typography>
          ) : lookup ? (
            <Stack spacing={2}>
              <Stack component="form" spacing={1.5} onSubmit={search}>
                <TextField
                  autoFocus={!initialPerson}
                  required
                  fullWidth
                  size="small"
                  label="Matrícula ou código de visitante"
                  value={identifier}
                  disabled={busy}
                  onChange={(event) => {
                    cancelSearch();
                    currentIdentifier.current = event.target.value;
                    setIdentifier(event.target.value);
                    clearConfirmation();
                    setNotice(null);
                  }}
                />
                <Button type="submit" variant="outlined" disabled={!identifier.trim() || busy || searching} sx={{ alignSelf: "flex-start" }}>
                  {searching ? "Consultando..." : "Consultar"}
                </Button>
              </Stack>
              {person && (
                <Box sx={{ p: 2, border: 1, borderColor: "divider", borderRadius: 1, bgcolor: "background.default" }}>
                  <Typography sx={{ fontWeight: 700 }}>{person.name}</Typography>
                  <Typography variant="body2" color="text.secondary">{personIdentifier(person)}</Typography>
                </Box>
              )}
            </Stack>
          ) : (
            <>
              {session && <ActiveSession key={session.id} session={session} />}
              <Stack spacing={1}>
                <Button
                  variant="contained"
                  startIcon={<PlayArrowOutlined />}
                  disabled={busy}
                  onClick={() => perform(() => {
                    validateSessionStart(computer);
                    setLookup(true);
                  })}
                >
                  Iniciar sessão
                </Button>
                <Button
                  variant="outlined"
                  startIcon={<BuildOutlined />}
                  disabled={busy}
                  onClick={() => perform(
                    () => (maintenance ? repository.exitMaintenance(computer.id) : repository.enterMaintenance(computer.id)),
                    () => onSuccess(maintenance ? "Computador retirado da manutenção." : "Computador colocado em manutenção."),
                  )}
                >
                  {maintenance ? "Retirar da manutenção" : "Manutenção"}
                </Button>
                <Button
                  variant="outlined"
                  startIcon={<StopOutlined />}
                  disabled={busy}
                  onClick={() => perform(
                    () => repository.endSession(computer.id),
                    () => onSuccess("Sessão encerrada."),
                  )}
                >
                  Encerrar sessão
                </Button>
              </Stack>
            </>
          )}
        </Stack>
      </DialogContent>
      {missingRegistration ? (
        <DialogActions>
          <Button onClick={() => setMissingRegistration("")}>Cancelar</Button>
          <Button variant="contained" onClick={() => onRegister(missingRegistration)}>Cadastrar aluno</Button>
        </DialogActions>
      ) : lookup && (
        <DialogActions>
          <Button disabled={busy} onClick={returnToActions}>Voltar</Button>
          <Button
            variant="contained"
            disabled={!person || busy || searching}
            onClick={() => {
              const match = confirmedPerson.current;
              if (searchRequest.current || !match || personIdentifier(match) !== normalizeIdentifier(currentIdentifier.current)) return;
              perform(
                () => repository.startSession(computer.id, match.id),
                () => {
                  returnToActions();
                  onSuccess("Sessão iniciada.");
                },
              );
            }}
          >
            Confirmar início
          </Button>
        </DialogActions>
      )}
    </Dialog>
  );
}
