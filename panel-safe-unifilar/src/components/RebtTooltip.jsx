import React, { useEffect, useRef, useState } from 'react';

export default function RebtTooltip({ id, text, reference }) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef(null);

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
