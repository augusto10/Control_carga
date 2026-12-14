import CheckCircleIcon from '@mui/icons-material/CheckCircle';
import WarningAmberIcon from '@mui/icons-material/WarningAmber';
import CancelIcon from '@mui/icons-material/Cancel';
import { Chip, Stack, Typography } from '@mui/material';
import { STATUS_LABELS } from '@/lib/conferencia-faturas/types';
import type { Evaluation } from '@/lib/conferencia-faturas/types';

export default function FreightStatus({ status, differenceCents }: { status: Evaluation['status']; differenceCents?: number | null }) {
  if (status === 'CONFORME_REFERENCIA' || status === 'DIVERGENTE') {
    const attention = status === 'CONFORME_REFERENCIA' && (differenceCents ?? 0) > 0;
    const conforming = status === 'CONFORME_REFERENCIA';
    return <Stack direction="row" spacing={0.75} alignItems="center">
      {attention ? <WarningAmberIcon color="warning" fontSize="small" titleAccess="Cobran?a excedente tolerada at? R$ 1,00" /> : conforming ? <CheckCircleIcon color="success" fontSize="small" titleAccess="Valor conferido" /> : <CancelIcon color="error" fontSize="small" titleAccess="Valor divergente" />}
      <Typography variant="body2" color={attention ? 'warning.main' : conforming ? 'success.main' : 'error.main'}>{attention ? 'Diferen?a tolerada' : conforming ? 'Valor conferido' : 'Valor divergente'}</Typography>
    </Stack>;
  }
  return <Chip size="small" label={STATUS_LABELS[status]} color="warning" />;
}
