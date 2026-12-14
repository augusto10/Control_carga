import { useEffect, useRef, useState } from 'react';
import type { ReactNode, UIEvent } from 'react';
import { Box, TableContainer } from '@mui/material';
import { horizontalTableContainerSx } from './table-styles';

export default function HorizontalTableScroll({ children, label }: { children: ReactNode; label: string }) {
  const top = useRef<HTMLDivElement>(null);
  const bottom = useRef<HTMLDivElement>(null);
  const [contentWidth, setContentWidth] = useState(0);

  useEffect(() => {
    const container = bottom.current;
    if (!container) return;
    const measure = () => setContentWidth(container.scrollWidth);
    measure();
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    observer?.observe(container);
    if (container.firstElementChild) observer?.observe(container.firstElementChild);
    window.addEventListener('resize', measure);
    return () => { observer?.disconnect(); window.removeEventListener('resize', measure); };
  }, [children]);

  useEffect(() => {
    if (top.current && bottom.current) top.current.scrollLeft = bottom.current.scrollLeft;
  }, [contentWidth]);

  function sync(event: UIEvent<HTMLDivElement>, target: HTMLDivElement | null) {
    const position = event.currentTarget.scrollLeft;
    if (target && Math.abs(target.scrollLeft - position) > 0.5) target.scrollLeft = position;
  }

  return <Box sx={{ width: '100%', minWidth: 0, maxWidth: '100%' }}>
    <Box ref={top} sx={horizontalTableContainerSx} style={{ height: 16, overflowY: 'hidden' }} tabIndex={0} role="region"
      aria-label={`${label}: barra de rolagem superior`} onScroll={event => sync(event, bottom.current)}>
      <Box sx={{ width: contentWidth, height: 1 }} />
    </Box>
    <TableContainer ref={bottom} sx={horizontalTableContainerSx} tabIndex={0} role="region"
      aria-label={`${label}: barra de rolagem inferior`} onScroll={event => sync(event, top.current)}>
      {children}
    </TableContainer>
  </Box>;
}
