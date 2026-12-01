import { useEffect, useRef, useState } from "react";
import {
  Alert, Box, Button, Card, CircularProgress, Dialog, DialogActions, DialogContent, DialogContentText,
  DialogTitle, Divider, IconButton, Snackbar, Stack, Typography,
} from "@mui/material";
import Add from "@mui/icons-material/Add";
import DeleteOutline from "@mui/icons-material/DeleteOutline";
import EditOutlined from "@mui/icons-material/EditOutlined";
import StickyNote2Outlined from "@mui/icons-material/StickyNote2Outlined";
import { useAuth } from "../auth/AuthContext";
import PageHeader from "../components/PageHeader";
import NoteEditorDialog from "../components/notes/NoteEditorDialog";
import { noteColors, noteErrorMessage } from "../domain/notes/notes";
import { formatDateTime } from "../domain/people/personUsage";
import { createFirestoreNotesRepository } from "../services/repositories/firestoreNotesRepository";

const defaultRepository = createFirestoreNotesRepository();
const firstPage = { cursors: [null] };

function NoteCard({ note, own, onEdit, onRemove }) {
  return (
    <Card component="article" sx={{ bgcolor: noteColors[note.color]?.hex ?? noteColors.white.hex, minWidth: 0 }}>
      <Stack spacing={1.25} sx={{ p: 2.25 }}>
        <Stack direction="row" spacing={1} alignItems="flex-start" justifyContent="space-between">
          <Typography component="h2" variant="h3" sx={{ overflowWrap: "anywhere" }}>{note.title}</Typography>
          {own && (
            <Stack direction="row" sx={{ flexShrink: 0 }}>
              <IconButton size="small" aria-label={`Editar anotação: ${note.title}`} onClick={onEdit}>
                <EditOutlined fontSize="small" />
              </IconButton>
              <IconButton size="small" aria-label={`Excluir anotação: ${note.title}`} onClick={onRemove}>
                <DeleteOutline fontSize="small" />
              </IconButton>
            </Stack>
          )}
        </Stack>
        <Typography variant="body2" sx={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{note.body}</Typography>
        <Divider />
        <Stack spacing={0.3} sx={{ overflowWrap: "anywhere" }}>
          <Typography variant="body2" sx={{ fontWeight: 650 }}>{note.authorDisplayName}</Typography>
          <Typography variant="caption" color="text.secondary">
            <time dateTime={new Date(note.createdAt).toISOString()}>{formatDateTime(note.createdAt)}</time>
            {note.edited && " · Editada"}
          </Typography>
        </Stack>
      </Stack>
    </Card>
  );
}

export default function NotesPage({ repository = defaultRepository }) {
  const { monitor } = useAuth();
  const uid = monitor.uid;
  const [request, setRequest] = useState(firstPage);
  const [settled, setSettled] = useState(null);
  const [dialog, setDialog] = useState(null);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState("");
  const [feedback, setFeedback] = useState("");
  const operation = useRef(false);

  useEffect(() => {
    let active = true;
    const publish = (state) => {
      if (!active) return;
      clearTimeout(deadline);
      setSettled({ ...state, request, uid, repository });
    };
    const deadline = setTimeout(() => {
      publish({ error: "O Firestore ainda não confirmou a lista. Verifique a conexão e tente novamente." });
    }, 15_000);
    const fail = (error) => publish({ error: noteErrorMessage(error, "Não foi possível carregar as anotações.") });
    let unsubscribe;
    try {
      unsubscribe = repository.watchPage(request.cursors.at(-1), (page) => publish({ page }), fail);
    } catch (error) {
      fail(error);
    }
    return () => {
      active = false;
      clearTimeout(deadline);
      unsubscribe?.();
    };
  }, [request, repository, uid]);

  const current = settled?.request === request && settled.uid === uid && settled.repository === repository ? settled : null;
  const pageNumber = request.cursors.length;
  const page = current?.page;

  function open(kind, note = null) {
    setFailure("");
    setDialog({ kind, note });
  }

  function close() {
    if (!operation.current) setDialog(null);
  }

  async function perform(save, message, fallback) {
    if (operation.current) return;
    operation.current = true;
    setBusy(true);
    setFailure("");
    setFeedback("");
    try {
      await save();
      setDialog(null);
      setFeedback(message);
    } catch (error) {
      setFailure(noteErrorMessage(error, fallback));
    } finally {
      operation.current = false;
      setBusy(false);
    }
  }

  function save(draft) {
    if (dialog.kind === "edit") {
      void perform(() => repository.update(dialog.note, draft), "Anotação atualizada.", "Não foi possível salvar as alterações. Tente novamente.");
    } else {
      void perform(async () => {
        await repository.create(draft);
        setRequest(firstPage);
      }, "Anotação publicada.", "Não foi possível salvar a anotação. Tente novamente.");
    }
  }

  return (
    <Stack spacing={2.5}>
      <Stack direction={{ xs: "column", sm: "row" }} spacing={1.5} justifyContent="space-between" alignItems={{ xs: "flex-start", sm: "center" }}>
        <PageHeader title="Anotações" description="Registre e compartilhe informações importantes entre os monitores dos laboratórios." />
        <Button variant="contained" startIcon={<Add />} onClick={() => open("create")} sx={{ flexShrink: 0 }}>
          Nova anotação
        </Button>
      </Stack>

      {!current && (
        <Stack direction="row" spacing={1.5} alignItems="center" role="status">
          <CircularProgress size={22} aria-hidden="true" />
          <Typography color="text.secondary">Carregando anotações…</Typography>
        </Stack>
      )}
      {current?.error && (
        <Alert severity="error" action={<Button color="inherit" onClick={() => setRequest({ ...request })}>Tentar novamente</Button>}>
          {current.error}
        </Alert>
      )}
      {page?.notes.length === 0 && (
        <Card>
          <Stack alignItems="center" spacing={1} sx={{ textAlign: "center", px: 2, py: { xs: 4, sm: 6 } }}>
            <Box sx={{ p: 1.25, display: "grid", placeItems: "center", borderRadius: 2, bgcolor: "institutional.soft", color: "primary.main" }}>
              <StickyNote2Outlined />
            </Box>
            <Typography component="h2" variant="h3">
              {pageNumber === 1 ? "Nenhuma anotação por enquanto." : "Nenhuma anotação nesta página."}
            </Typography>
            {pageNumber === 1 && <Typography color="text.secondary">Crie uma anotação para compartilhar informações com os outros monitores.</Typography>}
          </Stack>
        </Card>
      )}
      {page?.notes.length > 0 && (
        <Box sx={{
          display: "grid", gap: 2, alignItems: "start",
          gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 250px), 1fr))",
        }}>
          {page.notes.map((note) => (
            <NoteCard key={note.id} note={note} own={note.authorUid === uid}
              onEdit={() => open("edit", note)} onRemove={() => open("remove", note)} />
          ))}
        </Box>
      )}
      {(pageNumber > 1 || page?.nextCursor) && (
        <Stack component="nav" aria-label="Paginação de anotações" direction="row" useFlexGap flexWrap="wrap" spacing={1} alignItems="center">
          <Typography variant="body2" color="text.secondary" sx={{ flexGrow: 1 }}>Página {pageNumber}</Typography>
          {pageNumber > 1 && (
            <Button variant="outlined" onClick={() => setRequest({ cursors: request.cursors.slice(0, -1) })}>Mais recentes</Button>
          )}
          {page?.nextCursor && (
            <Button variant="outlined" onClick={() => setRequest({ cursors: [...request.cursors, page.nextCursor] })}>Mais antigas</Button>
          )}
        </Stack>
      )}

      {dialog && dialog.kind !== "remove" && (
        <NoteEditorDialog note={dialog.note} busy={busy} error={failure} onClose={close} onSave={save} />
      )}
      {dialog?.kind === "remove" && (
        <Dialog open onClose={busy ? undefined : close} aria-labelledby="note-remove-title" aria-describedby="note-remove-description">
          <DialogTitle id="note-remove-title">Excluir anotação?</DialogTitle>
          <DialogContent>
            <DialogContentText id="note-remove-description">Esta anotação será removida permanentemente.</DialogContentText>
            {failure && <Alert severity="error" sx={{ mt: 2 }}>{failure}</Alert>}
          </DialogContent>
          <DialogActions>
            <Button onClick={close} disabled={busy}>Cancelar</Button>
            <Button color="error" variant="contained" disabled={busy}
              startIcon={busy ? <CircularProgress size={15} color="inherit" /> : undefined}
              onClick={() => void perform(() => repository.remove(dialog.note), "Anotação excluída.", "Não foi possível excluir a anotação. Tente novamente.")}>
              {busy ? "Excluindo…" : "Excluir"}
            </Button>
          </DialogActions>
        </Dialog>
      )}
      <Snackbar open={Boolean(feedback)} autoHideDuration={5000} onClose={(_, reason) => {
        if (reason !== "clickaway") setFeedback("");
      }}>
        {feedback ? <Alert severity="success" onClose={() => setFeedback("")}>{feedback}</Alert> : null}
      </Snackbar>
    </Stack>
  );
}
