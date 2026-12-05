import { Children, isValidElement } from 'react';
import type { DependencyList, ReactElement, ReactNode } from 'react';
import type * as React from 'react';
import { vi } from 'vitest';

const renderContext = vi.hoisted(() => ({ current: null as HookFrame | null }));

// Vitest runs in Node. Keep hook state between event calls and use React's real server renderer.
vi.mock('react', async (importOriginal) => {
  const react = await importOriginal<typeof React>();
  return {
    ...react,
    useState<T>(initial: T | (() => T)) {
      return renderContext.current ? renderContext.current.state(initial) : react.useState(initial);
    },
    useRef<T>(initial: T) {
      return renderContext.current
        ? renderContext.current.slot(() => ({ current: initial }))
        : react.useRef(initial);
    },
    useMemo<T>(calculate: () => T, deps: DependencyList) {
      return renderContext.current
        ? renderContext.current.memo(calculate, deps)
        : react.useMemo(calculate, deps);
    },
    useCallback<T extends (...args: never[]) => unknown>(callback: T, deps: DependencyList) {
      return renderContext.current
        ? renderContext.current.memo(() => callback, deps)
        : react.useCallback(callback, deps);
    },
    useEffect(effect: () => void | (() => void), deps: DependencyList) {
      if (renderContext.current) renderContext.current.effect(effect, deps);
      else react.useEffect(effect, deps);
    },
  };
});

interface HookSlot {
  value: unknown;
  deps?: DependencyList;
  cleanup?: () => void;
}

export class HookFrame {
  private index = 0;
  private readonly slots: HookSlot[] = [];
  private readonly effects: (() => void)[] = [];

  private next(initialize: () => unknown): HookSlot {
    const index = this.index++;
    return (this.slots[index] ??= { value: initialize() });
  }

  slot<T>(initialize: () => T): T {
    return this.next(initialize).value as T;
  }

  state<T>(initial: T | (() => T)): [T, (update: T | ((value: T) => T)) => void] {
    const slot = this.next(() =>
      typeof initial === 'function' ? (initial as () => T)() : initial,
    );
    return [
      slot.value as T,
      (update) => {
        slot.value =
          typeof update === 'function' ? (update as (value: T) => T)(slot.value as T) : update;
      },
    ];
  }

  private dependenciesChanged(slot: HookSlot, deps: DependencyList): boolean {
    return (
      slot.deps?.length !== deps.length ||
      deps.some((value, i) => !Object.is(slot.deps?.[i], value))
    );
  }

  memo<T>(calculate: () => T, deps: DependencyList): T {
    const slot = this.next(() => undefined);
    if (this.dependenciesChanged(slot, deps)) {
      slot.value = calculate();
      slot.deps = deps;
    }
    return slot.value as T;
  }

  effect(effect: () => void | (() => void), deps: DependencyList) {
    const slot = this.next(() => undefined);
    if (this.dependenciesChanged(slot, deps)) {
      slot.deps = deps;
      this.effects.push(() => {
        slot.cleanup?.();
        slot.cleanup = effect() ?? undefined;
      });
    }
  }

  render(renderComponent: () => ReactNode): ReactNode {
    this.index = 0;
    const previous = renderContext.current;
    renderContext.current = this;
    try {
      return renderComponent();
    } finally {
      renderContext.current = previous;
      for (const effect of this.effects.splice(0)) effect();
    }
  }
}

type Element = ReactElement<Record<string, unknown> & { children?: ReactNode }>;

export function allElements(children: ReactNode): Element[] {
  return Children.toArray(children).flatMap((child) =>
    isValidElement<Element['props']>(child) ? [child, ...allElements(child.props.children)] : [],
  );
}

export function element(tree: ReactNode, filter: (node: Element) => boolean): Element {
  const match = allElements(tree).find(filter);
  if (!match) throw new Error(`Missing element: ${filter.toString()}`);
  return match;
}

export function textContent(children: ReactNode): string {
  return Children.toArray(children)
    .map((child) =>
      isValidElement<Element['props']>(child) ? textContent(child.props.children) : String(child),
    )
    .join('');
}

export function button(tree: ReactNode, label: string): Element {
  return element(
    tree,
    (node) => node.type === 'button' && textContent(node.props.children).trim() === label,
  );
}

export function fire(node: Element, event: 'onClick' | 'onChange' | 'onSubmit', input?: unknown) {
  const handler = node.props[event];
  if (typeof handler !== 'function') throw new Error(`Missing handler: ${event}`);
  void handler(input);
}

export function component<Props extends object>(
  tree: ReactNode,
  type: (props: Props) => ReactNode,
): Props {
  return element(tree, (node) => node.type === type).props as Props;
}

export function dialog(tree: ReactNode, title: string): Element {
  return element(
    tree,
    (node) => node.props.role === 'dialog' && node.props['aria-labelledby'] === title,
  );
}
