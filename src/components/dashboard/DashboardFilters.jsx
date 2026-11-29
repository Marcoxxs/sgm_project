import { Box, Button, Card, Stack, TextField, Typography } from "@mui/material";
import FilterAltOutlined from "@mui/icons-material/FilterAltOutlined";
import { analyticsCalendar } from "../../domain/analytics/calendar";
import { academicCatalog } from "../../domain/people/academicCatalog";
import { labs } from "../../domain/sessions/labs";

const periods = [
  { id: "week", label: "Semanal" }, { id: "month", label: "Mensal" },
  { id: "semester", label: "Semestral" }, { id: "custom", label: "Personalizado" },
];
const shifts = Object.entries(analyticsCalendar.usageShifts).map(([id, { label, start, end }]) => ({
  id, label: `${label} (${start}–${end})`,
}));
const fieldGrid = {
  display: "grid", gap: { xs: 1.5, sm: 2 },
  gridTemplateColumns: "minmax(0, 1fr)",
  "@container dashboard-filters (min-width: 400px)": { gridTemplateColumns: "repeat(2, minmax(0, 1fr))" },
  "@container dashboard-filters (min-width: 690px)": { gridTemplateColumns: "repeat(4, minmax(0, 1fr))" },
};
const pairedFields = {
  display: "grid", gap: { xs: 1.5, sm: 2 },
  gridTemplateColumns: "minmax(0, 1fr)",
  "@container dashboard-filters (min-width: 400px)": { gridTemplateColumns: "repeat(2, minmax(0, 1fr))" },
};

function SelectField({ label, field, options, all, ...props }) {
  return (
    <TextField size="small" select label={label} {...field} {...props} slotProps={{ select: { native: true }, inputLabel: { shrink: true } }}>
      {all && <option value="">{all}</option>}
      {options.map(({ id, label: optionLabel }) => <option key={id} value={id}>{optionLabel}</option>)}
    </TextField>
  );
}

function InputField({ field, label, type }) {
  return <TextField size="small" type={type} label={label} {...field} slotProps={{ inputLabel: { shrink: true } }} />;
}

export default function DashboardFilters({ draft, onChange, onApply, onClear }) {
  const field = (name) => ({ name, value: draft[name], onChange: (event) => onChange(name, event.target.value) });

  return (
    <Card component="section" aria-labelledby="dashboard-filters" sx={{ containerType: "inline-size", containerName: "dashboard-filters" }}>
      <Stack component="form" noValidate spacing={1.5} onSubmit={onApply} sx={{ p: 2 }}>
        <Typography component="h2" variant="h3" id="dashboard-filters">Filtros</Typography>
        <Box sx={fieldGrid}>
          <SelectField label="Período" field={field("kind")} options={periods} />
          <SelectField label="Curso" field={field("course")} options={academicCatalog.courses} all="Todos os cursos" />
          <SelectField label="Laboratório" field={field("labId")} options={labs.map(({ id, name }) => ({ id, label: name }))} all="Todos os laboratórios" />
          <SelectField label="Turno de utilização" field={field("usageShift")} options={shifts} all="Todos os turnos" />
        </Box>
        <Box sx={{
          display: "grid", alignItems: "end", gap: { xs: 1.5, sm: 2 },
          gridTemplateColumns: "minmax(0, 1fr)",
          "@container dashboard-filters (min-width: 620px)": { gridTemplateColumns: "repeat(2, minmax(0, 1fr))" },
          "@container dashboard-filters (min-width: 850px)": { gridTemplateColumns: "repeat(3, minmax(0, 1fr))" },
        }}>
          <Box sx={draft.kind === "custom" || draft.kind === "semester" ? pairedFields : { display: "grid" }}>
            {draft.kind === "week" && <InputField label="Data de referência da semana" type="date" field={field("weekDate")} />}
            {draft.kind === "month" && <InputField label="Mês de referência" type="month" field={field("month")} />}
            {draft.kind === "semester" && (
              <>
                <SelectField label="Semestre" field={field("semester")} options={[
                  { id: "1", label: "Primeiro semestre" }, { id: "2", label: "Segundo semestre" },
                ]} />
                <InputField label="Ano do semestre" type="number" field={field("semesterYear")} />
              </>
            )}
            {draft.kind === "custom" && (
              <>
                <InputField label="Data inicial" type="date" field={field("startDate")} />
                <InputField label="Data final" type="date" field={field("endDate")} />
              </>
            )}
          </Box>
          <Box component="fieldset" sx={{ border: 0, p: 0, m: 0, minWidth: 0 }}>
            <Typography component="legend" variant="body2" color="text.secondary" sx={{ p: 0, mb: 0.75, fontWeight: 650 }}>
              Intervalo de horários (opcional)
            </Typography>
            <Box sx={pairedFields}>
              <InputField label="Hora inicial" type="time" field={field("startTime")} />
              <InputField label="Hora final" type="time" field={field("endTime")} />
            </Box>
          </Box>
          <Stack direction={{ xs: "column", sm: "row" }} justifyContent="flex-end" spacing={1} sx={{
            "@container dashboard-filters (620px <= width < 850px)": { gridColumn: "1 / -1" },
          }}>
            <Button variant="outlined" onClick={onClear}>Limpar filtros</Button>
            <Button type="submit" variant="contained" startIcon={<FilterAltOutlined />}>Filtrar</Button>
          </Stack>
        </Box>
      </Stack>
    </Card>
  );
}
