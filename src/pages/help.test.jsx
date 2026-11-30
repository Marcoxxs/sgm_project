// @vitest-environment jsdom

import { act } from "react";
import { createRoot } from "react-dom/client";
import { getDoc, getDocs, getDocsFromServer, onSnapshot } from "firebase/firestore";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import App from "../App";
import { createStubAuthService } from "../auth/stubAuthService";
import { createMemoryLabRepository } from "../services/repositories/memoryLabRepository";

vi.mock("firebase/firestore", { spy: true });

let container;
let root;

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("matchMedia", (query) => ({
    matches: query.includes("min-width"),
    addEventListener: vi.fn(), removeEventListener: vi.fn(),
  }));
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  window.history.replaceState(null, "", "/");
  vi.unstubAllGlobals();
});

function open(path) {
  window.history.replaceState(null, "", path);
  act(() => root.render(<App repository={createMemoryLabRepository()} authService={createStubAuthService()} />));
}

function button(label) {
  const node = [...container.querySelectorAll("main button")].find((item) => item.textContent === label);
  expect(node).toBeTruthy();
  return node;
}

test("abre pela navegação existente e apresenta o manual, a FAQ e o contexto institucional", () => {
  open("/");
  const link = container.querySelector('nav a[href="/ajuda"]');
  act(() => link.click());
  expect(window.location.pathname).toBe("/ajuda");
  expect(link.getAttribute("aria-current")).toBe("page");
  const main = container.querySelector("main");
  expect(main.querySelector("h1").textContent).toBe("Ajuda");
  expect(main.textContent).toContain("Encontre orientações e respostas para utilizar as funcionalidades do SGMLab.");
  expect([...main.querySelectorAll("h2")].map((heading) => heading.textContent))
    .toEqual(["Manual de utilização", "Perguntas frequentes", "Sobre o SGMLab"]);
  expect(main.textContent).toContain("Trabalho de Conclusão de Curso");
  for (const title of [
    "Primeiros passos", "Laboratórios e mapas virtuais", "Sessões de utilização", "Manutenção",
    "Cadastros", "Registros", "Dashboard", "Relatórios institucionais", "Anotações",
  ]) expect(button(title).tagName).toBe("BUTTON");
});

test("expande e recolhe manual e FAQ com controles e regiões identificados", () => {
  open("/ajuda");
  const controls = [
    [button("Sessões de utilização"), "Confirmar início"],
    [button("Por que o Dashboard não mudou depois de alterar um filtro?"), "último recorte aplicado"],
  ];
  for (const [summary, expected] of controls) {
    const region = document.getElementById(summary.getAttribute("aria-controls"));
    expect(region.getAttribute("aria-labelledby")).toBe(summary.id);
    expect(region.getAttribute("role")).toBe("region");
    expect(summary.closest("h3")).toBeTruthy();
    expect(summary.getAttribute("aria-expanded")).toBe("false");
    act(() => summary.focus());
    expect(document.activeElement).toBe(summary);
    act(() => summary.click());
    expect(summary.getAttribute("aria-expanded")).toBe("true");
    expect(region.textContent).toContain(expected);
    act(() => summary.click());
    expect(summary.getAttribute("aria-expanded")).toBe("false");
  }
});

test("apresenta a legenda textual e as quantidades dos dois laboratórios", () => {
  open("/ajuda");
  act(() => button("Laboratórios e mapas virtuais").click());
  const legend = container.querySelector('[aria-label="Legenda dos estados dos computadores"]');
  expect([...legend.querySelectorAll("li")].map((item) => item.textContent)).toEqual([
    "Branco — computador disponível", "Azul — computador ocupado", "Vermelho — computador em manutenção",
  ]);
  const region = document.getElementById(button("Laboratórios e mapas virtuais").getAttribute("aria-controls"));
  expect(region.textContent).toContain("Delta Lab · 15 computadores");
  expect(region.textContent).toContain("Carnaúba Lab · 24 computadores");
});

test("carrega e expande conteúdo sem consultar o Firestore", () => {
  open("/ajuda");
  act(() => button("Relatórios institucionais").click());
  act(() => button("Anotações").click());
  expect(container.querySelector("main").textContent).toContain("Gerar Relatório (PDF)");
  for (const operation of [getDoc, getDocs, getDocsFromServer, onSnapshot]) {
    expect(operation).not.toHaveBeenCalled();
  }
});
