import { expect, test } from "vitest";
import { academicCatalog } from "./academicCatalog";
import { normalizePerson, validatePerson } from "./people";

function errorsFor(input) {
  return validatePerson(normalizePerson({
    type: "student",
    name: "Ana de Teste",
    registration: "001",
    course: academicCatalog.courses[0].id,
    courseShift: academicCatalog.shifts[0].id,
    academicPeriod: 1,
    ...input,
  }), academicCatalog);
}

test.each([3, 120])("aceita nome com %i caracteres", (length) => {
  expect(errorsFor({ name: "Á".repeat(length) })).toEqual({});
});

test.each([2, 121])("rejeita nome com %i caracteres", (length) => {
  expect(errorsFor({ name: "Á".repeat(length) }).name).toMatch(/3 a 120/);
});

test("valida as duas fronteiras do nome após normalização", () => {
  expect(errorsFor({ name: "각".repeat(80) })).toEqual({});
  expect(errorsFor({ name: "각".repeat(81) }).name).toMatch(/após a normalização/);
  expect(errorsFor({ name: "\u0301".repeat(3) }).name).toMatch(/após a normalização/);
});

test("aceita de um a vinte dígitos e preserva zeros à esquerda", () => {
  expect(errorsFor({ registration: "0" })).toEqual({});
  const registration = "0".repeat(19) + "1";
  expect(errorsFor({ registration })).toEqual({});
  expect(normalizePerson({ type: "student", registration }).registration).toBe(registration);
  expect(errorsFor({ registration: "1".repeat(21) }).registration).toMatch(/20 dígitos/);
  expect(errorsFor({ registration: "1A" }).registration).toMatch(/apenas números/);
});
