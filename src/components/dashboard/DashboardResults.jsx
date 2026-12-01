import {
  Box, Card, Stack, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, Tooltip, Typography,
} from "@mui/material";
import { useTheme } from "@mui/material/styles";
import GroupsOutlined from "@mui/icons-material/GroupsOutlined";
import LoginOutlined from "@mui/icons-material/LoginOutlined";
import ScheduleOutlined from "@mui/icons-material/ScheduleOutlined";
import TimerOutlined from "@mui/icons-material/TimerOutlined";
import { formatAnalyticsDuration } from "../../domain/analytics/formatDuration";
import { formatComputer, labName } from "../../domain/sessions/labs";

const number = new Intl.NumberFormat("pt-BR");
const percentage = new Intl.NumberFormat("pt-BR", { style: "percent", maximumFractionDigits: 1 });
const weekdays = {
  seg: "Segunda-feira", ter: "Terça-feira", qua: "Quarta-feira", qui: "Quinta-feira",
  sex: "Sexta-feira", sab: "Sábado", dom: "Domingo",
};

const indicators = [
  { key: "accessCount", label: "Total de acessos", detail: "Sessões iniciadas no recorte", icon: LoginOutlined, format: number.format },
  { key: "distinctPersonCount", label: "Usuários distintos", detail: "Pessoas com acessos no recorte", icon: GroupsOutlined, format: number.format },
  { key: "totalMilliseconds", label: "Tempo total de utilização", detail: "Tempo de sessões encerradas no recorte", icon: ScheduleOutlined, format: formatAnalyticsDuration },
  { key: "averageMilliseconds", label: "Duração média", detail: "Por sessão encerrada com tempo no recorte", icon: TimerOutlined, format: formatAnalyticsDuration },
];

const chartGrid = {
  display: "grid", gap: 2, gridTemplateColumns: "minmax(0, 1fr)",
};

function Panel({ title, titleId, children }) {
  return (
    <Card component="section" aria-labelledby={titleId}>
      <Stack spacing={2} sx={{ p: { xs: 2, sm: 2.5 } }}>
        <Typography component="h2" variant="h3" id={titleId}>{title}</Typography>
        {children}
      </Stack>
    </Card>
  );
}

function WeekdayChart({ data }) {
  const scale = Math.max(1, ...data.map(({ accessCount }) => accessCount));
  return (
    <Panel title="Acessos por dia da semana" titleId="weekday-chart">
      <Box component="ul" aria-label="Acessos de segunda-feira a domingo" sx={{
        display: "grid", gridTemplateColumns: "repeat(7, minmax(0, 1fr))", gap: { xs: 0.5, sm: 1 },
        listStyle: "none", p: 0, m: 0,
      }}>
        {data.map(({ day, accessCount }) => (
          <Box component="li" key={day} sx={{ minWidth: 0 }}>
            <Tooltip title={`${weekdays[day]} · ${number.format(accessCount)} ${accessCount === 1 ? "acesso" : "acessos"}`} arrow>
              <Stack tabIndex={0} alignItems="stretch" spacing={0.5} sx={{ borderRadius: 1, textAlign: "center" }}>
                <Box aria-hidden="true" sx={{
                  display: "flex", alignItems: "end", justifyContent: "center", height: 146,
                  borderBottom: 1, borderColor: "divider",
                }}>
                  <Box sx={{
                    width: "68%", maxWidth: 38, bgcolor: accessCount ? "primary.main" : "divider",
                    height: accessCount ? `${accessCount / scale * 100}%` : 2, minHeight: 2, borderRadius: "5px 5px 0 0",
                  }} />
                </Box>
                <Typography variant="caption" color="text.secondary">{day}</Typography>
                <Typography variant="caption" sx={{ fontWeight: 700 }}>{number.format(accessCount)}</Typography>
              </Stack>
            </Tooltip>
          </Box>
        ))}
      </Box>
    </Panel>
  );
}

function LaboratoryChart({ data, total }) {
  const theme = useTheme();
  const colors = { delta: theme.palette.primary.main, carnauba: "#17786F" };
  return (
    <Panel title="Distribuição por laboratório" titleId="lab-chart">
      {total === 0 ? (
        <Typography variant="body2" color="text.secondary">Nenhum acesso registrado no recorte.</Typography>
      ) : (
        <Stack direction="row" useFlexGap flexWrap="wrap" alignItems="center" justifyContent="center" spacing={2} sx={{ minHeight: 190 }}>
          <Box aria-hidden="true" sx={{
            width: 148, height: 148, borderRadius: "50%", display: "grid", placeItems: "center", flexShrink: 0,
            background: `conic-gradient(${colors.delta} 0 ${data[0].percentage}%, ${colors.carnauba} ${data[0].percentage}% 100%)`,
          }}>
            <Stack alignItems="center" justifyContent="center" sx={{ bgcolor: "background.paper", width: 104, height: 104, borderRadius: "50%" }}>
              <Typography variant="h2">{number.format(total)}</Typography>
              <Typography variant="caption" color="text.secondary">acessos</Typography>
            </Stack>
          </Box>
          <Stack component="ul" spacing={1.25} sx={{ p: 0, m: 0, listStyle: "none" }}>
            {data.map((lab) => (
              <Stack component="li" key={lab.labId} direction="row" spacing={1} alignItems="flex-start">
                <Box aria-hidden="true" sx={{ width: 10, height: 10, borderRadius: "50%", bgcolor: colors[lab.labId], mt: "7px" }} />
                <Box>
                  <Typography variant="body2" sx={{ fontWeight: 650 }}>{labName(lab.labId)}</Typography>
                  <Typography variant="caption" color="text.secondary">
                    {number.format(lab.accessCount)} {lab.accessCount === 1 ? "acesso" : "acessos"} · {percentage.format(lab.percentage / 100)}
                  </Typography>
                </Box>
              </Stack>
            ))}
          </Stack>
        </Stack>
      )}
    </Panel>
  );
}

