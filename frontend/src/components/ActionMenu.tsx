import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import styles from './ActionMenu.module.css';
import { IconMoreHorizontal } from './Icons';

export interface ActionMenuItem {
  key: string;
  label: string;
  to?: string;
  onClick?: () => void;
  danger?: boolean;
  disabled?: boolean;
  dividerBefore?: boolean;
  testId?: string;
}

export interface ActionMenuProps {
  label: string;
  items: ActionMenuItem[];
  align?: 'left' | 'right';
  triggerTestId?: string;
  menuTestId?: string;
}

function getEnabledMenuItems(menu: HTMLDivElement | null): HTMLElement[] {
  if (!menu) return [];
  return Array.from(menu.querySelectorAll<HTMLElement>('[role="menuitem"]')).filter(
    (el) => !el.hasAttribute('disabled') && el.getAttribute('aria-disabled') !== 'true'
  );
}

export function ActionMenu({
  label,
  items,
  align = 'right',
  triggerTestId,
  menuTestId,
}: ActionMenuProps): React.ReactElement | null {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const pendingFocusRef = useRef<'first' | 'last' | null>(null);

  useEffect(() => {
    if (!open) return;
    const focusTarget = pendingFocusRef.current ?? 'first';
    pendingFocusRef.current = null;
    const enabled = getEnabledMenuItems(menuRef.current);
    if (enabled.length > 0) {
      const targetEl = focusTarget === 'last' ? enabled[enabled.length - 1] : enabled[0];
      targetEl?.focus();
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  if (items.length === 0) {
    return null;
  }

  const handleTriggerKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!open) {
        pendingFocusRef.current = 'first';
        setOpen(true);
      } else {
        const enabled = getEnabledMenuItems(menuRef.current);
        enabled[0]?.focus();
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (!open) {
        pendingFocusRef.current = 'last';
        setOpen(true);
      } else {
        const enabled = getEnabledMenuItems(menuRef.current);
        enabled[enabled.length - 1]?.focus();
      }
    }
  };

  const handleMenuKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
      triggerRef.current?.focus();
      return;
    }
    if (e.key === 'Tab') {
      setOpen(false);
      return;
    }
    const enabled = getEnabledMenuItems(menuRef.current);
    if (enabled.length === 0) {
      return;
    }
    const currentIdx = enabled.findIndex((el) => el === document.activeElement);
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      const nextIdx = currentIdx < 0 ? 0 : (currentIdx + 1) % enabled.length;
      enabled[nextIdx]?.focus();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      const prevIdx = currentIdx <= 0 ? enabled.length - 1 : currentIdx - 1;
      enabled[prevIdx]?.focus();
    } else if (e.key === 'Home') {
      e.preventDefault();
      enabled[0]?.focus();
    } else if (e.key === 'End') {
      e.preventDefault();
      enabled[enabled.length - 1]?.focus();
    }
  };

  const handleActionClick = (item: ActionMenuItem) => {
    setOpen(false);
    item.onClick?.();
    queueMicrotask(() => {
      if (
        triggerRef.current?.isConnected &&
        (!document.activeElement || document.activeElement === document.body)
      ) {
        triggerRef.current.focus();
      }
    });
  };

  return (
    <div ref={wrapRef} className={styles.menuWrap}>
      <button
        ref={triggerRef}
        type="button"
        className={`${styles.trigger} ${open ? styles.triggerOpen : ''}`}
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        data-testid={triggerTestId}
        onClick={() => {
          setOpen((prev) => {
            if (!prev && pendingFocusRef.current === null) {
              pendingFocusRef.current = 'first';
            }
            return !prev;
          });
        }}
        onKeyDown={handleTriggerKeyDown}
      >
        <IconMoreHorizontal size={16} />
      </button>

      {open ? (
        <div
          ref={menuRef}
          className={`${styles.popover} ${align === 'left' ? styles.alignLeft : ''}`}
          role="menu"
          aria-label={label}
          data-testid={menuTestId}
          onKeyDown={handleMenuKeyDown}
        >
          {items.map((item) => (
            <React.Fragment key={item.key}>
              {item.dividerBefore ? <div className={styles.divider} role="separator" /> : null}
              {item.to && !item.disabled ? (
                <Link
                  to={item.to}
                  role="menuitem"
                  tabIndex={-1}
                  className={`${styles.item} ${item.danger ? styles.itemDanger : ''}`}
                  data-testid={item.testId}
                  onClick={() => setOpen(false)}
                >
                  <span>{item.label}</span>
                </Link>
              ) : (
                <button
                  type="button"
                  role="menuitem"
                  tabIndex={-1}
                  disabled={item.disabled}
                  className={`${styles.item} ${item.danger ? styles.itemDanger : ''}`}
                  data-testid={item.testId}
                  onClick={() => handleActionClick(item)}
                >
                  <span>{item.label}</span>
                </button>
              )}
            </React.Fragment>
          ))}
        </div>
      ) : null}
    </div>
  );
}
