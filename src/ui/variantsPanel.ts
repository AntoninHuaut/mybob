import { escapeHtml } from './format';
import type { VariantBook } from '../furniture/variants';
import type { Level } from '../model/types';
import { variantThumbnail } from './variantThumbnail';
import { captureFocus, restoreFocus } from './focusKeeper';

interface VariantsAdapter {
  getBook(): VariantBook;
  /** When provided, each variant shows a plan preview of this level. */
  getLevel?(): Level;
  onSelect(id: string): void;
  onDuplicate(name: string): void;
  onRename(name: string): void;
  onDelete(): void;
  onError(message: string): void;
}
export class VariantsPanel {
  private editing?: 'duplicate' | 'rename' | 'delete';
  /** The button that opened the name form: focus returns to it when the form closes. */
  private lastAction = 'duplicate';
  constructor(
    private host: HTMLElement,
    private adapter: VariantsAdapter,
  ) {
    host.classList.add('variants-panel');
    host.addEventListener('change', (event) => {
      const target = event.target as HTMLSelectElement;
      if (target.name === 'layoutVariant') {
        this.editing = undefined;
        adapter.onSelect(target.value);
      }
    });
    host.addEventListener('click', (event) => {
      const thumb = (event.target as HTMLElement).closest<HTMLButtonElement>(
        '[data-variant-thumb]',
      );
      if (thumb) {
        this.editing = undefined;
        adapter.onSelect(thumb.dataset.variantThumb!);
        return;
      }
      const action = (event.target as HTMLElement).closest<HTMLButtonElement>(
        '[data-variant-action]',
      )?.dataset.variantAction;
      if (!action) return;
      if (action === 'confirm-delete') {
        adapter.onDelete();
        return;
      }
      if (action !== 'cancel') this.lastAction = action;
      this.editing =
        action === 'cancel' ? undefined : (action as 'duplicate' | 'rename' | 'delete');
      this.render();
      const field = host.querySelector<HTMLInputElement>('input[name=variantName]');
      if (field) {
        field.focus();
        field.select();
      } else restoreFocus(host, `[data-variant-action="${this.lastAction}"]`);
    });
    host.addEventListener('submit', (event) => {
      event.preventDefault();
      const name = host.querySelector<HTMLInputElement>('[name=variantName]')!.value;
      if (this.editing === 'duplicate') adapter.onDuplicate(name);
      else {
        const book = adapter.getBook();
        if (book.variants.find((variant) => variant.id === book.activeId)?.name === name.trim())
          this.finishEditing();
        else adapter.onRename(name);
      }
    });
  }
  finishEditing() {
    this.editing = undefined;
    this.render();
  }
  render() {
    const focused = captureFocus(this.host);
    try {
      const book = this.adapter.getBook();
      const active = book.variants.find((variant) => variant.id === book.activeId)!;
      const nextName = `Option ${book.variants.length + 1}`;
      const level = this.adapter.getLevel?.();
      const thumbnails =
        level && book.variants.length > 1
          ? `<div class="variant-thumbnails mt-1.5 grid grid-cols-[repeat(auto-fill,minmax(112px,1fr))] gap-1.5" role="group" aria-label="Aperçus des variantes">${book.variants
              .map(
                (variant) =>
                  `<button type="button" class="variant-thumbnail grid cursor-pointer gap-1 rounded-[var(--radius-sm)] border border-[var(--line)] bg-[var(--surface)] p-1.5 [font:inherit] hover:border-[var(--field-border-hover)] aria-pressed:border-[var(--green)] aria-pressed:shadow-[0_0_0_1px_var(--green)_inset] [&>svg]:block [&>svg]:h-auto [&>svg]:w-full [&>span]:overflow-hidden [&>span]:text-[11px] [&>span]:text-ellipsis [&>span]:whitespace-nowrap [&>span]:text-[var(--ink)]${variant.id === book.activeId ? ' active' : ''}" data-variant-thumb="${escapeHtml(variant.id)}" aria-pressed="${variant.id === book.activeId}" title="${escapeHtml(variant.name)}">${variantThumbnail(level, variant.levels[level.id] ?? [])}<span>${escapeHtml(variant.name)}</span></button>`,
              )
              .join('')}</div>`
          : '';
      this.host.innerHTML = `<label class="grid gap-1 text-[11.5px] text-[var(--muted-foreground)]">Variante d’aménagement<select name="layoutVariant" class="select w-full" data-size="sm" aria-label="Variante d’aménagement">${book.variants.map((variant) => `<option value="${escapeHtml(variant.id)}" ${variant.id === book.activeId ? 'selected' : ''}>${escapeHtml(variant.name)}</option>`).join('')}</select></label>${thumbnails}
        <div class="variant-actions mt-1.5 flex gap-1.5"><button type="button" class="btn" data-variant="outline" data-size="sm" data-variant-action="duplicate" ${book.variants.length >= 10 ? 'disabled title="Limite de 10 variantes atteinte"' : ''}>Dupliquer</button><button type="button" class="btn" data-variant="outline" data-size="sm" data-variant-action="rename">Renommer</button><button type="button" class="btn" data-variant="outline" data-size="sm" data-variant-action="delete" ${book.variants.length <= 1 ? 'disabled title="Conservez au moins une variante"' : ''}>Supprimer</button></div>
        ${this.editing === 'delete' ? `<div class="variant-name-form mt-3"><p class="mb-0 mt-2 text-[11px] leading-[1.5] text-[var(--muted-foreground)]">Supprimer « ${escapeHtml(active.name)} » et ses meubles sur tous les niveaux ? Cette action est définitive.</p><div class="variant-actions mt-1.5 flex justify-between gap-1.5"><button type="button" class="btn" data-variant="outline" data-size="sm" data-variant-action="cancel">Annuler</button><button type="button" class="btn" data-variant="destructive" data-size="sm" data-variant-action="confirm-delete">Confirmer la suppression</button></div></div>` : this.editing ? `<form class="variant-name-form mt-3"><label class="grid gap-1 text-[11.5px] text-[var(--muted-foreground)]">${this.editing === 'duplicate' ? 'Nom de la copie' : 'Nom de la variante'}<input name="variantName" class="input min-h-[var(--control-height-sm)] w-full px-[9px] py-[5px]" maxlength="60" required value="${escapeHtml(this.editing === 'duplicate' ? nextName : active.name)}"></label><div class="variant-actions mt-1.5 flex justify-between gap-1.5"><button type="button" class="btn" data-variant="outline" data-size="sm" data-variant-action="cancel">Annuler</button><button type="submit" class="btn" data-size="sm">${this.editing === 'duplicate' ? 'Créer la copie' : 'Enregistrer'}</button></div></form>` : ''}`;
    } catch (error) {
      this.host.textContent =
        'Variantes indisponibles. Importez une sauvegarde pour restaurer le projet.';
      this.adapter.onError(error instanceof Error ? error.message : 'Variantes illisibles.');
      return;
    }
    if (focused)
      restoreFocus(
        this.host,
        focused,
        `[data-variant-action="${this.lastAction}"]`,
        'select[name="layoutVariant"]',
      );
  }
}