function clockHour(hour) {
  return `${String(hour).padStart(2, "0")}h`;
}

function BusiestHours({ data }) {
  const busiest = data.filter(({ totalMilliseconds }) => totalMilliseconds > 0)
    .sort((a, b) => b.totalMilliseconds - a.totalMilliseconds || a.hour - b.hour).slice(0, 5);
  return (
    <Panel title="Horários de maior utilização" titleId="busiest-hours">
      {busiest.length === 0 ? (
        <Typography variant="body2" color="text.secondary">Nenhum tempo de utilização no recorte.</Typography>
      ) : (
        <Stack component="ol" spacing={1.5} sx={{ listStyle: "none", p: 0, m: 0 }}>
          {busiest.map(({ hour, totalMilliseconds }) => (
            <Stack component="li" key={hour} spacing={0.5}>
              <Stack direction="row" justifyContent="space-between" spacing={1}>
                <Typography variant="body2">{clockHour(hour)}–{clockHour(hour + 1)}</Typography>
                <Typography variant="body2" sx={{ fontWeight: 650, textAlign: "right" }}>{formatAnalyticsDuration(totalMilliseconds)}</Typography>
              </Stack>
              <Box aria-hidden="true" sx={{ bgcolor: "institutional.soft", height: 7, borderRadius: 1 }}>
                <Box sx={{ bgcolor: "primary.main", borderRadius: 1, height: "100%", width: `${totalMilliseconds / busiest[0].totalMilliseconds * 100}%` }} />
              </Box>
            </Stack>
          ))}
        </Stack>
      )}
    </Panel>
  );
}

function ComputerRanking({ data }) {
  return (
    <Panel title="Top 5 computadores mais utilizados" titleId="computer-ranking">
      {data.length === 0 ? (
        <Typography variant="body2" color="text.secondary">Nenhum computador com utilização no recorte.</Typography>
      ) : (
        <TableContainer>
          <Table size="small" aria-labelledby="computer-ranking">
            <TableHead>
              <TableRow>
                <TableCell scope="col">Pos.</TableCell><TableCell scope="col">Computador</TableCell>
                <TableCell scope="col">Laboratório</TableCell><TableCell scope="col" align="right">Tempo</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {data.map(({ computerId, pcNumber, labId, totalMilliseconds }, index) => (
                <TableRow key={computerId}>
                  <TableCell>{index + 1}</TableCell><TableCell>{formatComputer(pcNumber)}</TableCell>
                  <TableCell>{labName(labId)}</TableCell><TableCell align="right">{formatAnalyticsDuration(totalMilliseconds)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      )}
    </Panel>
  );
}

export default function DashboardResults({ analytics }) {
  return (
    <Stack spacing={2} sx={{ containerType: "inline-size", containerName: "dashboard-results" }}>
      <Box component="section" aria-label="Indicadores principais" sx={{
        ...chartGrid,
        "@container dashboard-results (min-width: 420px)": { gridTemplateColumns: "repeat(2, minmax(0, 1fr))" },
        "@container dashboard-results (min-width: 800px)": { gridTemplateColumns: "repeat(4, minmax(0, 1fr))" },
      }}>
        {indicators.map(({ key, label, detail, icon: Icon, format }) => (
          <Card key={key}>
            <Stack spacing={1} sx={{ p: 2, height: "100%" }}>
              <Stack direction="row" spacing={1} alignItems="center">
                <Box sx={{ display: "grid", placeItems: "center", width: 34, height: 34, flexShrink: 0, borderRadius: 1.5, bgcolor: "institutional.soft", color: "primary.main" }}>
                  <Icon fontSize="small" />
                </Box>
                <Typography component="h2" variant="body2" sx={{ fontWeight: 700 }}>{label}</Typography>
              </Stack>
              <Typography variant="h2" component="p" sx={{ overflowWrap: "anywhere" }}>{format(analytics[key])}</Typography>
              <Typography variant="caption" color="text.secondary" sx={{ flex: 1 }}>{detail}</Typography>
            </Stack>
          </Card>
        ))}
      </Box>
      <Box sx={{
        ...chartGrid,
        "@container dashboard-results (min-width: 790px)": { gridTemplateColumns: "minmax(0, 3fr) minmax(0, 2fr)" },
      }}>
        <WeekdayChart data={analytics.accessByWeekday} />
        <LaboratoryChart data={analytics.accessByLab} total={analytics.accessCount} />
      </Box>
      <Box sx={{
        ...chartGrid,
        "@container dashboard-results (min-width: 790px)": { gridTemplateColumns: "minmax(0, 9fr) minmax(0, 11fr)" },
      }}>
        <BusiestHours data={analytics.usageByHour} />
        <ComputerRanking data={analytics.topComputers} />
      </Box>
    </Stack>
  );
}
