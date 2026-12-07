import type { SxProps, Theme } from '@mui/material/styles';

export const horizontalTableContainerSx: SxProps<Theme> = {
  width: '100%',
  maxWidth: '100%',
  overflowX: 'scroll',
  WebkitOverflowScrolling: 'touch',
  '&::-webkit-scrollbar': { height: 12 },
  '&::-webkit-scrollbar-track': { backgroundColor: 'grey.100' },
  '&::-webkit-scrollbar-thumb': { backgroundColor: 'grey.400', borderRadius: 6 },
};

export const singleLineTableSx: SxProps<Theme> = {
  width: 'max-content',
  minWidth: '100%',
  tableLayout: 'auto',
  '& .MuiTableCell-root': { whiteSpace: 'nowrap', px: 2, py: 1.4, borderColor: '#e8edf2' },
  '& .MuiTableHead-root .MuiTableCell-root': { bgcolor: '#f2f6fa', color: '#35516b', fontWeight: 700, fontSize: '0.75rem', letterSpacing: '0.015em' },
  '& .MuiTableBody-root .MuiTableRow-root:nth-of-type(even)': { bgcolor: '#fafbfd' },
  '& .MuiTableBody-root .MuiTableRow-root:hover': { bgcolor: '#eef5fb' },
  '& .MuiTableBody-root .MuiTableCell-root': { fontVariantNumeric: 'tabular-nums' },
};
