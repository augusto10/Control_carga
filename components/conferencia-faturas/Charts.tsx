import { Box, Grid, Paper, Stack, Typography } from '@mui/material';
import { Bar, Line } from 'react-chartjs-2';
import { Chart as ChartJS, BarElement, CategoryScale, Filler, Legend, LineElement, LinearScale, PointElement, Tooltip } from 'chart.js';
ChartJS.register(BarElement, CategoryScale, Filler, Legend, LineElement, LinearScale, PointElement, Tooltip);

export type ChartData = { carriers: { label: string; value: number }[]; months: { label: string; value: number }[]; kinds: { label: string; value: number }[]; kindCarrier: { kind: string; carrier: string; count: number; amountCents: number }[]; differences: { label: string; value: number }[] };
const palette = ['#2563eb', '#0f766e', '#b7791f', '#7c3aed', '#0891b2', '#64748b'];
const money = (cents: number) => (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const base = { responsive: true, maintainAspectRatio: false, animation: false as const, plugins: { legend: { display: false } } };
const grid = { color: '#e6edf4' };
function Panel({ title, detail, empty, children }: { title: string; detail: string; empty: boolean; children: React.ReactNode }) {
  return <Paper variant="outlined" sx={{ p: { xs: 2, md: 3 }, height: '100%', borderRadius: 3, borderColor: '#dfe7ef' }}>
    <Typography component="h2" variant="subtitle1" fontWeight={700} color="#183153">{title}</Typography>
    <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>{detail}</Typography>
    <Box sx={{ height: 255, display: empty ? 'grid' : 'block', placeItems: 'center' }}>{empty ? <Typography color="text.secondary">Nenhum documento para os filtros selecionados.</Typography> : children}</Box>
  </Paper>;
}
export default function Charts({ data }: { data: ChartData }) {
  const total = data.carriers.reduce((sum, item) => sum + item.value, 0);
  const count = data.kinds.reduce((sum, item) => sum + item.value, 0);
  return <Stack spacing={2.5}>
    <Box><Typography component="h2" variant="h6" fontWeight={700} color="#183153">Visão dos fretes</Typography><Typography variant="body2" color="text.secondary">Valores dos documentos que atendem aos filtros selecionados.</Typography></Box>
    <Grid container spacing={2.5}>
      <Grid item xs={12} lg={6}><Panel title="Cobrado por transportadora" detail={`Total cobrado: ${money(total)}`} empty={!data.carriers.length}>
        <Bar data={{ labels: data.carriers.map(item => item.label), datasets: [{ data: data.carriers.map(item => item.value), backgroundColor: palette, borderRadius: 6, maxBarThickness: 48 }] }} options={{ ...base, indexAxis: 'y', scales: { x: { grid, ticks: { callback: value => money(Number(value)) } }, y: { grid: { display: false } } }, plugins: { ...base.plugins, tooltip: { callbacks: { label: context => money(context.parsed.x ?? 0) } } } }} />
      </Panel></Grid>
      <Grid item xs={12} lg={6}><Panel title="Evolução mensal" detail="Total cobrado por mês de emissão" empty={!data.months.length}>
        <Line data={{ labels: data.months.map(item => item.label === 'Sem data' ? item.label : `${item.label.slice(5, 7)}/${item.label.slice(0, 4)}`), datasets: [{ data: data.months.map(item => item.value), borderColor: palette[0], backgroundColor: 'rgba(37,99,235,.10)', fill: true, tension: .3, pointRadius: 4, pointHoverRadius: 6 }] }} options={{ ...base, scales: { x: { grid: { display: false } }, y: { beginAtZero: true, grid, ticks: { callback: value => money(Number(value)) } } }, plugins: { ...base.plugins, tooltip: { callbacks: { label: context => money(context.parsed.y ?? 0) } } } }} />
      </Panel></Grid>
      <Grid item xs={12} lg={6}>
        <Panel title="Tipos de frete" detail={`${count} documentos classificados; valores pagos por transportadora`} empty={!data.kinds.length}>
          <Bar
            data={{
              labels: data.kinds.map(item => item.label),
              datasets: [...new Set(data.kindCarrier.map(item => item.carrier))].map((carrier, index) => ({
                label: carrier,
                data: data.kinds.map(kind => data.kindCarrier.find(item => item.kind === kind.label && item.carrier === carrier)?.amountCents || 0),
                backgroundColor: palette[index % palette.length], borderRadius: 4, maxBarThickness: 22,
              })),
            }}
            options={{
              ...base, indexAxis: 'y',
              scales: {
                x: { beginAtZero: true, stacked: true, grid, ticks: { callback: value => money(Number(value)) } },
                y: { stacked: true, grid: { display: false } },
              },
              plugins: {
                legend: { display: true },
                tooltip: { callbacks: { label: context => {
                  const item = data.kindCarrier.find(item => item.kind === data.kinds[context.dataIndex]?.label && item.carrier === context.dataset.label);
                  return `${context.dataset.label}: ${money(item?.amountCents || 0)} pagos em ${item?.count || 0} CTRCs`;
                } } },
              },
            }}
          />
        </Panel>
      </Grid>
      <Grid item xs={12} lg={6}><Panel title="Diferença por transportadora" detail="Cobrado menos referência nos documentos calculáveis" empty={!data.differences.length}>
        <Bar data={{ labels: data.differences.map(item => item.label), datasets: [{ data: data.differences.map(item => item.value), backgroundColor: data.differences.map(item => item.value > 0 ? '#dc2626' : item.value < 0 ? '#0f766e' : '#94a3b8'), borderRadius: 6, maxBarThickness: 48 }] }} options={{ ...base, indexAxis: 'y', scales: { x: { grid, ticks: { callback: value => money(Number(value)) } }, y: { grid: { display: false } } }, plugins: { ...base.plugins, tooltip: { callbacks: { label: context => money(context.parsed.x ?? 0) } } } }} />
      </Panel></Grid>
    </Grid>
    <Typography variant="caption" color="text.secondary">Diferença positiva indica cobrança acima da referência; negativa indica cobrança abaixo. Tarifas são referências operacionais.</Typography>
  </Stack>;
}
