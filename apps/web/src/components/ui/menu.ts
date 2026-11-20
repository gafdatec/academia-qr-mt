/**
 * Item of a Radix dropdown menu (F12: one class for every menu). Keyboard focus moves the
 * `highlighted` item, so it gets a visible outline, not only the soft background (< 3:1).
 */
export const menuItemClass =
  'flex min-h-11 cursor-pointer items-center gap-3 rounded-md px-3 text-sm font-medium text-ink outline-none select-none data-[highlighted]:bg-accent-soft data-[highlighted]:outline-2 data-[highlighted]:-outline-offset-2 data-[highlighted]:outline-focus data-[disabled]:cursor-not-allowed data-[disabled]:opacity-60 [&_svg]:size-4 [&_svg]:text-accent';
