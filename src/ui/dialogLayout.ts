/**
 * Shared dialog footer layout, migrated from `feedback.css` into the templates.
 * The leading `dialog-actions` / `dialog-actions-start` names stay so the Basecoat
 * theme's small-screen rule keeps matching; their desktop styles are utilities.
 */
export const dialogActionsClass =
  'dialog-actions mt-[22px] flex flex-wrap items-center justify-end gap-2.5 border-t border-[var(--line)] pt-4 max-[760px]:flex-col max-[760px]:items-stretch max-[760px]:[&>button]:justify-center';

/** Left slot of a dialog footer: leads the row, stops leading once stacked. */
export const dialogActionsStartClass = 'dialog-actions-start mr-auto max-[760px]:mr-0';

/**
 * Stacked labelled field, migrated from the `.dialog-form` rules: the label wraps
 * its control, and the control fills the row like the other dialog inputs.
 */
export const dialogFieldLabelClass = 'mb-3 flex flex-col gap-1.5 text-[13px]';
export const dialogControlClass = 'h-[var(--control-height)] w-full min-w-0 [font:inherit]';
