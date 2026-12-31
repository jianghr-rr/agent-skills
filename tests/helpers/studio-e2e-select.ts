import { expect, type Locator, type Page } from "@playwright/test";

export type StudioSelectTarget =
  string | { readonly label: string } | { readonly labelContains: string };

function escapeCssAttrValue(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

/**
 * Interacts with `<StudioSelect />` via its external ARIA combobox/listbox/option boundary.
 */
export async function selectStudioOption(
  page: Page,
  triggerLabel: string,
  target: StudioSelectTarget,
): Promise<void> {
  const trigger = page.getByRole("combobox", { name: triggerLabel });
  await expect(trigger).toBeVisible();
  await trigger.click();

  const listbox = page.getByRole("listbox");
  await expect(listbox).toBeVisible();

  let option: Locator;
  if (typeof target === "string") {
    option = listbox.locator(`[role="option"][data-option-value="${escapeCssAttrValue(target)}"]`);
  } else if ("label" in target) {
    option = listbox.getByRole("option", { name: target.label, exact: true });
  } else {
    option = listbox.getByRole("option").filter({ hasText: target.labelContains }).first();
  }

  await expect(option).toBeVisible();
  await option.click();
  await expect(listbox).toBeHidden();
}
