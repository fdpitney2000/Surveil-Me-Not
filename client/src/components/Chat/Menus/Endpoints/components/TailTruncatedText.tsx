import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { cn } from '~/utils';

export const TAIL_ELLIPSIS = '\u2026';

/**
 * Truncate `text` from the START so the end stays visible: returns the longest suffix that
 * fits according to `fits`, prefixed with an ellipsis (or `text` unchanged when it fits).
 * Model ids and paths put their distinguishing part at the end (`…v4.1-flash-1214`), so
 * clipping the tail hides the very thing users need to tell rows apart.
 */
export function fitTailText(text: string, fits: (candidate: string) => boolean): string {
  if (fits(text)) {
    return text;
  }
  let fitCount = 0;
  let tooMany = text.length - 1;
  while (fitCount < tooMany) {
    const mid = Math.ceil((fitCount + tooMany) / 2);
    if (fits(TAIL_ELLIPSIS + text.slice(text.length - mid))) {
      fitCount = mid;
    } else {
      tooMany = mid - 1;
    }
  }
  return TAIL_ELLIPSIS + text.slice(text.length - fitCount);
}

/**
 * Single-line text that keeps its END visible when it overflows its container.
 * Measures with an invisible copy of the text so it tracks the real font and container
 * width (and re-fits on resize/orientation change) instead of relying on the RTL
 * `direction` hack, which Safari renders inconsistently.
 */
export function TailTruncatedText({ text, className }: { text: string; className?: string }) {
  const visibleRef = useRef<HTMLSpanElement>(null);
  const measurerRef = useRef<HTMLSpanElement>(null);
  const [display, setDisplay] = useState(text);

  const update = useCallback(() => {
    const visible = visibleRef.current;
    const measurer = measurerRef.current;
    if (!visible || !measurer) {
      return;
    }
    const available = visible.clientWidth;
    if (!available) {
      setDisplay(text);
      return;
    }
    setDisplay(
      fitTailText(text, (candidate) => {
        measurer.textContent = candidate;
        return measurer.scrollWidth <= available;
      }),
    );
  }, [text]);

  useLayoutEffect(() => {
    update();
    const visible = visibleRef.current;
    if (!visible || typeof ResizeObserver === 'undefined') {
      return;
    }
    const observer = new ResizeObserver(update);
    observer.observe(visible);
    return () => observer.disconnect();
  }, [update]);

  return (
    <span
      className={cn(
        'relative inline-block max-w-full min-w-0 overflow-hidden align-bottom',
        className,
      )}
    >
      <span ref={visibleRef} title={text} className="block overflow-hidden whitespace-nowrap">
        {display}
      </span>
      <span
        ref={measurerRef}
        aria-hidden="true"
        className="pointer-events-none invisible absolute start-0 top-0 w-max whitespace-nowrap"
      >
        {text}
      </span>
    </span>
  );
}

export default TailTruncatedText;
