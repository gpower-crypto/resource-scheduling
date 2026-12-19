// DOM-only interaction adapter. The caller owns geometry, validation, mutation and focus after save.
// Apply touch-action:none to explicit drag handles, not the entire scrollable schedule.
export function installPointerController(surface, scrollPort, handlers) {
  let active = null, frame = 0, disposed = false, suppressClick = false;
  const win = surface.ownerDocument.defaultView;
  const doc = surface.ownerDocument;
  function speed(pos, min, max) {
    const band = Math.min(48, (max - min) / 2);
    if (band <= 0) return 0;
    if (pos < min + band) return -20 * Math.min(1, (min + band - pos) / band) ** 2;
    if (pos > max - band) return 20 * Math.min(1, (pos - max + band) / band) ** 2;
    return 0;
  }
  function sample(event) { return { clientX: event.clientX, clientY: event.clientY }; }
  function compute(scroll) {
    if (!active?.started) return;
    const box = scrollPort.getBoundingClientRect();
    const { clientX, clientY } = active.point;
    const beforeX = scrollPort.scrollLeft, beforeY = scrollPort.scrollTop;
    if (scroll) {
      scrollPort.scrollLeft += speed(clientX, box.left, box.right);
      scrollPort.scrollTop += speed(clientY, box.top, box.bottom);
    }
    active.preview = handlers.preview(active.context, {
      ...active.point, scrollLeft: scrollPort.scrollLeft, scrollTop: scrollPort.scrollTop,
      x: clientX - box.left + scrollPort.scrollLeft,
      y: clientY - box.top + scrollPort.scrollTop
    });
    if (scroll && (beforeX !== scrollPort.scrollLeft || beforeY !== scrollPort.scrollTop)) schedule();
  }
  function schedule() {
    if (!frame && active?.started) frame = win.requestAnimationFrame(() => { frame = 0; compute(true); });
  }
  function finish(reason, restoreFocus = true) {
    const old = active;
    if (!old) return;
    active = null;
    if (frame) win.cancelAnimationFrame(frame);
    frame = 0;
    if (surface.hasPointerCapture(old.id)) surface.releasePointerCapture(old.id);
    if (old.started) handlers.finish?.(old.context, reason);
    if (restoreFocus && old.focus?.isConnected && typeof old.focus.focus === 'function') old.focus.focus({ preventScroll: true });
  }
  function down(event) {
    if (disposed || active || !event.isPrimary || event.button !== 0 || event.pointerType === 'touch') return;
    suppressClick = false;
    const context = handlers.start(event);
    if (!context) return;
    const focus = context.focusTarget || doc.activeElement;
    active = { id: event.pointerId, origin: sample(event), point: sample(event), context, focus, started: false, preview: null };
  }
  function move(event) {
    if (!active || event.pointerId !== active.id) return;
    active.point = sample(event);
    if (!active.started) {
      if (Math.hypot(active.point.clientX - active.origin.clientX, active.point.clientY - active.origin.clientY) < 5) return;
      active.started = true;
      suppressClick = true;
      try { surface.setPointerCapture(event.pointerId); } catch { finish('capture-failed', false); return; }
      handlers.activate?.(active.context);
    }
    event.preventDefault();
    schedule();
  }
  function up(event) {
    if (!active || event.pointerId !== active.id) return;
    if (!active.started) { finish('click', false); return; }
    active.point = sample(event);
    compute(false); // Final pointer position, not a stale RAF preview.
    const { context, preview } = active;
    const valid = preview?.allowed === true;
    finish(valid ? 'commit' : 'invalid');
    if (valid) handlers.commit(context, preview);
  }
  function cancel(event) { if (active && event.pointerId === active.id) finish('cancel'); }
  function lost(event) { if (active && event.pointerId === active.id) finish('lost-capture'); }
  function key(event) { if (active && event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); finish('escape'); } }
  function blur() { finish('blur', false); }
  function click(event) { if (suppressClick && event.detail > 0) { suppressClick = false; event.preventDefault(); event.stopImmediatePropagation(); } }
  surface.addEventListener('pointerdown', down);
  win.addEventListener('pointermove', move);
  win.addEventListener('pointerup', up);
  win.addEventListener('pointercancel', cancel);
  surface.addEventListener('click', click, true);
  surface.addEventListener('lostpointercapture', lost);
  doc.addEventListener('keydown', key, true);
  win.addEventListener('blur', blur);
  return () => {
    disposed = true;
    finish('dispose', false);
    surface.removeEventListener('pointerdown', down);
    win.removeEventListener('pointermove', move);
    win.removeEventListener('pointerup', up);
    win.removeEventListener('pointercancel', cancel);
    surface.removeEventListener('click', click, true);
    surface.removeEventListener('lostpointercapture', lost);
    doc.removeEventListener('keydown', key, true);
    win.removeEventListener('blur', blur);
  };
}
