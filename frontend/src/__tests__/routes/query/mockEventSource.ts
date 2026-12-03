import { act } from '@testing-library/react';

type Listener = (e: Event) => void;

export class MockEventSource {
  static CONNECTING = 0;
  static OPEN = 1;
  static CLOSED = 2;
  static instances: MockEventSource[] = [];

  readonly url: string;
  readyState = MockEventSource.CONNECTING;
  onerror: Listener | null = null;
  closed = false;
  private listeners: Record<string, Listener[]> = {};

  constructor(url: string) {
    this.url = url;
    MockEventSource.instances.push(this);
  }

  static latest(): MockEventSource {
    return MockEventSource.instances[MockEventSource.instances.length - 1];
  }

  addEventListener(type: string, fn: Listener) {
    (this.listeners[type] ??= []).push(fn);
  }

  removeEventListener(type: string, fn: Listener) {
    this.listeners[type] = (this.listeners[type] ?? []).filter((l) => l !== fn);
  }

  close() {
    this.closed = true;
    this.readyState = MockEventSource.CLOSED;
  }

  emit(type: string, data: unknown, id = '') {
    act(() => {
      const e = new MessageEvent(type, { data: JSON.stringify(data), lastEventId: id });
      (this.listeners[type] ?? []).forEach((fn) => fn(e));
    });
  }

  fail(readyState: number) {
    act(() => {
      this.readyState = readyState;
      this.onerror?.(new Event('error'));
    });
  }
}
