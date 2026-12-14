import { Paper, Stack, Table, TableBody, TableCell, TableHead, TableRow, Typography } from '@mui/material';
import { FREIGHT_REFERENCES } from '@/lib/conferencia-faturas/references';
import { CARRIER_LABELS } from '@/lib/conferencia-faturas/types';
import { currency } from '@/lib/conferencia-faturas/client';
import HorizontalTableScroll from './HorizontalTableScroll';

const decimal = (value: number) => value.toLocaleString('pt-BR', { maximumFractionDigits: 9 });
export default function ReferenceTables() {
  return <Stack spacing={2}>
    {(['DF', 'GO'] as const).map(uf => <Paper key={uf} variant="outlined" sx={{ p: 2, minWidth: 0 }}>
      <Typography variant="h6" component="h2" sx={{ mb: 1 }}>Referências de frete — {uf}</Typography>
      <HorizontalTableScroll label={`Referências de frete ${uf}`}><Table size="small" aria-label={`Referências de frete ${uf}`}>
        <TableHead><TableRow>{['Transportadora / perfil', 'Frete mínimo', 'Frete peso', 'Frete valor'].map(label => <TableCell key={label}>{label}</TableCell>)}</TableRow></TableHead>
        <TableBody>{FREIGHT_REFERENCES.filter(reference => reference.uf === uf).flatMap(reference => reference.minimumCents.map((minimum, index) => <TableRow key={`${reference.carrier}-${index}`}>
          <TableCell>{CARRIER_LABELS[reference.carrier]}{reference.carrier === 'ZANUELLO' ? ' (Accert - comparativo)' : ''}{reference.minimumCents.length > 1 ? ` · ${index === 0 ? 'Principal' : 'Alternativa'}` : ''}</TableCell>
          <TableCell>{currency(minimum)}</TableCell>
          <TableCell sx={{ whiteSpace: 'nowrap' }}>Peso SSW (kg) × R$ {decimal(reference.weightRate)}{reference.weightFactor !== 1 ? ` × ${decimal(reference.weightFactor)}` : ''}</TableCell>
          <TableCell sx={{ whiteSpace: 'nowrap' }}>Valor das notas × {reference.valueFactors[index].map(decimal).join(' × ')}</TableCell>
        </TableRow>))}</TableBody>
      </Table></HorizontalTableScroll>
    </Paper>)}
  </Stack>;
}
