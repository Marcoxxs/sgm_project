export const isThenable = (value) => Boolean(value) && typeof value.then === "function";

// Executa uma operação que pode ser síncrona (repositório em memória usado nos
// testes) ou assíncrona (Cloud Firestore), sem transformar falhas em sucesso.
export function settle(operation, { onSuccess, onFailure, onPending } = {}) {
  let result;
  try {
    result = operation();
  } catch (error) {
    onFailure?.(error);
    return false;
  }
  if (isThenable(result)) {
    onPending?.(true);
    result.then(
      (value) => {
        onSuccess?.(value);
        onPending?.(false);
      },
      (error) => {
        onFailure?.(error);
        onPending?.(false);
      },
    );
    return true;
  }
  onSuccess?.(result);
  return false;
}
