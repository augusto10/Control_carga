import type { ReactNode } from 'react';
import { Box, Grid, Paper, Stack, Typography } from '@mui/material';
import { Bar, Doughnut } from 'react-chartjs-2';
import { Chart as ChartJS, ArcElement, BarElement, CategoryScale, Legend, LinearScale, Tooltip } from 'chart.js';
import type { Plugin } from 'chart.js';
import { Boxes, Info, Scale, TrendingUp, Truck } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

ChartJS.register(ArcElement, BarElement, CategoryScale, Legend, LinearScale, Tooltip);
export type ChartData = { carriers: { label: string; value: number }[]; months: { label: string; value: number }[]; kinds: { label: string; value: number }[]; kindCarrier: { kind: string; carrier: string; count: number; amountCents: number }[]; differences: { label: string; value: number }[] };
const palette = ['#123A70', '#2179D8', '#63B3EF', '#A1D2F5', '#365D93', '#748BA8'];
const money = (cents: number) => (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const compactMoney = (cents: number) => (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', notation: 'compact', maximumFractionDigits: 1 });
const percentage = (value: number) => value.toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + '%';
const base = { responsive: true, maintainAspectRatio: false, animation: false as const, plugins: { legend: { display: false } } };
const grid = { color: '#EAF0F7', drawTicks: false };
const ticks = { color: '#5B6B82', font: { size: 11, family: 'Segoe UI, Arial, sans-serif' } };
const valueLabels: Plugin<'bar'> = {
  id: 'freightMonthlyValueLabels',
  afterDatasetsDraw(chart) {
    if (chart.data.labels && chart.data.labels.length > 12) return;
    const { ctx } = chart;
    ctx.save(); ctx.fillStyle = '#101F38'; ctx.font = '600 11px "Segoe UI", Arial, sans-serif'; ctx.textAlign = 'center';
    chart.getDatasetMeta(0).data.forEach((element, index) => {
      const value = chart.data.datasets[0].data[index];
      if (typeof value !== 'number') return;
      const point = element.tooltipPosition(false);
      if (point.x === null || point.y === null) return;
      ctx.fillText(compactMoney(value), point.x, Math.max(14, point.y - 10));
    });
    ctx.restore();
  },
};

export function Panel({ title, detail, icon: Icon, empty, children }: { title: string; detail: string; icon?: LucideIcon; empty: boolean; children: ReactNode }) {
  return <Paper elevation={0} component="section" sx={{ p: { xs: 2, md: 2.5 }, height: '100%', minWidth: 0, borderRadius: '12px', background: '#fff', border: '1px solid #EDF1F8', boxShadow: '0 2px 10px rgba(16,31,56,.025)' }}>
    <Stack direction="row" alignItems="center" spacing={1} sx={{ mb: 0.5 }}>
      {Icon ? <Icon size={23} strokeWidth={1.9} color="#101F38" aria-hidden="true" /> : (
        <svg width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="#101F38" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="m3 17 6-6 4 4 8-10M15 5h6v6" />
        </svg>
      )}
      <Typography component="h2" variant="subtitle1" fontWeight={750} color="#101F38">{title}</Typography>
    </Stack>
    <Typography variant="caption" component="p" color="text.secondary" sx={{ mb: 2 }}>{detail}</Typography>
    <Box sx={{ height: { xs: 260, md: 210 }, minWidth: 0, display: empty ? 'grid' : 'block', placeItems: 'center' }}>{empty ? <Typography variant="body2" color="text.secondary" textAlign="center">Nenhum documento para os filtros selecionados.</Typography> : children}</Box>
  </Paper>;
}

export default function Charts({ data }: { data: ChartData }) {
  const total = data.carriers.reduce((sum, item) => sum + item.value, 0);
  const count = data.kinds.reduce((sum, item) => sum + item.value, 0);
  const carriers = [...data.carriers].sort((a, b) => b.value - a.value);
  const leading = carriers[0];
  const circular = total > 0 && data.carriers.every(item => item.value >= 0);
  return <Stack spacing={1.5}>
    <Grid container spacing={1.5}>
      <Grid item xs={12} lg={7}><Panel title="Evolução mensal" icon={TrendingUp} detail="Total cobrado por mês de emissão" empty={!data.months.length}>
        <Bar aria-label="Total cobrado por mês de emissão" role="img" plugins={[valueLabels]} data={{
          labels: data.months.map(item => item.label === 'Sem data' ? item.label : `${item.label.slice(5, 7)}/${item.label.slice(0, 4)}`),
          datasets: [{ label: 'Total cobrado', data: data.months.map(item => item.value), backgroundColor: '#123A70', hoverBackgroundColor: '#2179D8', borderRadius: 3, maxBarThickness: 48 }],
        }} options={{ ...base, layout: { padding: { top: 25 } }, scales: {
          x: { grid: { display: false }, border: { display: false }, ticks },
          y: { beginAtZero: true, grace: '15%', grid, border: { display: false }, ticks: { ...ticks, maxTicksLimit: 5, callback: value => compactMoney(Number(value)) } },
        }, plugins: { ...base.plugins, tooltip: { callbacks: { label: context => money(context.parsed.y ?? 0) } } } }} />
      </Panel></Grid>
      <Grid item xs={12} lg={5}><Panel title="Por transportadora" icon={Truck} detail={`Total cobrado: ${money(total)}`} empty={!data.carriers.length}>
        {circular ? <Stack direction="row" alignItems="center" spacing={2} sx={{ height: '100%', minWidth: 0 }}>
          <Box sx={{ position: 'relative', width: '52%', minWidth: 0, height: '100%', maxHeight: 210 }}>
            <Doughnut aria-label="Participação de cada transportadora no valor cobrado" role="img" data={{ labels: carriers.map(item => item.label), datasets: [{ data: carriers.map(item => item.value), backgroundColor: carriers.map((_, index) => palette[index % palette.length]), borderWidth: 0, hoverOffset: 4 }] }} options={{ ...base, cutout: '66%', layout: { padding: 5 }, plugins: { ...base.plugins, tooltip: { callbacks: { label: context => `${context.label}: ${money(Number(context.raw))} (${percentage(Number(context.raw) / total * 100)})` } } } }} />
            <Box aria-hidden="true" sx={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', flexDirection: 'column', pointerEvents: 'none', textAlign: 'center' }}>
              <Typography sx={{ color: '#101F38', fontWeight: 800, fontSize: { xs: '1.6rem', md: '1.9rem' }, lineHeight: 1.1 }}>{percentage((leading?.value || 0) / total * 100)}</Typography>
              <Typography variant="caption" sx={{ color: '#101F38', maxWidth: 80, mt: 0.5, lineHeight: 1.2 }}>do valor cobrado</Typography>
            </Box>
          </Box>
          <Stack spacing={1.5} sx={{ flex: 1, minWidth: 0, maxHeight: 210, overflowY: 'auto' }}>
            {carriers.map((item, index) => <Stack key={item.label} direction="row" alignItems="flex-start" spacing={0.75}>
              <Box sx={{ width: 9, height: 9, mt: 0.6, flexShrink: 0, borderRadius: '50%', bgcolor: palette[index % palette.length] }} />
              <Box sx={{ flex: 1, minWidth: 0 }}><Typography variant="caption" component="p" sx={{ color: '#101F38', fontWeight: 600, overflowWrap: 'anywhere' }}>{item.label}</Typography><Typography variant="caption" color="text.secondary">{money(item.value)}</Typography></Box>
              <Typography variant="caption" sx={{ color: '#101F38', fontWeight: 700, flexShrink: 0 }}>{percentage(item.value / total * 100)}</Typography>
            </Stack>)}
          </Stack>
        </Stack> : <Bar aria-label="Valores cobrados por transportadora" role="img" data={{ labels: carriers.map(item => item.label), datasets: [{ data: carriers.map(item => item.value), backgroundColor: palette, borderRadius: 3, maxBarThickness: 40 }] }} options={{ ...base, indexAxis: 'y', scales: { x: { grid, ticks: { ...ticks, callback: value => compactMoney(Number(value)) } }, y: { grid: { display: false }, ticks } }, plugins: { ...base.plugins, tooltip: { callbacks: { label: context => money(context.parsed.x ?? 0) } } } }} />}
      </Panel></Grid>
      <Grid item xs={12} lg={6}><Panel title="Tipos de frete" icon={Boxes} detail={`${count} documentos classificados; valores pagos por transportadora`} empty={!data.kinds.length}>
        <Bar aria-label="Valores pagos por tipo de frete e transportadora" role="img" data={{ labels: data.kinds.map(item => item.label), datasets: [...new Set(data.kindCarrier.map(item => item.carrier))].map((carrier, index) => ({
          label: carrier, data: data.kinds.map(kind => data.kindCarrier.find(item => item.kind === kind.label && item.carrier === carrier)?.amountCents || 0), backgroundColor: palette[index % palette.length], borderRadius: 2, maxBarThickness: 26,
        })) }} options={{ ...base, indexAxis: 'y', scales: {
          x: { beginAtZero: true, stacked: true, grid, border: { display: false }, ticks: { ...ticks, callback: value => compactMoney(Number(value)) } },
          y: { stacked: true, grid: { display: false }, border: { display: false }, ticks },
        }, plugins: {
          legend: { display: true, position: 'bottom', labels: { usePointStyle: true, pointStyle: 'circle', boxWidth: 7, boxHeight: 7, color: '#101F38', padding: 15, font: { size: 11 } } },
          tooltip: { callbacks: { label: context => {
            const item = data.kindCarrier.find(item => item.kind === data.kinds[context.dataIndex]?.label && item.carrier === context.dataset.label);
            return `${context.dataset.label}: ${money(item?.amountCents || 0)} pagos em ${item?.count || 0} CTRCs`;
          } } },
        } }} />
      </Panel></Grid>
      <Grid item xs={12} lg={6}><Panel title="Diferença por transportadora" icon={Scale} detail="Cobrado menos referência nos documentos calculáveis" empty={!data.differences.length}>
        <Bar aria-label="Diferença entre cobrado e referência por transportadora" role="img" data={{ labels: data.differences.map(item => item.label), datasets: [{ data: data.differences.map(item => item.value), backgroundColor: data.differences.map(item => item.value > 0 ? '#D63D48' : item.value < 0 ? '#2EAD63' : '#94A3B8'), borderRadius: 3, maxBarThickness: 34 }] }} options={{ ...base, indexAxis: 'y', scales: {
          x: { grid, border: { display: false }, ticks: { ...ticks, callback: value => compactMoney(Number(value)) } },
          y: { grid: { display: false }, border: { display: false }, ticks },
        }, plugins: { ...base.plugins, tooltip: { callbacks: { label: context => money(context.parsed.x ?? 0) } } } }} />
      </Panel></Grid>
    </Grid>
    <Stack direction="row" alignItems="flex-start" spacing={1.25} sx={{ p: 2, borderRadius: '12px', bgcolor: '#0E203C', color: '#DCEBFF' }}>
      <Info size={20} style={{ flexShrink: 0, marginTop: 1 }} aria-hidden="true" />
      <Typography variant="caption" sx={{ color: 'inherit', lineHeight: 1.6 }}>Diferença positiva indica cobrança acima da referência; negativa indica cobrança abaixo. Tarifas são referências operacionais.</Typography>
    </Stack>
  </Stack>;
}
