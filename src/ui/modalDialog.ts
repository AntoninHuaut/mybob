/*
 * The scaffolding every one-shot modal dialog shares: a <dialog> built from HTML,
 * appended, opened modally, resolved from its return value once closed, then removed.
 * `onOpen` wires buttons and focus after the dialog is shown; `onClose` reads the
 * dialog's contents before it leaves the DOM.
 */
export function modalDialog<T>(options: {
  labelledBy: string;
  html: string;
  onDialogState: (open: boolean) => void;
  onOpen?: (dialog: HTMLDialogElement) => void;
  onClose: (dialog: HTMLDialogElement) => T;
}): Promise<T> {
  const dialog = document.createElement('dialog');
  dialog.setAttribute('aria-labelledby', options.labelledBy);
  dialog.innerHTML = options.html;
  document.body.append(dialog);
  return new Promise((resolve) => {
    dialog.addEventListener(
      'close',
      () => {
        const value = options.onClose(dialog);
        dialog.remove();
        options.onDialogState(false);
        resolve(value);
      },
      { once: true },
    );
    dialog.showModal();
    options.onDialogState(true);
    options.onOpen?.(dialog);
  });
}
