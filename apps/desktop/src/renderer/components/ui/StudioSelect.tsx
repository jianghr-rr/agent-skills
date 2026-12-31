import * as Select from "@radix-ui/react-select";
import type { CSSProperties, ReactElement } from "react";
import { StudioIcon } from "../StudioIcons";

const EMPTY_VALUE_SENTINEL = "__ag_select_empty__";

export interface StudioSelectOption<T extends string = string> {
  readonly value: T;
  readonly label: string;
  readonly description?: string;
  readonly disabled?: boolean;
}

export type StudioSelectVariant = "default" | "topbar" | "compact";

export interface StudioSelectProps<T extends string = string> {
  readonly value: T;
  readonly onValueChange: (value: T) => void;
  readonly options: readonly StudioSelectOption<T>[];
  readonly "aria-label": string;
  readonly placeholder?: string;
  readonly variant?: StudioSelectVariant;
  readonly mono?: boolean;
  readonly disabled?: boolean;
  readonly align?: "start" | "center" | "end";
  readonly title?: string;
  readonly id?: string;
  readonly className?: string;
  readonly style?: CSSProperties;
}

export function StudioSelect<T extends string = string>(props: StudioSelectProps<T>): ReactElement {
  const {
    value,
    onValueChange,
    options,
    "aria-label": ariaLabel,
    placeholder,
    variant = "default",
    mono = false,
    disabled = false,
    align = "start",
    title,
    id,
    className,
    style,
  } = props;

  const hasEmptyOption = options.some((opt) => opt.value === "");
  const selectedOption = options.find((opt) => opt.value === value);

  const radixValue = (() => {
    if (value === "") {
      return hasEmptyOption ? EMPTY_VALUE_SENTINEL : "";
    }
    return selectedOption ? value : "";
  })();

  const handleRadixValueChange = (raw: string): void => {
    const nextValue = (raw === EMPTY_VALUE_SENTINEL ? "" : raw) as T;
    onValueChange(nextValue);
  };

  const triggerClasses = [
    "ag-select-trigger",
    `ag-select-trigger--${variant}`,
    mono ? "ag-mono" : "",
    className ?? "",
  ]
    .filter(Boolean)
    .join(" ");

  const itemClasses = ["ag-select-item", mono ? "ag-mono" : ""].filter(Boolean).join(" ");

  return (
    <Select.Root value={radixValue} onValueChange={handleRadixValueChange} disabled={disabled}>
      <Select.Trigger
        id={id}
        aria-label={ariaLabel}
        data-variant={variant}
        title={title ?? selectedOption?.label}
        className={triggerClasses}
        style={style}
      >
        <span className="ag-select-trigger__value">
          <Select.Value placeholder={placeholder} />
        </span>
        <Select.Icon className="ag-select-trigger__chevron">
          <StudioIcon name="chevron-down" size={variant === "topbar" ? 12 : 14} />
        </Select.Icon>
      </Select.Trigger>

      <Select.Portal>
        <Select.Content
          position="popper"
          sideOffset={4}
          collisionPadding={8}
          align={align}
          className="ag-select-content"
        >
          <Select.Viewport className="ag-select-viewport">
            {options.map((option) => {
              const itemRadixValue = option.value === "" ? EMPTY_VALUE_SENTINEL : option.value;
              return (
                <Select.Item
                  key={itemRadixValue}
                  value={itemRadixValue}
                  disabled={option.disabled}
                  data-option-value={option.value}
                  className={itemClasses}
                >
                  <span className="ag-select-item__body">
                    <span className="ag-select-item__label">
                      <Select.ItemText>{option.label}</Select.ItemText>
                    </span>
                    {option.description ? (
                      <span className="ag-select-item__desc">{option.description}</span>
                    ) : null}
                  </span>
                  <Select.ItemIndicator className="ag-select-item__check">
                    <StudioIcon name="check" size={13} />
                  </Select.ItemIndicator>
                </Select.Item>
              );
            })}
          </Select.Viewport>
        </Select.Content>
      </Select.Portal>
    </Select.Root>
  );
}
