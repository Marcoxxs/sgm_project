export const normalizeIdentifier = (value) => String(value ?? "").trim().toUpperCase();
export const isRegistration = (value) => /^\d+$/.test(value);
export const isVisitorCode = (value) => /^VIS-\d{4}$/.test(value);

export const normalizeText = (value) => String(value ?? "")
  .normalize("NFD")
  .replace(/\p{Diacritic}/gu, "")
  .toLocaleLowerCase("pt-BR");

export const personIdentifier = (person) => person.registration ?? person.visitorCode;

export function normalizePerson(input) {
  const name = String(input.name ?? "").trim().replace(/\s+/g, " ");
  return {
    type: input.type,
    name,
    nameNormalized: normalizeText(name),
    ...(input.type === "student" && {
      registration: normalizeIdentifier(input.registration),
      course: String(input.course ?? ""),
      academicPeriod: String(input.academicPeriod ?? "").trim(),
      courseShift: String(input.courseShift ?? ""),
    }),
  };
}

export function validatePerson(person, catalog) {
  const errors = {};
  const nameLength = [...person.name].length;
  const normalizedLength = [...person.nameNormalized].length;
  if (!nameLength) errors.name = "Informe o nome completo.";
  else if (nameLength < 3 || nameLength > 120) errors.name = "Use de 3 a 120 caracteres no nome.";
  else if (normalizedLength < 3 || normalizedLength > 240) {
    errors.name = "O nome precisa ter de 3 a 240 caracteres após a normalização. Confira os caracteres digitados.";
  }
  if (person.type !== "student") return errors;

  if (!person.registration) errors.registration = "Informe a matrícula.";
  else if (!isRegistration(person.registration)) errors.registration = "Use apenas números na matrícula.";
  else if (person.registration.length > 20) errors.registration = "Use até 20 dígitos na matrícula.";

  if (!person.course) errors.course = "Selecione o curso.";
  else if (!catalog.courses.some(({ id }) => id === person.course)) errors.course = "Selecione um curso da lista oficial.";

  if (!person.academicPeriod) errors.academicPeriod = "Selecione o período acadêmico.";
  else if (!catalog.periods.includes(Number(person.academicPeriod))) {
    errors.academicPeriod = `Selecione um período entre ${catalog.periods[0]}º e ${catalog.periods[catalog.periods.length - 1]}º.`;
  }

  if (!person.courseShift) errors.courseShift = "Selecione o turno acadêmico.";
  else if (!catalog.shifts.some(({ id }) => id === person.courseShift)) errors.courseShift = "Selecione um turno da lista oficial.";
  return errors;
}

export class PersonValidationError extends Error {
  constructor(fields) {
    super("Confira os campos indicados.");
    this.fields = fields;
  }
}
