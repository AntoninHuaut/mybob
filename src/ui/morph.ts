/** Set at runtime by the browser or a script, never by the markup. */
const kept = (name: string) => name === 'open' || name.endsWith('-initialized');

/**
 * Brings `live` to the state of a freshly built `next` without replacing the nodes both share,
 * so the focused control, the scroll position and open sections survive.
 */
export function morph(live: Element, next: Element) {
  for (const name of live.getAttributeNames())
    if (!kept(name) && !next.hasAttribute(name)) live.removeAttribute(name);
  for (const name of next.getAttributeNames())
    if (!kept(name) && live.getAttribute(name) !== next.getAttribute(name))
      live.setAttribute(name, next.getAttribute(name)!);

  const before = [...live.childNodes];
  const after = [...next.childNodes];
  after.forEach((node, index) => {
    const old = before[index];
    if (!old) live.append(node);
    else if (old.nodeName !== node.nodeName) old.replaceWith(node);
    else if (node.nodeType === 1) morph(old as Element, node as Element);
    else if (old.nodeValue !== node.nodeValue) old.nodeValue = node.nodeValue;
  });
  for (const old of before.slice(after.length)) old.remove();

  // The attributes only carry the default; a control the visitor used no longer follows it.
  if (live.localName === 'input' || live.localName === 'select') {
    const [control, fresh] = [live as HTMLInputElement, next as HTMLInputElement];
    if (control.value !== fresh.value) control.value = fresh.value;
    if (live.localName === 'input') control.checked = fresh.checked;
  }
}
