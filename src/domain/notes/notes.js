export const noteColors = Object.freeze({
  white: { label: "Branco", hex: "#FFFFFF" },
  yellow: { label: "Amarelo", hex: "#FFF4CC" },
  blue: { label: "Azul", hex: "#E3F2FD" },
  green: { label: "Verde", hex: "#E8F5E9" },
  lilac: { label: "Lilás", hex: "#F3E5F5" },
  pink: { label: "Rosa", hex: "#FCE4EC" },
});

export const noteLimits = Object.freeze({ title: 100, body: 2000 });

export const noteLength = (value) => Array.from(value).length;

export class NoteOperationError extends Error {}

export function validateNote(input) {
  const draft = {
    title: typeof input.title === "string" ? input.title.trim() : "",
    body: typeof input.body === "string" ? input.body.trim() : "",
    color: input.color ?? "white",
  };
  const errors = {};
  if (!draft.title) errors.title = "Informe o título.";
  else if (noteLength(draft.title) > noteLimits.title) errors.title = "Use até 100 caracteres no título.";
  if (!draft.body) errors.body = "Informe o conteúdo.";
  else if (noteLength(draft.body) > noteLimits.body) errors.body = "Use até 2.000 caracteres no conteúdo.";
  if (typeof draft.color !== "string" || !Object.hasOwn(noteColors, draft.color)) errors.color = "Selecione uma cor permitida.";
  return { draft, errors };
}

export function noteErrorMessage(error, fallback) {
  if (error instanceof NoteOperationError) return error.message;
  if (error?.code === "permission-denied") return "A operação foi negada. Verifique sua autorização de monitor.";
  if (error?.code === "unavailable" || error?.code === "deadline-exceeded") {
    return "Não foi possível conectar ao Firestore. Verifique sua conexão e tente novamente.";
  }
  return fallback;
}
