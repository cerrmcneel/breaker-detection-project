import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';

const EDGE_GAP = 8;

// The visible left and right edges around an element: the window, narrowed by any
// scrolling box the element sits in (the circuit table).
function visibleEdges(element) {
  let left = 0;
  let right = document.documentElement.clientWidth;
  for (let box = element.parentElement; box && box !== document.body; box = box.parentElement) {
    if (getComputedStyle(box).overflowX !== 'visible') {
      const rect = box.getBoundingClientRect();
      left = Math.max(left, rect.left);
      right = Math.min(right, rect.right);
    }
  }
  return { left: left + EDGE_GAP, right: right - EDGE_GAP };
}

export default function RebtTooltip({ id, text, reference }) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef(null);
  const popoverRef = useRef(null);

  // Slide the bubble sideways when it would run past the edge.
  useLayoutEffect(() => {
    const popover = popoverRef.current;
    if (!open || !popover) return;
    popover.style.left = '0px';
    const edges = visibleEdges(popover);
    const rect = popover.getBoundingClientRect();
    const shift = Math.max(Math.min(0, edges.right - rect.right), edges.left - rect.left);
    if (rect.right > edges.right || rect.left < edges.left) popover.style.left = `${shift}px`;
  }, [open, text]);

  useEffect(() => {
    if (!open) return undefined;
    const handleOutsideClick = (event) => {
      if (wrapRef.current && !wrapRef.current.contains(event.target)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  const fullTitle = reference ? `${reference}: ${text}` : text;

  return (
    <span ref={wrapRef} className="rebt-tooltip-wrap no-print">
      <button
        type="button"
        className={`rebt-tooltip-btn${open ? ' active' : ''}`}
        data-testid={`rebt-tooltip-${id}`}
        aria-label={fullTitle}
        aria-expanded={open}
        title={fullTitle}
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setOpen((prev) => !prev);
        }}
      >
        ?
      </button>
      {open && (
        <span
          ref={popoverRef}
          role="tooltip"
          className="rebt-tooltip-popover"
          data-testid={`rebt-tooltip-popover-${id}`}
        >
          {reference && <strong className="rebt-tooltip-ref">{reference}</strong>}
          <span>{text}</span>
        </span>
      )}
    </span>
  );
}
