import { Grid, Paper, Stack, Typography } from '@mui/material';
import { BarChart3, Calculator, ClipboardList, TrendingUp } from 'lucide-react';
import { currency } from '@/lib/conferencia-faturas/client';
import type { summarize } from '@/lib/conferencia-faturas/report';

const cardMoney = (cents: number | undefined) => cents === undefined || Math.abs(cents) < 10000000
  ? currency(cents)
  : (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', notation: 'compact', maximumFractionDigits: 1 });

export default function SummaryCards({ summary }: { summary?: ReturnType<typeof summarize> }) {
  const cards = [
    { label: 'Total cobrado', value: cardMoney(summary?.chargedCents), fullValue: currency(summary?.chargedCents), detail: `${summary?.count || 0} documentos`, icon: BarChart3, color: '#0E2445' },
    { label: 'Referência calculável', value: cardMoney(summary?.expectedCents), fullValue: currency(summary?.expectedCents), detail: `Cobertura: ${summary?.calculable || 0}/${summary?.count || 0} documentos`, icon: Calculator, color: '#1D73D2' },
    { label: 'Diferença calculável', value: cardMoney(summary?.differenceCents), fullValue: currency(summary?.differenceCents), detail: 'Positiva: cobrado acima da referência', icon: TrendingUp, color: '#0E2445' },
    { label: 'Pendências', value: String(summary?.pending || 0), fullValue: String(summary?.pending || 0), detail: `${summary?.divergent || 0} documentos divergentes`, icon: ClipboardList, color: '#1D73D2' },
  ];
  return <Grid container spacing={1.5} component="section" aria-label="Indicadores da conferência">
    {cards.map(({ label, value, fullValue, detail, icon: Icon, color }) => <Grid item xs={12} sm={6} lg={3} key={label}>
      <Paper elevation={0} sx={{ p: { xs: 2, md: 2.25 }, height: '100%', minWidth: 0, borderRadius: '12px', background: color, color: '#fff', border: '1px solid rgba(255,255,255,.12)', boxShadow: '0 3px 10px rgba(14,32,60,.08)' }}>
        <Stack direction="row" alignItems="center" spacing={1.25} sx={{ mb: 1.5 }}>
          <Icon size={27} strokeWidth={1.7} aria-hidden="true" />
          <Typography component="h2" variant="body2" sx={{ color: '#fff', fontWeight: 600, lineHeight: 1.3 }}>{label}</Typography>
        </Stack>
        <Typography component="p" title={fullValue} aria-label={fullValue} sx={{ color: '#fff', fontWeight: 800, fontSize: { xs: '1.85rem', md: 'clamp(1.55rem, 2.35vw, 2.2rem)' }, lineHeight: 1.15, letterSpacing: '-.035em', fontVariantNumeric: 'tabular-nums', overflowWrap: 'anywhere' }}>{value}</Typography>
        <Typography variant="caption" component="p" sx={{ color: '#FFFFFF', mt: 1.25, lineHeight: 1.45 }}>{detail}</Typography>
      </Paper>
    </Grid>)}
  </Grid>;
}
