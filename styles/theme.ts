import { createTheme } from '@mui/material/styles';

// Shared visual theme for every screen, including public pages and portals.
export const professionalTheme = createTheme({
  breakpoints: { values: { xs: 0, sm: 600, md: 900, lg: 1200, xl: 1536 } },
  palette: {
    mode: 'light',
    primary: { main: '#2179D8', light: '#63B3EF', dark: '#123A70', contrastText: '#FFFFFF' },
    secondary: { main: '#123A70', light: '#365D93', dark: '#0E203C', contrastText: '#FFFFFF' },
    background: { default: '#F3F5FC', paper: '#FFFFFF' },
    text: { primary: '#101F38', secondary: '#5B6B82' },
    divider: '#E5EAF4',
    success: { main: '#2EAD63', light: '#66C88C', dark: '#207B46' },
    error: { main: '#D63D48', light: '#F07880', dark: '#AC2530' },
    warning: { main: '#ED9B2B', light: '#F6BF70', dark: '#9E610D' },
    info: { main: '#2179D8', light: '#63B3EF', dark: '#123A70' },
  },
  typography: {
    fontFamily: ['Inter', 'Segoe UI', 'Roboto', 'Helvetica Neue', 'Arial', 'sans-serif'].join(','),
    h1: { fontSize: 'clamp(2rem, 4vw, 3rem)', fontWeight: 800, letterSpacing: '-0.035em', lineHeight: 1.15 },
    h2: { fontSize: 'clamp(1.6rem, 3vw, 2.25rem)', fontWeight: 800, letterSpacing: '-0.025em' },
    h3: { fontSize: 'clamp(1.35rem, 2.5vw, 1.8rem)', fontWeight: 700, letterSpacing: '-0.02em' },
    h4: { fontSize: '1.5rem', fontWeight: 700, letterSpacing: '-0.02em' },
    h5: { fontSize: '1.25rem', fontWeight: 700 },
    h6: { fontSize: '1rem', fontWeight: 700 },
    body1: { fontSize: '0.9375rem', lineHeight: 1.6 },
    body2: { fontSize: '0.875rem', lineHeight: 1.5 },
    button: { textTransform: 'none', fontWeight: 600 },
  },
  // Numeric sx radii are multiples of this unit (3 = 12px).
  shape: { borderRadius: 4 },
  components: {
    MuiCssBaseline: { styleOverrides: {
      body: { backgroundColor: '#F3F5FC' },
      ':focus-visible': { outline: '3px solid #63B3EF', outlineOffset: '3px' },
      '@media (prefers-reduced-motion: reduce)': {
        '*, *::before, *::after': { animationDuration: '0.01ms !important', animationIterationCount: '1 !important', transitionDuration: '0.01ms !important' },
      },
    } },
    MuiButton: { defaultProps: { disableElevation: true }, styleOverrides: {
      root: { borderRadius: 8, minHeight: 40, padding: '8px 18px', transition: 'background-color 160ms ease, box-shadow 160ms ease', '@media (max-width:600px)': { minHeight: 44 } },
      outlined: { borderWidth: 1 },
    } },
    MuiCard: { styleOverrides: { root: {
      borderRadius: 12, border: '1px solid #E8EDF6', backgroundImage: 'none', boxShadow: '0 2px 12px rgba(16,31,56,.04)',
    } } },
    MuiPaper: { styleOverrides: { root: { backgroundImage: 'none' }, rounded: { borderRadius: 12 }, outlined: { borderColor: '#E5EAF4' }, elevation1: { boxShadow: '0 2px 12px rgba(16,31,56,.04)' }, elevation2: { boxShadow: '0 3px 16px rgba(16,31,56,.06)' } } },
    MuiOutlinedInput: { styleOverrides: { root: {
      borderRadius: 8, backgroundColor: '#FFFFFF',
      '& .MuiOutlinedInput-notchedOutline': { borderColor: '#D7E1EF' },
      '&:hover .MuiOutlinedInput-notchedOutline': { borderColor: '#748BA8' },
    } } },
    MuiAppBar: { styleOverrides: { root: { backgroundImage: 'none', boxShadow: 'none' } } },
    MuiDrawer: { styleOverrides: { paper: { borderRadius: 0 } } },
    MuiChip: { styleOverrides: { root: { borderRadius: 6, fontWeight: 600 } } },
    MuiAlert: { styleOverrides: { root: { borderRadius: 10 } } },
    MuiDialog: { styleOverrides: { paper: { borderRadius: 12, border: '1px solid #E5EAF4', boxShadow: '0 16px 48px rgba(14,32,60,.18)' } } },
    MuiDialogTitle: { styleOverrides: { root: { color: '#101F38', fontWeight: 700, borderBottom: '1px solid #E5EAF4' } } },
    MuiDialogActions: { styleOverrides: { root: { padding: '16px 24px', borderTop: '1px solid #E5EAF4' } } },
    MuiTabs: { styleOverrides: { root: { borderBottom: '1px solid #E5EAF4' }, indicator: { height: 3, borderRadius: '3px 3px 0 0' } } },
    MuiTab: { styleOverrides: { root: { textTransform: 'none', fontWeight: 600, color: '#5B6B82' } } },
    MuiTooltip: { styleOverrides: { tooltip: { backgroundColor: '#0E203C', borderRadius: 6, fontSize: '0.75rem' }, arrow: { color: '#0E203C' } } },
    MuiAccordion: { styleOverrides: { root: { backgroundImage: 'none', border: '1px solid #E5EAF4', boxShadow: 'none', '&:before': { display: 'none' } } } },
    MuiPaginationItem: { styleOverrides: { root: { borderRadius: 8 } } },
    MuiSkeleton: { styleOverrides: { root: { backgroundColor: '#E7EDF7' } } },
    MuiMenu: { styleOverrides: { paper: { border: '1px solid #E5EAF4', boxShadow: '0 8px 24px rgba(16,31,56,.10)' } } },
    MuiTableContainer: { styleOverrides: { root: { borderRadius: 10, border: '1px solid #E5EAF4' } } },
    MuiTableHead: { styleOverrides: { root: { backgroundColor: '#F3F6FC', '& .MuiTableCell-head': { fontWeight: 700, color: '#123A70', borderBottom: '1px solid #DCE4F0' } } } },
    MuiTableRow: { styleOverrides: { root: { '&.MuiTableRow-hover:hover': { backgroundColor: '#F0F6FE' } } } },
    MuiTableCell: { styleOverrides: { root: { borderBottomColor: '#EAF0F7' } } },
  },
});
