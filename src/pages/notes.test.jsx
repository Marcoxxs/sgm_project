// @vitest-environment jsdom

import { act, StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import App from "../App";
import { createStubAuthService } from "../auth/stubAuthService";
import { createMemoryLabRepository } from "../services/repositories/memoryLabRepository";

let container;
let root;

const mine = {
  id: "mine", title: "Plantão de hoje", body: "Primeira linha\nSegunda linha", color: "yellow",
  authorUid: "uid-monitor-teste", authorDisplayName: "Monitora de Teste",
  createdAt: Date.parse("2026-12-01T02:30:00Z"), edited: true, version: "mine-version",
};
const other = {
  ...mine, id: "other", title: "Reorganização", authorUid: "outro", authorDisplayName: "Outro monitor",
  createdAt: Date.parse("2026-11-28T14:00:00Z"), edited: false, version: "other-version",
};

function fakeRepository() {
  const subscriptions = [];
  const watchPage = vi.fn((cursor, onPage, onError) => {
    const unsubscribe = vi.fn();
    subscriptions.push({ cursor, onPage, onError, unsubscribe });
    return unsubscribe;
  });
  const repository = {
    watchPage, create: vi.fn().mockResolvedValue("new-note"),
    update: vi.fn().mockResolvedValue(), remove: vi.fn().mockResolvedValue(),
  };
  return {
    repository, subscriptions,
    publish(notes, nextCursor = null) {
      act(() => subscriptions.at(-1).onPage({ notes, nextCursor }));
    },
    fail(error) {
      act(() => subscriptions.at(-1).onError(error));
    },
  };
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("matchMedia", (query) => ({
    matches: query.includes("min-width"), addEventListener: vi.fn(), removeEventListener: vi.fn(),
  }));
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  window.history.replaceState(null, "", "/anotacoes");
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  window.history.replaceState(null, "", "/");
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function open(repository, authService = createStubAuthService()) {
  act(() => root.render(
    <StrictMode><App notesRepository={repository} repository={createMemoryLabRepository()} authService={authService} /></StrictMode>,
  ));
}

function modal() {
  return document.querySelector('[role="dialog"]');
}

function button(label, scope = document.body) {
  const found = [...scope.querySelectorAll("button")].find((item) =>
    item.textContent === label || item.getAttribute("aria-label") === label,
  );
  expect(found).toBeTruthy();
  return found;
}

async function click(label, scope) {
  await act(async () => button(label, scope).click());
}

function edit(name, text) {
  const field = modal().querySelector(`[name="${name}"]`);
  act(() => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), "value").set.call(field, text);
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

function cards() {
  return [...container.querySelectorAll("article")];
}

test("mostra carregamento, erro com retry e vazio como estados distintos", async () => {
  const store = fakeRepository();
  open(store.repository);
  expect(container.querySelector("h1").textContent).toBe("Anotações");
  expect(container.textContent).toContain("Carregando anotações…");
  const initial = store.subscriptions.at(-1);

  store.fail({ code: "permission-denied" });
  expect(container.querySelector('[role="alert"]').textContent).toContain("A operação foi negada");
  expect(container.textContent).not.toContain("Nenhuma anotação");
  await click("Tentar novamente");
  expect(initial.unsubscribe).toHaveBeenCalledTimes(1);
  act(() => initial.onPage({ notes: [mine], nextCursor: null }));
  expect(cards()).toHaveLength(0);
  expect(container.textContent).toContain("Carregando anotações…");
  store.publish([]);
  expect(container.textContent).toContain("Nenhuma anotação por enquanto.");
  expect(container.textContent).toContain("Crie uma anotação para compartilhar informações com os outros monitores.");
});

test("distingue a falta de confirmação inicial de uma lista vazia", () => {
  vi.useFakeTimers();
  const store = fakeRepository();
  open(store.repository);
  act(() => vi.advanceTimersByTime(15_000));
  expect(container.textContent).toContain("O Firestore ainda não confirmou a lista");
  expect(container.textContent).not.toContain("Nenhuma anotação");
  store.publish([mine]);
  expect(cards()).toHaveLength(1);
  expect(container.textContent).not.toContain("O Firestore ainda não confirmou a lista");
});

test("renderiza os recados em ordem, com autoria, data, cor e ações apenas do dono", () => {
  const store = fakeRepository();
  open(store.repository);
  store.publish([mine, other]);
  expect(cards().map((card) => card.querySelector("h2").textContent)).toEqual([mine.title, other.title]);
  expect(cards()[0].textContent).toContain("30/11/2026 23:30");
  expect(cards()[0].textContent).toContain("Editada");
  expect(cards()[0].textContent).toContain(mine.authorDisplayName);
  expect(getComputedStyle(cards()[0]).backgroundColor).toBe("rgb(255, 244, 204)");
  expect(cards()[0].querySelectorAll("button")).toHaveLength(2);
  expect(cards()[1].querySelectorAll("button")).toHaveLength(0);
  store.publish([other]);
  expect(cards().map((card) => card.querySelector("h2").textContent)).toEqual([other.title]);
});

test("pagina por cursor, sinaliza a página e encerra o listener ao sair", async () => {
  const store = fakeRepository();
  open(store.repository);
  const recent = store.subscriptions.at(-1);
  store.publish([mine], "cursor-1");
  expect(container.textContent).toContain("Página 1");
  await click("Mais antigas");
  expect(recent.unsubscribe).toHaveBeenCalledTimes(1);
  expect(store.subscriptions.at(-1).cursor).toBe("cursor-1");
  store.publish([other]);
  expect(container.textContent).toContain("Página 2");
  expect(container.textContent).not.toContain("Mais antigas");
  await click("Mais recentes");
  expect(store.subscriptions.at(-1).cursor).toBeNull();
  const last = store.subscriptions.at(-1);
  act(() => container.querySelector('nav a[href="/"]').click());
  expect(last.unsubscribe).toHaveBeenCalledTimes(1);
});

test("valida obrigatórios, espaços e limites e envia apenas os campos normalizados da nota", async () => {
  const store = fakeRepository();
  open(store.repository);
  store.publish([]);
  await click("Nova anotação");
  expect(modal().querySelector('[name="color"]:checked').value).toBe("white");
  expect(modal().querySelector('[name="authorUid"], [name="createdAt"]')).toBeNull();

  edit("title", "   ");
  edit("body", "\n  ");
  await click("Salvar anotação", modal());
  expect(modal().textContent).toContain("Informe o título.");
  expect(modal().textContent).toContain("Informe o conteúdo.");
  edit("title", "a".repeat(101));
  edit("body", "b".repeat(2001));
  await click("Salvar anotação", modal());
  expect(modal().textContent).toContain("Use até 100 caracteres");
  expect(modal().textContent).toContain("Use até 2.000 caracteres");
  expect(store.repository.create).not.toHaveBeenCalled();

  edit("title", `  ${"🙂".repeat(100)}  `);
  expect(modal().textContent).toContain("100/100");
  edit("body", `  ${"B".repeat(2000)}  `);
  act(() => modal().querySelector('[name="color"][value="lilac"]').click());
  await click("Salvar anotação", modal());
  expect(store.repository.create).toHaveBeenCalledExactlyOnceWith({
    title: "🙂".repeat(100), body: "B".repeat(2000), color: "lilac",
  });
  expect(modal()).toBeNull();
  expect(container.textContent).toContain("Anotação publicada.");
  store.publish([mine]);
  expect(cards()).toHaveLength(1);
});

test("protege contra envio duplicado e conserva o formulário quando o salvamento falha", async () => {
  const store = fakeRepository();
  let fail;
  store.repository.create.mockReturnValueOnce(new Promise((_, reject) => { fail = reject; }));
  open(store.repository);
  store.publish([]);
  await click("Nova anotação");
  edit("title", "Recado a preservar");
  edit("body", "Conteúdo a preservar");
  act(() => {
    const submit = button("Salvar anotação", modal());
    submit.click();
    submit.click();
  });
  expect(store.repository.create).toHaveBeenCalledTimes(1);
  expect(button("Salvando…", modal()).disabled).toBe(true);
  expect(button("Cancelar", modal()).disabled).toBe(true);

  await act(async () => fail({ code: "unavailable" }));
  expect(modal().textContent).toContain("Não foi possível conectar ao Firestore");
  expect(modal().querySelector('[name="title"]').value).toBe("Recado a preservar");
  expect(modal().querySelector('[name="body"]').value).toBe("Conteúdo a preservar");
  await click("Salvar anotação", modal());
  expect(store.repository.create).toHaveBeenCalledTimes(2);
  expect(modal()).toBeNull();
});

test("reutiliza o modal para editar e exige confirmação antes de excluir", async () => {
  const store = fakeRepository();
  open(store.repository);
  store.publish([mine, other]);
  await click(`Editar anotação: ${mine.title}`);
  expect(modal().textContent).toContain("Editar anotação");
  expect(modal().querySelector('[name="title"]').value).toBe(mine.title);
  expect(modal().querySelector('[name="color"]:checked').value).toBe("yellow");
  edit("title", "Plantão revisado");
  await click("Salvar anotação", modal());
  expect(store.repository.update).toHaveBeenCalledExactlyOnceWith(mine, {
    title: "Plantão revisado", body: mine.body, color: mine.color,
  });

  const edited = { ...mine, title: "Plantão revisado" };
  store.publish([edited, other]);
  await click("Excluir anotação: Plantão revisado");
  expect(modal().textContent).toContain("Esta anotação será removida permanentemente.");
  await click("Cancelar", modal());
  expect(store.repository.remove).not.toHaveBeenCalled();
  expect(cards()).toHaveLength(2);

  await click("Excluir anotação: Plantão revisado");
  let finish;
  store.repository.remove.mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
  act(() => {
    const confirm = button("Excluir", modal());
    confirm.click();
    confirm.click();
  });
  expect(store.repository.remove).toHaveBeenCalledExactlyOnceWith(edited);
  expect(button("Excluindo…", modal()).disabled).toBe(true);
  expect(cards()).toHaveLength(2);
  await act(async () => finish());
  expect(container.textContent).toContain("Anotação excluída.");
  store.publish([other]);
  expect(cards()).toHaveLength(1);
});

test.each([
  [{ user: null }, "Acesso ao sistema"],
  [{ monitor: { name: "Monitor inativo", active: false } }, "Acesso não autorizado"],
])("protege a rota para a sessão %o", (options, heading) => {
  const store = fakeRepository();
  open(store.repository, createStubAuthService(options));
  expect(container.querySelector("h1").textContent).toBe(heading);
  expect(store.repository.watchPage).not.toHaveBeenCalled();
});
