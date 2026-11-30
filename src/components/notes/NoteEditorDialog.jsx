import { useState } from "react";
import {
  Alert, Box, Button, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle,
  FormControl, FormHelperText, FormLabel, Radio, RadioGroup, FormControlLabel, Stack, TextField,
} from "@mui/material";
import { noteColors, noteLength, noteLimits, validateNote } from "../../domain/notes/notes";

export default function NoteEditorDialog({ note, busy, error, onClose, onSave }) {
  const [input, setInput] = useState(() => ({
    title: note?.title ?? "", body: note?.body ?? "", color: note?.color ?? "white",
  }));
  const [submitted, setSubmitted] = useState(false);
  const { draft, errors } = validateNote(input);
  const visibleErrors = submitted ? errors : {};

  function edit(event) {
    const { name, value } = event.target;
    setInput((current) => ({ ...current, [name]: value }));
  }

  function submit(event) {
    event.preventDefault();
    setSubmitted(true);
    if (!busy && Object.keys(errors).length === 0) onSave(draft);
  }

  return (
    <Dialog open onClose={busy ? undefined : onClose} fullWidth maxWidth="sm"
      aria-labelledby="note-editor-title" slotProps={{ paper: { component: "form", onSubmit: submit, noValidate: true } }}>
      <DialogTitle id="note-editor-title">{note ? "Editar anotação" : "Nova anotação"}</DialogTitle>
      <DialogContent dividers>
        <Stack spacing={2}>
          {error && <Alert severity="error">{error}</Alert>}
          <TextField
            label="Título" name="title" value={input.title} onChange={edit} disabled={busy}
            required autoFocus fullWidth error={Boolean(visibleErrors.title)}
            helperText={visibleErrors.title ?? `${noteLength(draft.title)}/${noteLimits.title}`}
          />
          <TextField
            label="Conteúdo" name="body" value={input.body} onChange={edit} disabled={busy}
            required multiline minRows={4} maxRows={10} fullWidth error={Boolean(visibleErrors.body)}
            helperText={visibleErrors.body ?? `${noteLength(draft.body)}/${noteLimits.body.toLocaleString("pt-BR")}`}
          />
          <FormControl component="fieldset" disabled={busy} error={Boolean(visibleErrors.color)}>
            <FormLabel component="legend" sx={{ fontSize: "0.875rem" }}>Cor</FormLabel>
            <RadioGroup row name="color" value={input.color} onChange={edit} sx={{ columnGap: 1 }}>
              {Object.entries(noteColors).map(([key, { label, hex }]) => (
                <FormControlLabel key={key} value={key} control={<Radio size="small" />} label={(
                  <Stack component="span" direction="row" spacing={0.65} alignItems="center">
                    <Box component="span" sx={{ width: 14, height: 14, bgcolor: hex, borderRadius: 0.65, border: 1, borderColor: "divider" }} />
                    <Box component="span" sx={{ fontSize: "0.875rem" }}>{label}</Box>
                  </Stack>
                )} />
              ))}
            </RadioGroup>
            {visibleErrors.color && <FormHelperText>{visibleErrors.color}</FormHelperText>}
          </FormControl>
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={busy}>Cancelar</Button>
        <Button type="submit" variant="contained" disabled={busy}
          startIcon={busy ? <CircularProgress size={15} color="inherit" /> : undefined}>
          {busy ? "Salvando…" : "Salvar anotação"}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
